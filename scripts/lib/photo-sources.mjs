// ─────────────────────────────────────────────────────────────
//  ALTERNATIVE VENUE-PHOTO SOURCES — Google Places photo access is blocked at
//  the billing level (hidden ~120/day cap + media withheld; see memory
//  wander-atlas-photo-diagnosis-pending), so real venue photos come from:
//   • Foursquare Places (user-uploaded photos of the ACTUAL venue; free tier
//     far above our volume) — env FOURSQUARE_API_KEY
//   • Flickr geotagged CC-licensed photos (name + lat/lng radius search;
//     3,600 req/h free) — env FLICKR_API_KEY
//  Both return candidates in the site's standard hero shape; EVERY candidate
//  must still pass scripts/lib/vision-check.mjs before it is written — the
//  source only supplies candidates, the AI vision gate decides.
// ─────────────────────────────────────────────────────────────
import { branchCues, initialismBrand, namesBrand } from './commons.mjs';

// Foursquare has TWO auth generations: new "Service API Keys" (Bearer + the
// places-api.foursquare.com host + a version header) and legacy v3 keys (raw
// Authorization on api.foursquare.com/v3). Detect once per process by trying
// new-style first and falling back — whichever key type the console issued
// just works.
let fsqMode = null; // 'new' | 'legacy' | 'dead'
async function fsqFetch(pathAndQuery) {
  const key = process.env.FOURSQUARE_API_KEY;
  const tryNew = () => fetch(`https://places-api.foursquare.com${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${key}`, 'X-Places-Api-Version': '2025-06-17', Accept: 'application/json' },
  });
  const tryLegacy = () => fetch(`https://api.foursquare.com/v3${pathAndQuery}`, {
    headers: { Authorization: key, Accept: 'application/json' },
  });
  if (fsqMode === 'new') return tryNew();
  if (fsqMode === 'legacy') return tryLegacy();
  let res = await tryNew();
  if (res.status !== 401 && res.status !== 403) { fsqMode = 'new'; console.log('  [fsq] new-style Service Key auth OK'); return res; }
  res = await tryLegacy();
  if (res.status !== 401 && res.status !== 403) { fsqMode = 'legacy'; console.log('  [fsq] legacy v3 key auth OK'); return res; }
  fsqMode = 'dead';
  console.log(`  [fsq] BOTH auth styles rejected (last ${res.status}) — check the key`);
  return res;
}

// ── Venue-name identity matching (shared by Foursquare and Flickr) ──────────
// Generic hospitality words prove nothing — "NAM Kitchen" once matched
// "Three Spice Thai Kitchen" on 'kitchen' alone. Identity needs a
// DISTINCTIVE token (or full-name containment). ONE list for both matchers:
// it used to live as two near-identical copies and only one would get fixed.
const GENERIC = new Set(['cafe', 'coffee', 'restaurant', 'restaurante', 'ristorante', 'the', 'and', 'bar', 'house', 'shop', 'store',
  'food', 'kitchen', 'market', 'park', 'museum', 'beach', 'street', 'grill', 'garden', 'club', 'center',
  'centre', 'hotel', 'lounge',
  // Added 2026-11-13: 'market' was here and its other names were not. "AGRA
  // BAZAAR" (a named market) took a diptych of some bazaar lanes, then the
  // Meena Bazaar signboard, on the word 'bazaar' alone.
  'bazaar', 'bazar', 'souk', 'souq', 'mercado', 'marche', 'pasar',
  // Added 2026-07-28: 'Tonkin Specialty Coffee' matched 'Shin Specialty Coffee'
  // on the word 'specialty' alone. These describe a category, never a venue.
  'specialty', 'speciality', 'roasters', 'roastery', 'bakery', 'bistro', 'eatery', 'diner', 'branch',
  'village', 'viewpoint', 'view', 'night', 'day', 'walking', 'traditional', 'heritage', 'original',
  // Added 2026-08-07: nationality/cuisine adjectives, SEO descriptors, and
  // neighboring-business types name a CATEGORY, not a venue — "The Island
  // Bangkok – Top Rated Thai Restaurant & Bar" (rank 4.7, 304 impressions)
  // matched "Baan Sabai Thai Massage" 71m away on 'thai' alone and the post
  // got quarantined. 'local' is deliberately absent: two published venues are
  // literally named "Local Restaurant in <city>" (corpus sweep 2026-08-07);
  // known cost of this batch is "French Market"-style landmarks, which refuse
  // here (no photo — safe) and are covered by Commons instead.
  'thai', 'korean', 'japanese', 'chinese', 'vietnamese', 'italian', 'french', 'indian',
  'mexican', 'filipino', 'malay', 'malaysian', 'indonesian', 'singaporean', 'taiwanese',
  'cantonese', 'spanish', 'greek', 'turkish', 'lebanese', 'balinese', 'khmer', 'burmese',
  'asian', 'western',
  'top', 'rated', 'best', 'famous', 'authentic',
  'massage', 'spa']);

// What a result adds to say what it is, not which one it is: "Naritasan
// Shinshoji Temple" for our "Naritasan Shinsho-ji". Never a rival name.
const KIND_OF_PLACE = new Set(['temple', 'church', 'cathedral', 'mosque', 'pagoda', 'shrine', 'monastery', 'tower',
  'bridge', 'square', 'plaza', 'palace', 'castle', 'fort', 'fortress', 'island', 'islands', 'lake', 'mountain',
  'mountains', 'waterfall', 'waterfalls', 'falls', 'cave', 'caves', 'hall', 'gallery', 'library', 'theatre',
  'theater', 'stadium', 'zoo', 'aquarium', 'pier', 'harbour', 'harbor', 'monument', 'memorial', 'statue',
  'complex', 'hill', 'valley', 'canyon', 'river', 'bay', 'gate', 'tomb', 'mausoleum', 'lighthouse']);
// The GENERIC words that name a kind of PLACE (not a kind of business).
const PLACE_GENERIC = new Set(['market', 'park', 'museum', 'beach', 'street', 'garden', 'village', 'viewpoint', 'center', 'centre']);

// Script-aware, space-insensitive flattening: hangul/kana/thai names match too
// ("주문진 등대" ↔ "Jumunjin Lighthouse (주문진등대)").
const flatName = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
  .replace(/[^a-z0-9가-힣ぁ-ヶ一-鿿ก-๛]/g, '');
const splitTokens = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
  .split(/[^a-z0-9가-힣ぁ-ヶ一-鿿ก-๛]+/).filter(Boolean);

// The city/country the search was scoped to proves nothing about WHICH venue
// this is — every result shares it. 'Garden to Table Chiangmai' matched a
// Chiang Mai walking street on the token 'chiangmai' alone (2026-07-28).
// "Chiang Mai, Thailand" must also block the one-word spelling a venue name
// uses ("Garden to Table Chiangmai"), so the joined form goes in too.
const placeStopwords = (near) => {
  const nearRaw = String(near || '').toLowerCase();
  const stop = new Set(nearRaw.split(/[^a-z0-9]+/).filter((w) => w.length >= 3));
  for (const part of nearRaw.split(',')) {
    const joined = part.replace(/[^a-z0-9]/g, '');
    if (joined.length >= 3) stop.add(joined);
  }
  return stop;
};

// The venue-name tokens that actually IDENTIFY it: generic/category words and
// the search area's own name stripped out. Empty result = nothing to verify
// identity with, so callers must refuse to match at all.
export function distinctiveTokens(name, near) {
  const stop = placeStopwords(near);
  // Each word once: "Chola Cafe - Biryani House - Best Biryani in Singapore"
  // must not count 'biryani' as two shared words (Codex, 11-13).
  return [...new Set(splitTokens(name).filter((w) => w.length >= 3 && !GENERIC.has(w) && !stop.has(w)))];
}

// Pick the search result that shares venue IDENTITY with `name`, or null.
// NAME MATCH ONLY — proximity is NOT identity (the 150m fallback once put
// the ssambap shop NEXT DOOR onto the Manseok Dakgangjeong post; vision
// can't tell two Korean restaurants apart from a table photo). Among matching
// results the MOST shared distinctive tokens wins, not FSQ rank: "Nami Island"
// took "Gamja Island" over the real "Nami Island (남이섬)" when first-match
// ruled and the impostor sorted first (live repro 2026-08-07).
// A two-character capitals brand our name opens with must be in their name
// (initialismBrand/namesBrand in lib/commons): "PS.Cafe Marina Bay Sands" took
// the Marina Bay Sands Boardwalk's skyline on 'sands' alone (live 11-29).
export { initialismBrand };

export function pickVenueHit(name, near, results, opts = {}) {
  return rankVenueHits(name, near, results, opts)[0]?.r ?? null;
}

// A name without its bracketed second spelling, flattened: "Nudake Teahouse
// (누데이크 티하우스)" → "nudaketeahouse".
const coreFlat = (s) => flatName(String(s).replace(/\([^)]*\)/g, ' '));

// Every result that shares venue identity with `name`, best first: most shared
// distinctive words, then the most of THEIR name found inside ours. The second
// key settles a chain's branches: for "NUDAKE Tea House (Seongsu)" both NUDAKE
// shops and "Nudake Teahouse" share the one word, and first-in-the-list took
// the Apgujeong dessert shop (2026-11-28); "nudaketeahouse" sits inside our
// name, "nudake" is only its start.
export function rankVenueHits(name, near, results, { event = false } = {}) {
  const ourTokens = distinctiveTokens(name, near);
  if (!ourTokens.length) return [];
  const stop = placeStopwords(near);
  const oursFlat = flatName(name);
  // The word our name leads with — in each script it is written in. A name
  // given twice ("쿠라리에 (KURARIE)", "Jumunjin Lighthouse (주문진등대)") leads with
  // both; a result may carry either one alone (Codex, 11-13).
  const latin = (t) => /^[a-z0-9]+$/.test(t);
  const leads = [ourTokens[0], ourTokens.find((t) => latin(t) !== latin(ourTokens[0]))].filter(Boolean);
  const ranked = [];
  for (const r of results || []) {
    const rf = flatName(r.name);
    if (!rf) continue;
    // Token match must be on a WORD boundary of the result, not a substring of
    // the flattened blob: "NAM Kitchen" matched "Vietnam Kitchen" because
    // 'nam' sits inside 'vietnam', and "Sen Restaurant" matched "Essence".
    const theirTokens = new Set(splitTokens(r.name));
    if (!event && !namesBrand(r.name, name)) continue;
    let score = ourTokens.filter((t) => theirTokens.has(t)).length;
    // Whole-name containment used to skip the stopword rules entirely, so
    // "Kin Specialty Coffee" passed for "Tonkin Specialty Coffee". Require the
    // contained name to carry a distinctive token of its own.
    // Their entire name sits inside ours: "주문진등대" in "Jumunjin Lighthouse (주문진등대)".
    const wholeNameInside = rf.length >= 3 && oursFlat.includes(rf);
    if (!score && wholeNameInside) {
      score = [...theirTokens].filter((t) => t.length >= 3 && !GENERIC.has(t) && !stop.has(t) && ourTokens.includes(t)).length;
    }
    // One shared word is a match only when it is the word our name LEADS with.
    // Any later word is usually the district or what the place sells, and a
    // neighbour has it too: "Chipotle Gangnam" took Gangnam Myeonok's cold
    // noodles on 'gangnam', "NUDAKE Tea House" the OSULLOC Tea House on 'tea',
    // "Chiikawa Ramen Buta" RAMEN TOMIRAI on 'ramen', "Ignis Table" Tai'an
    // Table on 'table' (twelve live heroes, owner photo review 2026-11-13).
    // And the result must then be OUR name cut short ("% Arabica" for
    // "% Arabica Baitasi Store"), not another name that opens the same way:
    // "Atelier Kau Lou & Opia" took Atelier By Taste Buds on 'atelier'.
    // Two shared words still match without the lead: "1932 (Raffles Grand
    // Hotel d'Angkor)" is inside the Raffles Grand Hotel d'Angkor.
    // event: the name is an EVENT's ("2026 Haddaway concert in Seoul"), which leads
    // with a year or a sponsor; the lead-word rules are for places.
    if (!event && score === 1 && ourTokens.length > 1 && !wholeNameInside) {
      // What follows in brackets is the same name in another script or
      // language ("Marble Mountain (Ngũ Hành Sơn)"), and a word of theirs that
      // is ours respelled ("Mountain" for "Mountains", "Shinshoji" for
      // "Shinsho-ji") is not a rival word either.
      const ours = (t) => ourTokens.some((u) => u === t || (u.length >= 4 && t.length >= 4 && u.slice(0, 4) === t.slice(0, 4))) || oursFlat.includes(t);
      const theirOwn = splitTokens(String(r.name).replace(/\([^)]*\)/g, ' '))
        .filter((t) => /^[a-z0-9]{3,}$/.test(t) && !GENERIC.has(t) && !stop.has(t) && !KIND_OF_PLACE.has(t));
      // A kind word of ours may come back translated: "Düden Şelalesi" for
      // "Duden Waterfalls", "Alaaddin Tepesi" for "Alaaddin Hill Park". So
      // theirs may carry as many unknown words as ours has kind words — but
      // only when ours is ONE name word plus its kind. "Wat Arun Temple" has
      // two, and "Wat Pho" must not ride in on the temple (Codex, 11-13).
      const ourCore = ourTokens.filter((t) => !KIND_OF_PLACE.has(t));
      const ourKinds = ourCore.length === 1 ? splitTokens(name).filter((t) => KIND_OF_PLACE.has(t) || PLACE_GENERIC.has(t)).length : 0;
      const unknown = theirOwn.filter((t) => !ours(t)).length;
      if (!leads.some((l) => theirTokens.has(l)) || unknown > ourKinds) score = 0;
    }
    // A one-word name must be the word THEY lead with. "NÔM" (a dining room)
    // took the chicken-rice shop "Cơm Gà Ta Quảng Nôm" twice, once before and
    // once after its first photo was thrown out: our whole name is the last
    // word of theirs. "Spago" for "Spago Istanbul by Wolfgang Puck" and
    // "Mabou" for "Restaurant Mabou" lead with it (owner photo review 11-13).
    if (!event && score === 1 && ourTokens.length === 1 && !wholeNameInside) {
      const theirLead = splitTokens(String(r.name).replace(/\([^)]*\)/g, ' '))
        .find((t) => /^[a-z0-9]{3,}$/.test(t) && !GENERIC.has(t) && !stop.has(t));
      if (theirLead && theirLead !== ourTokens[0]) score = 0;
    }
    if (score <= 0) continue;
    // Both names say which branch in their brackets, and not the same one:
    // "Nudake Teahouse (Apgujeong)" for our "NUDAKE Tea House (Seongsu)" is
    // the other shop, however much of the name it shares (Codex, 11-28).
    const ourBranch = bracketWords(name);
    const theirBranch = bracketWords(r.name);
    // "(Tiantan)" and "(Tian Tan)" are one bracket spelt two ways (Codex, 11-29).
    const ourSq = ourBranch.join('');
    const theirSq = theirBranch.join('');
    if (ourBranch.length && theirBranch.length && !theirBranch.some((t) => ourBranch.includes(t)) &&
        !ourSq.includes(theirSq) && !theirSq.includes(ourSq)) continue;
    const core = coreFlat(r.name);
    ranked.push({ r, score, contained: core.length >= 3 && oursFlat.includes(core) ? core.length : 0 });
  }
  // Stable: equal on both keys keeps Foursquare's order, as before.
  return ranked.sort((a, b) => (b.score - a.score) || (b.contained - a.contained));
}

// Is the top hit one of several equals — the same name at more than one
// address? With nothing else to tell them apart, any pick is a coin toss
// between branches, and the photo must be of THIS one (owner photo review
// 2026-11-13: "a photo is held to the spot, not to the name").
export function topHitIsTied(ranked) {
  return ranked.length > 1 && ranked[1].score === ranked[0].score && ranked[1].contained === ranked[0].contained;
}

// A search for the lead word alone brings back every venue CALLED that word.
// When our name has more of its own, a hit must carry more of it than the
// lead: "Atelier Kau Lou & Opia" took a Shanghai shop called just "Atelier"
// in the first trial of the lead-word search, while "Nudake Teahouse" carries
// "teahouse" beyond "nudake" (2026-11-28). A one-word name ("Caravan") has
// nothing more to carry, and the one-word rule in rankVenueHits covers it.
export function moreThanTheLead(name, near, hit, lead) {
  if (distinctiveTokens(name, near).length < 2) return true;
  return hit.score >= 2 || hit.contained > lead.length;
}

// The same name, written the same way, at the spot we hold. "MUSEUM 1" (Busan,
// Centum City) has no distinctive word — "museum" is generic and "1" too short
// — so the name test refuses it, while Foursquare has "Museum 1" 6 m from our
// coordinates (2026-11-28). An identical name at the identical place is the
// venue whatever its words are; the distance is what proves it, so this needs
// our coordinates and a result within EXACT_NAME_NEAR_M of them.
export const EXACT_NAME_NEAR_M = 50;
export function exactNameAtSpot(name, results) {
  const ours = coreFlat(name);
  if (ours.length < 3) return null;
  // Brackets may only differ when they hold the name in another script:
  // "The Coffee House (North Wing)" is not "(South Wing)" (Codex, 11-28).
  // "(1F)" against "(2F)" holds no word of three letters and is still another
  // floor (Codex, 11-29): any Latin letter or digit in a bracket counts.
  const same = (r) => flatName(r.name) === flatName(name) ||
    (coreFlat(r.name) === ours && !latinBracket(r.name) && !latinBracket(name));
  // Nearest first: a namesake 40 m off must not beat the venue at 3 m.
  return (results || [])
    .filter((r) => r.distance != null && r.distance <= EXACT_NAME_NEAR_M && same(r))
    .sort((a, b) => a.distance - b.distance)[0] ?? null;
}

const latinBracket = (s) => (String(s).match(/\([^)]*\)/g) || []).some((b) => /[a-z0-9]/i.test(b));

// The Latin words inside a name's brackets — a branch or wing ("Seongsu",
// "South Wing"), as opposed to the same name in Hangul or kana.
function bracketWords(s) {
  return (String(s).match(/\([^)]*\)/g) || []).flatMap((b) => splitTokens(b).filter((t) => /^[a-z]{3,}$/.test(t)));
}

// The name Google stores is often a billboard — "Vandal Restaurant | Elevated
// Global Street Food", "Vietnamese Food - Hue Local Food & FastFood 22
// Restaurant (Huế)" — and Foursquare's search, which wants the name a venue
// registered, returns NOTHING for it. 17 of 19 restored guides drew "0
// tried" on 2026-08-23 for exactly this. The query is the part before the
// first " | ", " – ", " — " or " - " and before any "(…)", as long as that
// part still carries a distinctive token; identity matching (pickVenueHit)
// keeps using the FULL name, so a shorter query cannot admit a wrong venue.
export function venueQuery(name, near) {
  const full = String(name || '').trim();
  const head = full.split(/\s+[|–—-]\s+/)[0].replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return head && head !== full && distinctiveTokens(head, near).length ? head : full;
}

// Foursquare: match the venue by name near its stored coordinates, then pull
// its photos. Returns [] when no key, no confident match, or no photos.
// A landmark shares its name with the café beside it: "El Micalet" is
// Valencia's bell tower AND the ice-cream terrace on the square under it, and
// on 2026-10-17 the tower's guide was offered the terrace's coffee cups —
// signage reading "El Micalet", so vision said yes. When the caller says the
// subject is a landmark, results Foursquare files as food or drink are left out
// before the name match — Foursquare ranked the terrace first and the tower
// itself ("Torre del Micalet", Tower / Historic Site) second.
// Ends on "not a letter" rather than \b: \b is ASCII-only, so it never fires
// after the é of "Café" and the commonest food category slipped through.
export const DINING_CATEGORY = /\b(caf[eé]s?|caff[eè]|coffee|restaurants?|bars?|pubs?|bakery|bakeries|ice cream|gelat\w*|dessert|food|bistro|tea ?room|diner|pizz\w*|brewer\w*|wine|cocktail|snack|juice|steakhouse|sushi|noodle|burger|buffet)(?![a-zà-ÿ])/i;
export const isDiningHit = (hit) => (hit?.categories || []).some((c) => DINING_CATEGORY.test(String(c?.name || c?.short_name || '')));

export async function fsqVenuePhotos({ name, lat, lng, near, limit = 4, landmark = false, event = false }) {
  const key = process.env.FOURSQUARE_API_KEY;
  if (!key || !name) return [];
  if (lat == null && !near) return [];
  try {
    // Coordinates when we have them (Google-sourced venue posts); otherwise a
    // "near" text anchor ("Bali, Indonesia") — covers web-discovered trendy
    // spots that carry no place object (the Cure Bali / Pak Gula blind spot).
    const search = (query) => fsqFetch(`/places/search?${lat != null
      ? new URLSearchParams({ query, ll: `${lat},${lng}`, radius: '400', limit: '3' })
      : new URLSearchParams({ query, near, limit: '3' })}`);
    const short = venueQuery(name, near);
    let res = await search(short);
    if (!res.ok) {
      // Diagnose silently-failing searches ONCE (a 400 here looked like "auth
      // OK, zero candidates" and produced a 0-fix full run).
      if (!fsqVenuePhotos._logged) {
        fsqVenuePhotos._logged = true;
        console.log(`  [fsq] search FAILED ${res.status}: ${(await res.text().catch(() => '')).slice(0, 250)}`);
      }
      return [];
    }
    let body = await res.json();
    // The short query is the likelier hit; the full billboard name is the
    // fallback, not the other way round.
    if (!(body.results || []).length && short !== name) {
      const full = await search(name);
      if (full.ok) body = await full.json();
    }
    if (!fsqVenuePhotos._shape) {
      fsqVenuePhotos._shape = true;
      console.log(`  [fsq] first search OK — keys: ${Object.keys(body).join(',')} · results: ${(body.results || []).length}`);
      if ((body.results || [])[0]) console.log(`  [fsq] first result keys: ${Object.keys(body.results[0]).join(',').slice(0, 150)}`);
    }
    const results = body.results || [];
    const pool = (rs) => (landmark ? rs.filter((r) => !isDiningHit(r)) : rs);
    // Confidence: a result must share venue IDENTITY with ours (the vision
    // gate still has the final say — this just avoids junk lookups). The
    // matcher itself is pickVenueHit() above, extracted so tests can replay
    // real incidents against it without the network.
    const sameSpot = lat != null ? exactNameAtSpot(name, pool(results)) : null;
    if (!sameSpot && !distinctiveTokens(name, near).length) {
      // Nothing distinctive left (e.g. 'The Coffee House Bangkok'): any hit would
      // rest on generic or city words, which is exactly how wrong venues got in.
      console.log(`  [fsq] "${name}" has no distinctive token after stopwords — refusing a name match`);
      return [];
    }
    let hit = sameSpot || pickVenueHit(name, near, pool(results), { event });
    // The query carries every word of our name, and Foursquare ranks by any of
    // them: "Chipotle Gangnam" returned three Gangnam Myeonok noodle shops and
    // no Chipotle, "NUDAKE Tea House" two OSULLOC tea houses — while a search
    // for the name's own lead word lists the venue first (2026-11-28). Ask
    // once more with that word. The identity test is the same full-name one,
    // and a lead-word search is where a chain's branches come back together,
    // so a tie between them is refused rather than picked.
    const lead = distinctiveTokens(venueQuery(name, near), near)[0];
    if (!hit && !event && lead && lead !== flatName(short)) {
      const again = await search(lead);
      if (again.ok) {
        // Our name says which branch ("Sakura Coffee (East)"): a hit that does
        // not say the same is any branch of the chain, and the lead-word search
        // is where all of them come back (Codex, 11-29).
        const cues = branchCues(name);
        const ranked = rankVenueHits(name, near, pool((await again.json()).results || []), { event })
          .filter((h) => moreThanTheLead(name, near, h, lead))
          .filter((h) => { const theirs = branchCues(h.r.name); return cues.every((w) => theirs.includes(w)); });
        if (ranked.length && !topHitIsTied(ranked)) hit = ranked[0].r;
        else if (ranked.length) console.log(`  [fsq] "${name}": ${ranked.length} branches answer to "${lead}" with nothing to tell them apart — refusing`);
      }
    }
    if (!hit) {
      if (!fsqVenuePhotos._nohit) { fsqVenuePhotos._nohit = true; console.log(`  [fsq] no hit for "${name}" — results were: ${results.map((r) => r.name + '@' + r.distance + 'm').join(' | ').slice(0, 160)}`); }
      return [];
    }
    const placeId = hit.fsq_place_id || hit.fsq_id; // new API vs legacy field name
    const pres = await fsqFetch(`/places/${placeId}/photos?limit=${limit}`);
    if (!pres.ok) {
      if (!fsqVenuePhotos._pfail) { fsqVenuePhotos._pfail = true; console.log(`  [fsq] photos FAILED ${pres.status}: ${(await pres.text().catch(() => '')).slice(0, 200)}`); }
      return [];
    }
    const photos = await pres.json();
    if (!fsqVenuePhotos._pshape) { fsqVenuePhotos._pshape = true; console.log(`  [fsq] first photos OK — isArray:${Array.isArray(photos)} len:${Array.isArray(photos) ? photos.length : Object.keys(photos).join(',')}`); }
    // Foursquare photos are phone uploads, so most are portrait — and the hero
    // slot crops to 16:9, which takes a 1080×1920 shot and throws away most of
    // it, frequently the part that identified the place. A landscape frame of the
    // same venue survives that crop intact, so landscape sorts first while
    // portrait stays available for venues that have nothing else.
    return (photos || [])
      .map((p) => ({
        url: `${p.prefix}original${p.suffix}`,
        credit: `Photo: Foursquare user content (${hit.name})`,
        license: 'foursquare',
        source: `https://foursquare.com/v/${placeId}`,
        w: p.width || 0,
        h: p.height || 0,
      }))
      .sort((a, b) => {
        // Google Discover only serves large cards from images ≥1200px wide, and
        // the hero doubles as og:image — so Discover-eligible photos outrank the
        // rest, with the existing landscape preference as the tiebreak.
        const wide = (x) => (x.w ? (x.w >= 1200 ? 0 : 1) : 0.5); // unknown sits between
        const land = (x) => (x.w && x.h ? (x.w > x.h ? 0 : 1) : 0.5);
        return wide(a) - wide(b) || land(a) - land(b);
      });
  } catch {
    return [];
  }
}

// Flickr: CC-licensed photos taken AT the venue (geo radius + text). License
// ids: 1,2,3,4,5,6 = CC family; 7 = no known restrictions; 9,10 = CC0/PDM.
const FLICKR_LICENSES = '1,2,3,4,5,6,7,9,10';
const LICENSE_LABEL = {
  1: 'CC BY-NC-SA 2.0', 2: 'CC BY-NC 2.0', 3: 'CC BY-NC-ND 2.0',
  4: 'CC BY 2.0', 5: 'CC BY-SA 2.0', 6: 'CC BY-ND 2.0',
  7: 'No known copyright restrictions', 9: 'CC0', 10: 'Public Domain Mark',
};

// DORMANT BY DECISION, not by accident: the Flickr API is paid, so no key is
// configured and none should be requested — that is the whole reason Openverse
// (which indexes Flickr's CC photos for free) was added below. Proposing "just
// get a Flickr key" re-litigates a settled verdict; it happened once on
// 2026-08-15 and the owner had to correct it.
export async function flickrPhotos({ name, lat, lng, near, limit = 4 }) {
  const key = process.env.FLICKR_API_KEY;
  if (!key || !name) return [];
  // Flickr had NO identity check at all: a relevance search returned whatever
  // matched loosely, and with no lat/lng it searched the whole world. Every
  // guard in this file protected only the Foursquare branch, so the fallback
  // path — the common one, since FSQ often has nothing — was unguarded.
  // The stopword list is the shared GENERIC one above: it was once a separate
  // copy here (GENERIC_F) and only the FSQ copy got new additions.
  const wordsOf = splitTokens;
  const ourWords = distinctiveTokens(name, near);
  if (!ourWords.length) return [];  // nothing distinctive to verify against
  if (lat == null || lng == null) return [];  // a global text search is not evidence of place
  try {
    const q = new URLSearchParams({
      method: 'flickr.photos.search',
      api_key: key,
      text: name,
      license: FLICKR_LICENSES,
      content_types: '0', // photos only
      media: 'photos',
      sort: 'relevance',
      per_page: String(limit),
      extras: 'url_h,url_k,url_l,url_o,owner_name,license',
      format: 'json',
      nojsoncallback: '1',
    });
    if (lat != null && lng != null) {
      q.set('lat', String(lat)); q.set('lon', String(lng)); q.set('radius', '1');
    }
    const res = await fetch(`https://api.flickr.com/services/rest/?${q}`);
    if (!res.ok) return [];
    const j = await res.json();
    return (j.photos?.photo || [])
      // The photo's own title must carry one of the venue's distinctive words —
      // proximity alone puts every neighbouring shop's photo in range.
      .filter((p) => {
        const t = new Set(wordsOf(p.title || ''));
        return ourWords.some((w) => t.has(w));
      })
      .map((p) => ({
        // h (1600px) first: url_l tops out at 1024, below Google Discover's
        // 1200px large-card minimum. k (2048) next; o (original) can be a
        // multi-MB LCP so it stays the last resort alongside l.
        url: p.url_h || p.url_k || p.url_l || p.url_o,
        credit: `Photo: ${p.ownername} / Flickr (${LICENSE_LABEL[p.license] || 'CC'})`,
        license: 'flickr-cc',
        source: `https://www.flickr.com/photos/${p.owner}/${p.id}`,
      }))
      .filter((p) => p.url);
  } catch {
    return [];
  }
}

// ── Openverse (api.openverse.org) — free CC-image index that covers Flickr,
// Wikimedia, SMK and others. Added 2026-08-08 when Flickr moved API keys
// behind a PRO subscription: this reaches Flickr's CC photos without one.
// No geo filter exists here, so identity leans entirely on the distinctive-
// token match (title/tags) plus the near-name in the query; every candidate
// still faces the vision gate + audit like the rest. Licenses are DELIBERATELY
// narrower than FLICKR_LICENSES: by/by-sa/cc0/pdm only — this is a commercial
// site, and an NC photo is a licensing claim waiting to happen.
// venue: the name is a PLACE's name, so its lead word must be in the photo's
// title or tags. Events call this too ("2026 LE SSERAFIM Tour … in Macau"),
// and an event name leads with a year or a sponsor; they keep the old
// any-one-word test and their own act-anchor check downstream (Codex, 11-13).
export async function openversePhotos({ name, near, limit = 4, venue = false }) {
  if (!name) return [];
  const ourWords = distinctiveTokens(name, near);
  if (!ourWords.length) return [];
  try {
    const q = new URLSearchParams({
      q: near ? `${name} ${near}` : name,
      license: 'by,by-sa,cc0,pdm',
      page_size: String(Math.max(limit * 3, 10)), // room to filter by identity
    });
    const res = await fetch(`https://api.openverse.org/v1/images/?${q}`, {
      headers: { 'User-Agent': 'WanderAtlasBot/1.0 (https://wanderatlasguides.com)' },
    });
    if (!res.ok) return []; // 429 (anonymous rate cap) or outage: just no candidates tonight
    const j = await res.json();
    return (j.results || [])
      .filter((r) => {
        const t = new Set(splitTokens(`${r.title || ''} ${(r.tags || []).map((x) => x?.name || '').join(' ')}`));
        // With no place on a map to hold it to, one shared word vouches only
        // when it is the word our name leads with; otherwise two (the same
        // rule as pickVenueHit, owner photo review 2026-11-13).
        const n = ourWords.filter((w) => t.has(w)).length;
        if (!venue) return n >= 1;
        if (!namesBrand(`${r.title || ''} ${(r.tags || []).map((x) => x?.name || '').join(' ')}`, name)) return false;
        return n >= 2 || (n === 1 && (ourWords.length === 1 || t.has(ourWords[0])));
      })
      // Below Discover's 1200px large-card bar a photo costs a queue slot later.
      .filter((r) => (r.width || 0) >= 1024)
      .slice(0, limit)
      .map((r) => ({
        url: r.url,
        credit: `Photo: ${r.creator || 'unknown'} / ${r.source || 'Openverse'} (${String(r.license || 'cc').toUpperCase()})`,
        license: 'openverse-cc',
        source: r.foreign_landing_url || r.url,
        // The uploader's title is the identity evidence downstream filters
        // read (the event tier requires the act's anchor token in it).
        title: r.title || '',
      }))
      .filter((p) => p.url);
  } catch {
    return [];
  }
}

// Ordered candidate stream for one venue — Foursquare (actual venue) first,
// Flickr geo (taken at the spot) second, Openverse (CC index, incl. Flickr's
// CC photos, no key needed) last.
// event: the caller is looking for an EVENT by its name (threads-daily). The
// place-name rules stay off for it (Codex, 11-13).
export async function venuePhotoCandidates({ name, lat, lng, near, landmark = false, event = false }) {
  const out = [];
  out.push(...(await fsqVenuePhotos({ name, lat, lng, near, landmark, event })));
  out.push(...(await flickrPhotos({ name, lat, lng, near })));
  out.push(...(await openversePhotos({ name, near, venue: !event })));
  return out;
}
