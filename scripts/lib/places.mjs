// Google Places API (New) — text search + photo fetch.
// Docs: https://developers.google.com/maps/documentation/places/web-service
const KEY = process.env.GOOGLE_MAPS_API_KEY;
const SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.rating',
  'places.userRatingCount',
  'places.priceLevel',
  'places.businessStatus',
  'places.googleMapsUri',
  'places.location',
  'places.photos',
  'places.editorialSummary',
  // What the listing is, for lib/topic-fit. Both sit in cheaper tiers than the summary
  // above, and a call is billed at its dearest field, so they add nothing.
  'places.primaryType',
  'places.types',
].join(',');

// What one Text Search asks for, by job. `lookup` is geocode-placeless --lookup: all a
// fact check needs about a venue we hold no id for, and no editorialSummary, so the
// call is billed one tier lower, with 1,000 free calls a month nothing else uses.
// movedPlace says where a closed venue went (IDs-only tier, read 2026-12-27).
export const SEARCH_FIELDS = {
  full: FIELD_MASK,
  lookup: [
    'id', 'displayName', 'formattedAddress', 'location', 'rating', 'userRatingCount', 'priceLevel',
    'businessStatus', 'googleMapsUri', 'primaryType', 'types', 'regularOpeningHours',
    'internationalPhoneNumber', 'websiteUri', 'movedPlace', 'movedPlaceId',
  ].map((f) => `places.${f}`).join(','),
};

// What one Details call asks for, by job. Google bills a call at the tier of the
// dearest field in its mask, and every tier has free calls of its own each month
// (data-fields and pricing pages, read 2026-12-24):
//   editorialSummary, reviews                  Enterprise + Atmosphere   $25 per 1,000,  1,000 free
//   rating, priceLevel, regularOpeningHours    Enterprise                $20 per 1,000,  1,000 free
//   displayName, businessStatus, primaryType   Pro                       $17 per 1,000,  5,000 free
//   formattedAddress, types, location          Essentials                 $5 per 1,000, 10,000 free
//   id, photos                                 IDs only                  free
// Until that day every job sent the search mask: the daily re-check paid the top
// tier for an editorialSummary only the writer reads, and never asked for the
// opening hours it was believed to refresh (1,380 re-checks, 0 hours changed).
export const DETAILS_FIELDS = {
  full: FIELD_MASK.replaceAll('places.', ''),
  // refresh.mjs: what the re-check writes, plus the types that tell a sight's
  // hours from its office's (lib/public-place-hours).
  recheck: 'id,formattedAddress,rating,userRatingCount,priceLevel,businessStatus,regularOpeningHours,primaryType,types',
  // quality-audit.mjs: an English address and the list of photos.
  addressAndPhotos: 'id,formattedAddress,photos',
};

const PRICE_LEVEL_MAP = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

/**
 * Search for places by free-text query (e.g. "best bindaetteok in Seoul").
 * Returns a normalized array so the rest of the pipeline never touches raw API shapes.
 */
export async function searchPlaces(query, { max = 5, fields = 'full' } = {}) {
  if (!SEARCH_FIELDS[fields]) throw new Error(`unknown search fields "${fields}"`);
  if (!KEY) throw new Error('GOOGLE_MAPS_API_KEY is not set');

  const res = await fetch(SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': KEY,
      'X-Goog-FieldMask': SEARCH_FIELDS[fields],
    },
    body: JSON.stringify({ textQuery: query, maxResultCount: max, languageCode: 'en' }),
  });

  if (!res.ok) {
    throw new Error(`Places search failed: ${res.status} ${await res.text()}`);
  }

  const data = await res.json();
  // One-shot diagnostic (PLACES_DEBUG=1): every venue lookup has been coming back
  // with zero photos even when the call succeeds, so log which fields Google
  // actually returned — that tells us whether the photo field is being withheld
  // or we're dropping it on our side.
  if (process.env.PLACES_DEBUG === '1' && data.places?.[0]) {
    const p0 = data.places[0];
    console.log(`[PLACES_DEBUG] returned keys=${JSON.stringify(Object.keys(p0))} photos=${(p0.photos || []).length}`);
  }
  return (data.places ?? []).map(normalizePlace);
}

// Re-fetch a single place by its stored id — used by the freshness job to
// detect rating changes and closures without re-running a text search.
// `fields` names one of DETAILS_FIELDS; a field that is not in it comes back undefined.
export async function getPlaceById(placeId, { throwOnQuota = false, throwOnError = false, reportGone = false, languageCode, fields = 'full' } = {}) {
  if (!DETAILS_FIELDS[fields]) throw new Error(`unknown Details fields "${fields}"`);
  if (!KEY || !placeId) return null;
  // languageCode forces the response language — pass 'en' to get an English
  // formattedAddress for venues whose default address comes back in local script.
  const url = `https://places.googleapis.com/v1/places/${placeId}` +
    (languageCode ? `?languageCode=${encodeURIComponent(languageCode)}` : '');
  const res = await fetch(url, {
    headers: {
      'X-Goog-Api-Key': KEY,
      'X-Goog-FieldMask': DETAILS_FIELDS[fields],
      'Content-Type': 'application/json',
    },
  });
  // Let callers that backfill in bulk stop cleanly on quota; default stays lenient
  // (returns null) so the freshness job is unaffected.
  if (res.status === 429 && throwOnQuota) throw new Error(`Places details 429: ${await res.text()}`);
  // Google answered, and it has no place under this id any more (lib/relisted-place.mjs).
  if (res.status === 404 && reportGone) return { gone: true };
  if (!res.ok) {
    if (throwOnError) throw new Error(`Places details ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return null;
  }
  return normalizePlace(await res.json());
}

// Fields needed ONLY to tell a genuine "hidden gem / locals' favourite" apart
// from a tourist-mobbed spot. Kept separate from FIELD_MASK because `reviews`
// makes this a pricier Details SKU, so we only pay for it once per PUBLISHED post.
const LOCAL_SIGNAL_MASK = [
  'id', 'rating', 'userRatingCount', 'primaryType', 'primaryTypeDisplayName', 'types', 'reviews',
  // Practical visit facts — free on this same once-per-post Details call.
  'nationalPhoneNumber', 'internationalPhoneNumber', 'regularOpeningHours',
  // Without this the daily backfill happily wrote phone/hours onto permanently
  // closed venues — the one caller that touches EVERY old post couldn't see
  // closures at all. Free on the same call.
  'businessStatus',
].join(',');

/**
 * One extra Details call per published venue to gather the metadata behind the
 * "how to visit like a local" angle. We DELIBERATELY discard all review TEXT (we
 * never quote or paraphrase reviews — that would risk invention); we keep only
 * each review's language code + star rating as numeric signals. Returns null on
 * any error/quota so publishing never blocks on it.
 */
export async function fetchPlaceReviewSignals(placeId, { reportFailure = false } = {}) {
  if (!KEY || !placeId) return null;
  // Retry transient failures before giving up. A swallowed 429/503 used to publish
  // the post with EMPTY phone/openingHours, which then had to be back-filled by a
  // second job on a later day — paying for the same venue twice and leaving the
  // fact box thin in between. Google's per-minute burst limit clears in seconds,
  // so a short backoff recovers most of these within the same run.
  //
  // reportFailure (restored — the retry rewrite of 2026-07-28 dropped it while
  // backfill-place-details still passed it, so every failure was filed as
  // "no-api-key"): bulk callers get { failure } back instead of a bare null, so
  // a 429 (wait for tomorrow) is never confused with a 403 (fix the key) or a
  // venue that genuinely has no phone. Publishing keeps the lenient default —
  // it must never block on this.
  const ATTEMPTS = 3;
  const fail = (kind, detail) => (reportFailure ? { failure: kind, ...(detail ? { detail } : {}) } : null);
  let res = null;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
        headers: {
          'X-Goog-Api-Key': KEY,
          'X-Goog-FieldMask': LOCAL_SIGNAL_MASK,
          'Content-Type': 'application/json',
        },
      });
    } catch {
      res = null; // network blip — same retry path as a 5xx
    }
    const retryable = !res || res.status === 429 || res.status >= 500;
    if (!retryable) break;
    if (attempt < ATTEMPTS) {
      await new Promise((r) => setTimeout(r, attempt * 1500));
      continue;
    }
    // Out of attempts: say which failure it was, so a run that produced thin
    // posts is diagnosable from the log instead of looking like "no data".
    console.warn(`  ⚠ Places Details ${res ? res.status : 'network'} after ${ATTEMPTS} tries — phone/hours unavailable for this post`);
    return fail(res ? res.status : 'network');
  }
  if (!res) return fail('network');
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (reportFailure) console.warn(`  ⚠ Places Details ${res.status} — NOT a quota problem: ${body.slice(0, 160)}`);
    return fail(res.status, body.slice(0, 160));
  }
  const p = await res.json();
  const reviewLangs = (p.reviews ?? [])
    .map((r) => r.originalText?.languageCode || r.text?.languageCode)
    .filter(Boolean)
    .map((l) => l.toLowerCase().split('-')[0]); // 'zh-Hant' → 'zh'; TEXT discarded
  return {
    rating: p.rating,
    userRatingsTotal: p.userRatingCount,
    primaryType: p.primaryType,
    venueType: p.primaryTypeDisplayName?.text || null,
    types: p.types ?? [],
    reviewLangs,
    // Verified contact/hours — real API facts, never model-generated.
    // International FIRST: the fact box's tel: link is tapped from a foreign
    // SIM (the site's core reader), and a national-format number simply does
    // not connect from abroad. 236 posts shipped local-format the other way.
    phone: p.internationalPhoneNumber || p.nationalPhoneNumber || null,
    openingHours: p.regularOpeningHours?.weekdayDescriptions || null,
    // OPERATIONAL / CLOSED_TEMPORARILY / CLOSED_PERMANENTLY — lets bulk
    // callers quarantine closed venues instead of decorating them with hours.
    businessStatus: p.businessStatus || null,
  };
}

function normalizePlace(p) {
  return {
    id: p.id,
    name: p.displayName?.text,
    address: p.formattedAddress,
    rating: p.rating,
    userRatingsTotal: p.userRatingCount,
    priceLevel: PRICE_LEVEL_MAP[p.priceLevel],
    businessStatus: p.businessStatus,
    googleMapsUrl: p.googleMapsUri,
    lat: p.location?.latitude,
    lng: p.location?.longitude,
    editorialSummary: p.editorialSummary?.text,
    photos: p.photos ?? [],
    openingHours: p.regularOpeningHours?.weekdayDescriptions, // only when the mask asked (DETAILS_FIELDS.recheck)
    primaryType: p.primaryType,
    types: p.types,
    // Only when the mask asked (SEARCH_FIELDS.lookup).
    ...(p.internationalPhoneNumber && { phone: p.internationalPhoneNumber }),
    ...(p.websiteUri && { website: p.websiteUri }),
    ...(p.movedPlaceId && { movedTo: p.movedPlaceId }),
  };
}

/**
 * Download a Places photo's actual image BYTES (following the media redirect) so
 * we can self-host it. Google's photoUri is short-lived; self-hosting gives a
 * permanent, fast, real photo of the venue. Returns bytes + attribution.
 */
export async function fetchPlacePhotoBytes(photo, { maxWidth = 1600 } = {}) {
  if (!KEY || !photo?.name) return null;
  const url = `https://places.googleapis.com/v1/${photo.name}/media?maxWidthPx=${maxWidth}&key=${KEY}`;
  const res = await fetch(url); // 302 → image; fetch follows it and returns bytes
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) return null;
  const ct = (res.headers.get('content-type') || 'image/jpeg').split(';')[0];
  const attribution = photo.authorAttributions?.[0]?.displayName ?? 'Google Maps user';
  return {
    buf,
    contentType: ct,
    credit: `Photo: ${attribution} via Google Maps`,
    source: photo.authorAttributions?.[0]?.uri ?? 'https://maps.google.com',
  };
}

/**
 * Resolve a Places photo resource into a usable image object.
 * Photos come with author attribution we are required to display.
 */
export async function getPlacePhoto(photo, { maxWidth = 1600 } = {}) {
  if (!KEY || !photo?.name) return null;
  const url =
    `https://places.googleapis.com/v1/${photo.name}/media` +
    `?maxWidthPx=${maxWidth}&key=${KEY}&skipHttpRedirect=true`;

  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();

  const attribution =
    photo.authorAttributions?.[0]?.displayName ?? 'Google Maps user';

  return {
    url: data.photoUri, // hosted by Google; safe to hotlink under Places terms
    credit: `Photo: ${attribution} via Google Maps`,
    license: 'google-places',
    source: photo.authorAttributions?.[0]?.uri ?? 'https://maps.google.com',
  };
}
