/**
 * Ask Wikimedia Commons what a photo IS, instead of asking a model what it
 * looks like.
 *
 * The vision gate does not merely fail to see identity — it asserts identity it
 * cannot see. Its own stored verdicts: los-angeles-eggslut MATCH, "Eggslut
 * storefront in mall setting, branding visible" (the photo is the SINGAPORE
 * branch). palawan-secret-lagoon MATCH, "Palawan setting" (it is Batanes,
 * 1,000km north). new-york-ocean-prime MATCH, "matches Ocean Prime" (Phoenix).
 * daegu-trendy-cafe MATCH, "Modern café interior" (Mumbai). A model looking at
 * a picture of a café cannot tell you WHICH café, and every one of those is
 * decided by one cheap API call.
 *
 * Commons answers it directly. For that Eggslut file the description reads
 * "Eggslut, Suntec City Mall, Singapore" and the categories include
 * "Restaurants in Singapore" and "Singapore photographs taken on 2023-08-18".
 * The uploader already told us where they stood.
 *
 * Deterministic, so it can REJECT. The model stays as a tie-breaker for the
 * things metadata cannot judge (is this a plate of food or a storefront), but
 * it must never be allowed to upgrade "cannot tell" into MATCH.
 */

import { tokens, samePlaceKm } from './commons.mjs';

const API = 'https://commons.wikimedia.org/w/api.php';
// Wikimedia asks for a real UA and throttles hard on parallel/browser-UA
// requests — a prior sweep got 528 spurious 429s that read as dead images.
const UA = 'WanderAtlasPhotoIdentity/1.0 (https://wanderatlasguides.com; hello@wanderatlasguides.com)';
const BATCH = 40; // API caps titles at 50 per request

/**
 * Commons file title from a hero URL, or null when the URL is not Commons.
 * Handles both the /thumb/ form (…/Foo.jpg/1920px-Foo.jpg) and the direct one.
 */
export function commonsTitle(url) {
  if (!url) return null;
  // Both hosts: cleanCommonsUrl folds thumb.wikimedia.org into upload., but
  // files stored before 2026-09-02 still carry the raw host, and identity is
  // the one check that must never answer "not Commons" to a Commons file.
  let m = /^https?:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\//.exec(url);
  if (!m) m = /^https?:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/.exec(url);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

// A Commons record is not prose written for us. Two things in it look like
// places and are not, and both have to go before any country name is read out
// of it.
//
// 1. The markup arrives HTML-ESCAPED (&lt;a href=…&gt;), so removing tags did
//    nothing and the href survived into the text.
// 2. Inside that href sits the photographer's handle. On 2026-09-20 the whole
//    description of the Pura Luhur Poten photograph was
//    "www.instagram.com/sasha_india/" — the author is Sasha India, of Irpin,
//    Ukraine — and the identity check read "India", found no "Indonesia"
//    anywhere in the record, and reported a temple at Mount Bromo as a photo
//    of the wrong country. The file's own name says "temple near Mount Bromo
//    East Java, Indonesia".
//
// With both gone the record here is empty, and "cannot tell" is the honest
// verdict — which is what this module was built to say.
export const cleanRecordText = (s) => String(s ?? '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

const strip = (s) => cleanRecordText(s);

/**
 * @param {string[]} titles bare file names, without the "File:" prefix
 * @returns {Promise<Map<string, {description: string, categories: string[]}>>}
 */
export async function fetchCommonsMeta(titles) {
  const out = new Map();
  const uniq = [...new Set(titles.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += BATCH) {
    const slice = uniq.slice(i, i + BATCH);
    // coordinates: where the camera stood, for the far-from-the-place test.
    const url = `${API}?action=query&format=json&prop=imageinfo%7Ccoordinates&coprop=type&colimit=max&iiprop=extmetadata`
      + `&titles=${slice.map((t) => encodeURIComponent(`File:${t}`)).join('%7C')}`;
    let json;
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA } });
      if (!res.ok) throw new Error(`${res.status}`);
      json = await res.json();
    } catch {
      continue; // a failed batch leaves those files unjudged, never mis-judged
    }
    // `normalized` maps the title we asked for to the one Commons returned
    // (underscores, capitalisation), so results can be matched back.
    const back = new Map((json.query?.normalized ?? []).map((n) => [n.to, n.from]));
    for (const page of Object.values(json.query?.pages ?? {})) {
      if (!page?.title) continue;
      const asked = (back.get(page.title) ?? page.title).replace(/^File:/, '');
      const md = page.imageinfo?.[0]?.extmetadata ?? {};
      const co = page.coordinates?.[0];
      const num = (v) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : null);
      out.set(asked, {
        description: strip(md.ImageDescription?.value),
        categories: strip(md.Categories?.value).split('|').map((c) => c.trim()).filter(Boolean),
        lat: co?.lat ?? num(md.GPSLatitude?.value),
        lng: co?.lon ?? num(md.GPSLongitude?.value),
      });
    }
    // Sequential by construction; a small gap keeps a long sweep polite.
    if (i + BATCH < uniq.length) await new Promise((r) => setTimeout(r, 400));
  }
  return out;
}

/** Word-boundary match, so "Nice" does not fire inside "Venice". */
const mentions = (haystack, needle) => {
  if (!needle || needle.length < 3) return false;
  const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(String.raw`(^|[^\p{L}])${esc}($|[^\p{L}])`, 'iu').test(haystack);
};

// "Obelisk of Theodosius, from Luxor." names where the stone was cut. The photo
// is of Istanbul's Hippodrome, and the day Luxor joined the region list it read
// as the wrong city, which the strip deletes (2026-11-09). "Big Bang (musical
// group from South Korea)" says the same about people. "from X" places the
// camera only when its own clause is about a picture: "Photos from Goa",
// "Views of Misti from Arequipa". Lowercase words may sit between ("from ancient
// Egypt", "from the temples of Luxor"), unless one of them states a position
// ("from a rooftop in Mumbai" is where someone stood).
const ENDS_IN_FROM = /\b[Ff]rom\s+(?:(?!(?:in|at|near|on|over|above)\s)[a-z]+\s+){0,3}$/;
const PICTURE_CLAUSE = /\b(?:views?|vistas?|skylines?|sunrises?|sunsets?|aerials?|panoram(?:as?|ics?)|photo(?:graph)?s?|pictures?|images?|videos?|scenes?|seen|viewed|shot)\b[^.,;:()]*$/i;
const namesOnlyAnOrigin = (text, at) => {
  const before = text.slice(0, at);
  return ENDS_IN_FROM.test(before) && !PICTURE_CLAUSE.test(before);
};

/**
 * Like mentions(), but a name that only says where something came from does
 * not count. Per field, so a picture word in one category cannot lend itself
 * to the next.
 */
const mentionsAsLocation = (segments, needle) => {
  if (!needle || needle.length < 3) return false;
  const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(String.raw`(^|[^\p{L}])${esc}(?=$|[^\p{L}])`, 'giu');
  return segments.some((seg) => [...seg.matchAll(re)].some((m) => !namesOnlyAnOrigin(seg, m.index + m[1].length)));
};

/**
 * Like mentions(), but only when the name stands alone as a PLACE — not as the
 * first word of a longer proper noun. "Central Park, NYC" mentions no district
 * called Central, yet the flat region list contains Hong Kong's Central, and
 * that single word marked a genuine Conservatory Garden photograph for
 * stripping. A capitalised word right after the match means the match is a
 * modifier of something bigger, and vouches for nothing.
 */
const mentionsAsPlace = (segments, needle) => {
  if (!needle || needle.length < 3) return false;
  const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The i-flag would case-fold a \p{Lu} lookahead into matching everything, so
  // the "followed by a capitalised word?" test runs separately, case-sensitive.
  // Judged per field, never on a joined blob — a description that is just
  // "Malang" must not read as "Malang Mount…" because the next category
  // happens to start with a capital.
  const re = new RegExp(String.raw`(^|[^\p{L}])${esc}(?=$|[^\p{L}])`, 'giu');
  for (const seg of segments) {
    for (const m of String(seg ?? '').matchAll(re)) {
      if (/^\s+\p{Lu}/u.test(seg.slice(m.index + m[0].length))) continue;
      if (namesOnlyAnOrigin(seg, m.index + m[1].length)) continue;
      // A place NAME is capitalised in running text. The i-flag above lets the
      // needle land on a lowercase common word too — "a mosque in the central
      // courtyard" read as Hong Kong's Central and held a Selçuk citadel post
      // at the publish gate (2026-08-20). The matched surface form must start
      // with an uppercase letter to vouch for anything; an all-lowercase hit
      // is an adjective, not a district.
      const surface = m[0].replace(/^[^\p{L}]/u, '');
      if (/^\p{Lu}/u.test(surface)) return true;
    }
  }
  return false;
};

/**
 * Does this photo's own metadata place it somewhere OTHER than the post claims?
 *
 * Only ever returns a verdict it can defend. "unknown" is a real answer and is
 * the right one whenever Commons said nothing useful — the whole failure being
 * corrected here is a checker that turned "cannot tell" into "fine".
 *
 * @param {{description: string, categories: string[]}} meta
 * @param {{country: string, region: string}} claim  what the post says the place is
 * @param {{countries: string[], regions: string[]}} world  every country/city the site knows
 * @returns {{verdict: 'contradicts'|'supports'|'unknown', why: string}}
 */
export function judgeIdentity(meta, claim, world) {
  if (!meta) return { verdict: 'unknown', why: 'no Commons metadata' };
  // Cleaned again here, not only in the fetcher: judgeIdentity is called with
  // stored records and with metadata other callers assembled, and the rule
  // above has to hold for every one of them.
  const description = cleanRecordText(meta.description);
  const categories = (meta.categories ?? []).map(cleanRecordText).filter(Boolean);
  const hay = `${description} ${categories.join(' ')}`.trim();
  if (!hay) return { verdict: 'unknown', why: 'Commons record is empty' };
  const fields = [description, ...categories];

  const namesRegion = Boolean(claim.region) && mentions(hay, claim.region);
  const namesCountry = Boolean(claim.country) && mentions(hay, claim.country);

  // The post's own city, named by the uploader, settles it — whatever else the
  // record mentions is context. This is checked FIRST because a caption in
  // another language routinely names a foreign country while describing the
  // right place: "Dick, singe du zoo de Los Angeles" sits in French categories
  // on a genuine Los Angeles photograph.
  if (namesRegion) return { verdict: 'supports', why: `Commons names ${claim.region}` };

  // A DIFFERENT country, with the post's own country absent, is the strongest
  // signal available and catches the worst class of error — a Mumbai café on a
  // Daegu page, the Singapore Eggslut on a Los Angeles page.
  const otherCountry = world.countries.find((c) => c !== claim.country && mentionsAsLocation(fields, c));
  if (otherCountry && !namesCountry) {
    return { verdict: 'contradicts', why: `Commons places this in ${otherCountry}, post says ${claim.country}` };
  }

  // Wrong city inside the RIGHT country is not decidable here and must not be
  // reported as a contradiction. This site's region list is flat, so it cannot
  // tell that Puerto Princesa is inside Palawan, that Yangmingshan straddles
  // Taipei and New Taipei, or that a race called "Multiple cities" passes
  // through Segovia. Every one of those was a false positive on the first run.
  // Surfaced as `nearby` for a human, never acted on automatically.
  //
  // Which country the mentioned region BELONGS to decides how loud to be. The
  // strip deletes what this branch condemns, and on 2026-08-14 it was about to
  // condemn Malang on a Mount Bromo post (Bromo sits partly in Malang regency)
  // and Dubai on Jumeirah/Downtown Dubai posts — the metro naming its own
  // district. A region from the post's own country is exactly as undecidable
  // as the Puerto Princesa case, whether or not the caption bothered to name
  // the country too. Only a region owned by a DIFFERENT country (Mumbai on a
  // Daegu page), with the post's country absent, still condemns.
  const otherRegion = world.regions.find((r) => r !== claim.region && mentionsAsPlace(fields, r));
  if (otherRegion) {
    // owner: the country that region belongs to. null = the name exists in
    // several countries (undecidable); undefined = caller supplied no map, in
    // which case only a named country can soften the verdict, as before.
    const owner = world.regionCountry?.get(otherRegion);
    const decidablyForeign = world.regionCountry ? owner != null && owner !== claim.country : true;
    return namesCountry || !decidablyForeign
      ? { verdict: 'nearby', why: `Commons names ${otherRegion}, post says ${claim.region} — same country, may be a sub-region` }
      : { verdict: 'contradicts', why: `Commons places this in ${otherRegion}, post says ${claim.region}` };
  }

  if (namesCountry) return { verdict: 'supports', why: `Commons names ${claim.country}` };
  return { verdict: 'unknown', why: 'Commons names no place this site knows' };
}

// ── Human-judged false positives ─────────────────────────────
//
// The audit's two review buckets (wrong-venue credits, same-country "nearby")
// exist precisely because this code cannot decide them — a person can, and on
// 2026-08-14 a person did, for every open case: transliterations ("Tháp Bà Po
// Nagar"), translations ("flower city square"), typos ("Boullion Gavroche"),
// and districts naming their own attraction. Re-reporting a settled case every
// day trains the reader to ignore the report, so settled cases are recorded
// and hidden. The warning list must only ever contain what a machine could
// not fix and a human has not yet seen.
//
// An entry is (slug, key) where key is the photo's own identity string — the
// Commons file title, or the full Foursquare credit line. A NEW photo on the
// same slug carries a new title/credit, misses the index, and reports again;
// nothing here ever suppresses a photo nobody has looked at.

/**
 * @param {Array<{slug: string, key: string}>} entries from data/photo-identity-judged.json
 * @returns {{has: (slug: string, key: string) => boolean, size: number}}
 */
export function makeJudgedIndex(entries) {
  const bySlug = new Map();
  let size = 0;
  for (const e of entries ?? []) {
    if (!e || typeof e.slug !== 'string' || typeof e.key !== 'string' || !e.slug || !e.key) continue;
    const keys = bySlug.get(e.slug) ?? new Set();
    if (!keys.has(e.key)) { keys.add(e.key); size += 1; }
    bySlug.set(e.slug, keys);
  }
  return { size, has: (slug, key) => bySlug.get(slug)?.has(key) ?? false };
}

// ── Foursquare: the credit line already names the venue ──────
//
// 232 live heroes come from Foursquare, where the stored credit reads
// "Photo: Foursquare user content (VENUE NAME)" — the venue the photographer
// was standing in. Eight of them name a different business than the post:
// little-india-chola-cafe credits "Bismillah Biryani", a rival restaurant;
// dubai-barrafina credits "Mercato - DIFC"; barcelona-barra-oso credits
// "El Nacional Barra de Vins". Same deterministic shape as the Commons check,
// different source.
// From the FIRST bracket to the last: Foursquare names carry their own
// brackets ("Gangnam Myeonok (강남면옥)"), and the old pattern, which allowed no
// bracket inside, read 107 of 465 live credits as naming no venue at all — so
// a cold-noodle house on the Chipotle Gangnam guide was never even compared
// (owner photo review 2026-11-13).
const CREDIT_VENUE = new RegExp(String.raw`\((.+)\)\s*$`);
/** The venue a Foursquare credit line names, or ''. */
export const creditVenue = (credit) => CREDIT_VENUE.exec(String(credit ?? ''))?.[1]?.trim() ?? '';

// Words that carry no identity: two venues sharing only these are not the same
// venue. "Cafe" alone must never vouch for "Bismillah Biryani" == "Chola Cafe".
const GENERIC_VENUE_WORD = new Set([
  'cafe', 'café', 'coffee', 'restaurant', 'restaurante', 'bar', 'bistro', 'grill',
  'kitchen', 'house', 'shop', 'store', 'market', 'food', 'eatery', 'diner', 'pub',
  'the', 'and', 'club', 'lounge', 'hotel', 'resort', 'centre', 'center', 'city',
  'tours', 'tour', 'park', 'museum', 'garden', 'gardens', 'street', 'road',
]);

// Strip accents before tokenising. tokens() drops anything outside [a-z0-9],
// so "Régalade" became "r" + "galade" and stopped matching "Regalade" — the
// same venue, credited without the accent. Vietnamese tone marks did the same
// to "Mê Hội An".
const deaccent = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '');
const idTokens = (s) => new Set(tokens(deaccent(s)).filter((w) => !GENERIC_VENUE_WORD.has(w)));

/**
 * Does a Foursquare credit name the same business as the post?
 *
 * Deliberately lenient on spelling and length — real credits are abbreviated
 * ("Flavors Grill" for "Flavors Grill Abu Dhabi") and misspelled ("Souryana
 * Restarant and Café"). One shared distinctive word is enough to vouch; zero is
 * the signal.
 *
 * @returns {{verdict: 'contradicts'|'supports'|'unknown', why: string}}
 */
export function judgeFoursquareCredit(credit, venueName) {
  const named = CREDIT_VENUE.exec(String(credit ?? ''))?.[1]?.trim();
  if (!named) return { verdict: 'unknown', why: 'credit names no venue' };
  if (!venueName) return { verdict: 'unknown', why: 'post has no venue name' };

  const a = idTokens(named);
  const b = idTokens(venueName);
  // Nothing distinctive on either side (e.g. a venue really called "The Coffee
  // House") — cannot judge, and must not pretend to.
  if (!a.size || !b.size) return { verdict: 'unknown', why: 'no distinctive words to compare' };

  // Abbreviations and misspellings are normal in these credits — "Flavors
  // Grill" for "Flavors Grill Abu Dhabi", "Souryana Restarant" for "Souryana
  // Restaurant" — so a shared five-character prefix counts as the same word.
  const near = (x, y) => x === y || (x.length >= 5 && y.length >= 5 && (x.startsWith(y.slice(0, 5)) || y.startsWith(x.slice(0, 5))));
  const covers = (small, big) => [...small].every((w) => [...big].some((v) => near(w, v)));

  // One name CONTAINING the other is the same venue written two ways: a credit
  // of "Manly" against "Australian Cafe & Bar Manly", or "Kyoto Yoichiba"
  // against "yoichiba". Checked both directions because either side can be the
  // abbreviation.
  if (covers(a, b) || covers(b, a)) {
    return { verdict: 'supports', why: `credit "${named}" is the same name as "${venueName}"` };
  }

  // Otherwise the LEAD word decides, not any shared word. "Bismillah Biryani"
  // and "Chola Cafe & Biryani House" share "biryani" — a dish, not an identity
  // — and matching on it vouched for a photo of a rival restaurant. A venue's
  // first distinctive word is its name; the rest is usually what it sells.
  const lead = [...a][0];
  for (const v of b) if (near(lead, v)) {
    return { verdict: 'supports', why: `credit "${named}" matches venue on "${lead}"` };
  }
  return { verdict: 'contradicts', why: `credit names "${named}", post is "${venueName}"` };
}

// ── Geotag: how far from the place was the camera? ───────────
//
// judgeIdentity reads words and stops at the country. Inside the right city it
// has nothing to say, and that is where the same name lives twice: Tim Ho Wan
// (Central) wore the Po Lam branch, the Macau-peninsula Kun Iam temple the
// Taipa one, Cusco's craft market the Pisac one, an Ayutthaya palace ruin the
// Bang Pa-in summer palace 20 km south (owner photo review 2026-11-13: 30-odd
// live heroes, each named correctly by its own uploader). The uploader's
// coordinates say it, where the words cannot.
const haversineKm = (a, b, c, d) => {
  const R = 6371, r = Math.PI / 180;
  const h = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/**
 * Is this photo geotagged outside the ring a photo of the place may come from?
 * The ring is the picker's own (samePlaceKm): 3 km for one address, 30 km for
 * a park, a bay or a town. "unknown" when either side has no coordinates.
 *
 * @param {{lat?: number|null, lng?: number|null}} meta   the file's coordinates
 * @param {{name: string, region?: string, lat?: number|null, lng?: number|null}} place
 * @returns {{verdict: 'far'|'near'|'unknown', km?: number, ring?: number, why: string}}
 */
export function judgeDistance(meta, place) {
  if (meta?.lat == null || meta?.lng == null) return { verdict: 'unknown', why: 'photo has no coordinates' };
  if (place?.lat == null || place?.lng == null) return { verdict: 'unknown', why: 'post has no coordinates' };
  // (0,0) is a blank EXIF field, not a boat in the Gulf of Guinea.
  if (Math.abs(meta.lat) < 0.01 && Math.abs(meta.lng) < 0.01) return { verdict: 'unknown', why: 'photo coordinates are blank' };
  const km = haversineKm(place.lat, place.lng, meta.lat, meta.lng);
  const ring = samePlaceKm(place.name, place.region);
  return km > ring
    ? { verdict: 'far', km, ring, why: `taken ${km.toFixed(km < 10 ? 1 : 0)} km from the place (ring ${ring} km)` }
    : { verdict: 'near', km, ring, why: `taken ${km.toFixed(1)} km from the place` };
}

/**
 * The country/region index judgeIdentity needs, built from data/countries.json.
 *
 * Lived inline in audit-photo-identity.mjs while it was the only caller. The
 * patrol now judges candidates BEFORE attaching them, and two copies of this
 * would be two definitions of "which country is this region in" — the exact
 * kind of drift that let a 240-minute floor exist in one file and not the
 * other (itinerary validator, 2026-08-11).
 */
export async function loadWorld(path = 'data/countries.json') {
  const { readFile } = await import('node:fs/promises');
  const data = JSON.parse(await readFile(path, 'utf8'));
  // null when a region name appears in more than one country — then it is not
  // evidence of anything.
  const regionCountry = new Map();
  for (const c of data.countries) {
    for (const r of c.regions ?? []) {
      regionCountry.set(r, regionCountry.has(r) && regionCountry.get(r) !== c.name ? null : c.name);
    }
  }
  return { countries: data.countries.map((c) => c.name), regions: [...regionCountry.keys()], regionCountry };
}

// Countries the site has no guides for, so data/countries.json does not know them. A photo
// can still say it was taken there. Left out on purpose: names that are also an ordinary word
// or a person (Jordan, Chad, Jersey, Israel, Palau as in Palau Sant Jordi).
const OTHER_COUNTRIES = ['Portugal', 'Netherlands', 'Belgium', 'Austria', 'Switzerland', 'Poland', 'Czech Republic',
  'Hungary', 'Romania', 'Bulgaria', 'Serbia', 'Croatia', 'Slovenia', 'Slovakia', 'Ukraine', 'Russia', 'Belarus',
  'Lithuania', 'Latvia', 'Estonia', 'Finland', 'Sweden', 'Norway', 'Denmark', 'Iceland', 'Ireland', 'Greece',
  'Armenia', 'Azerbaijan', 'Iran', 'Iraq', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Bhutan', 'Myanmar',
  'Laos', 'Brunei', 'Saudi Arabia', 'Qatar', 'Kuwait', 'Bahrain', 'Morocco', 'Algeria', 'Tunisia', 'Nigeria',
  'Kenya', 'Ethiopia', 'Ghana', 'Tanzania', 'Uganda', 'South Africa', 'Chile', 'Colombia', 'Ecuador', 'Bolivia',
  'Paraguay', 'Uruguay', 'Venezuela', 'Costa Rica', 'Guatemala', 'Honduras', 'Puerto Rico', 'Dominican Republic'];

/**
 * Is this photo, found in a category that carries the event's name, from ANOTHER event of
 * that name? One Love Festival 2016 is London's and the guide is Pukekohe's; Electric Daisy
 * Carnival 2024 is Las Vegas, the guide Mexico City; "Oliver!" was a 1963 Dutch rehearsal for
 * a play in Cairo; the Rolex 24 at Daytona got a wristwatch in a Manila shop (2026-12-31).
 * Vision approved them all. Measured on the 145 live covers found this way: it refuses the
 * five wrong ones it can read and one right one (a Davis Cup tie naming two teams). A
 * travelling event loses its editions abroad here; the text search still offers them.
 */
export function fromAnotherEvent(meta, { country = '', region = '' } = {}, world) {
  if (!country) return false; // nothing to compare with is not a contradiction
  const wide = { ...world, countries: [...new Set([...world.countries, ...OTHER_COUNTRIES])] };
  return judgeIdentity(meta, { country, region }, wide).verdict === 'contradicts';
}

/**
 * Would the identity audit reject this candidate if it were attached?
 *
 * Asks the question BEFORE the photo goes on the page. The patrol already had
 * three defences here — is it the current hero, was it judged MISMATCH for this
 * post, do both vision prompts approve — and every one of them missed the same
 * evening. On 2026-08-14 an identity sweep removed eleven wrong-venue heroes,
 * and a patrol run an hour later re-attached SEVEN of them: the Mumbai café to
 * the Daegu page, a Hong Kong congee kitchen to Gardena, El Nacional to Barra
 * Oso, Mercato to Barrafina, Bismillah Biryani to Chola, Mr. Papa to Huiyyou,
 * the Changi Airport canteen to a Tiong Bahru guide. Vision approved all seven,
 * because every one of them IS a photograph of a café or a restaurant. The
 * identity audit rejected all seven from the same metadata, a minute later.
 *
 * @returns {{verdict: 'contradicts'|'supports'|'unknown', why: string}}
 */
export async function judgeCandidate(cand, claim, world) {
  const credit = String(cand?.credit ?? '');
  // Foursquare credits name the venue the photo was uploaded to — free to check
  // and the most common failure (four of the seven above).
  if (/foursquare/i.test(credit) || /foursquare/i.test(String(cand?.license ?? ''))) {
    return judgeFoursquareCredit(credit, claim.venueName);
  }
  const title = commonsTitle(cand?.url ?? '');
  if (!title) return { verdict: 'unknown', why: 'not a Commons file' };
  const meta = await fetchCommonsMeta([title]);
  return judgeIdentity(meta.get(title), claim, world);
}
