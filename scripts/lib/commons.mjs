// Wikimedia Commons image search.
// Returns ACCURATE, freely-licensed (CC / public-domain) photos of a named
// place. Unlike stock search, a query for "Gyeongbokgung Palace" returns actual
// photos OF Gyeongbokgung — not a random palace. URLs on upload.wikimedia.org
// are content-addressed and permanent, so they're safe to hotlink from a static
// site. CC-BY/BY-SA require attribution, which we render under the image.
import { politeFetch } from './polite-fetch.mjs';
import { shortArtist } from './photo-credit.mjs';
import { isUsedImage } from './hero-url.mjs';

const UA =
  'WanderAtlas/1.0 (https://wanderatlasguides.com; contact via site)';
// Commons throttles bursts with 429; a throttle window must not read as "no
// photo" (it did — see polite-fetch.mjs). Three tries, short backoff.
const cfetch = (url) => politeFetch(url, { headers: { 'User-Agent': UA }, tries: 3, baseMs: 2500 });

const stripHtml = (s = '') =>
  String(s).replace(/<[^>]+>/g, '').replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();

/**
 * The Commons API appends its own campaign query to every image URL it returns:
 *   …/1920px-Foo.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo…
 * Stored verbatim, that tail reaches the reader's browser — where content
 * blockers see utm_source/utm_campaign/utm_content and cancel the request. The
 * server answers 200 to curl and the reader still gets an empty frame, which is
 * why this hid for so long: 477 of 860 guides had a blocked hero on 2026-08-10,
 * and only body photos (which never carried the tail) still loaded.
 *
 * It was found once before, on 2026-08-04, and repaired in 24 posts by
 * scripts/normalize-wikimedia-heroes.mjs — but the SOURCE kept re-adding it, so
 * 24 became 477 in six days. That is the reason this lives here, at the one
 * place every Commons URL enters the codebase, rather than in another sweeper.
 * Wikimedia serves the identical file without the query.
 */

/** A thumbnail is never larger than its original: the smaller of the two is what is served. */
export const servedDim = (thumb, orig) => (thumb && orig ? Math.min(thumb, orig) : thumb || orig || 0);
export const cleanCommonsUrl = (u) =>
  String(u ?? '')
    .replace(/\?utm_source=commons\.wikimedia\.org(?:&utm_[a-z]+=[A-Za-z0-9_.-]*)*/g, '')
    // Since 2026-08-31 the API hands back thumbnails on thumb.wikimedia.org.
    // Every host check downstream — identity, width ladder, normaliser, probe —
    // knew only upload.wikimedia.org, so a photo on the new host slid past the
    // Commons metadata gate as "not a Commons file" (7 live heroes by 09-02).
    // upload.wikimedia.org serves the identical thumb path, so the host is
    // folded here, at the same single entry point that strips the tracking
    // query, rather than taught to each of the four checks separately.
    .replace(/^https:\/\/thumb\.wikimedia\.org\//, 'https://upload.wikimedia.org/');

// Every word of a string, accents folded and punctuation split out — the
// same normalisation tokens() does, minus the length filter. Words of 1-2
// characters are noise as search anchors (why tokens() drops them) but they
// are identity inside a hyphenated name: "U-Know" is not "know".
// Accent fold shared by every comparison in this file. Đ/đ has no NFD
// decomposition, so without the explicit map "Đà Lạt" folded to "a lat".
// Both sides of a comparison must go through this: on 2026-10-12 the Sapa
// run compared the folded anchor "muong" against the raw file title
// "mường hoa valley" and rejected all 14 geotagged Mường Hoa photos.
export const fold = (s = '') =>
  String(s).replace(/[Đđ]/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const allWords = (s = '') =>
  // Fold accents BEFORE stripping non-ASCII, else "Tiësto" splits into
  // "ti" + "sto" and neither is the act (2026-08-15).
  fold(s)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

export const tokens = (s = '') => allWords(s).filter((w) => w.length > 2);

// Generic event/tour words that must NOT become the image anchor — otherwise
// "Post Malone…" anchors on "post" and "UFC Fight Night…" on "fight", matching
// unrelated photos. Skipping them keeps the anchor on the distinctive proper noun
// (the act's name), so a concert hero only matches when it's actually that act.
export const ANCHOR_STOP = new Set([
  'concert', 'concerts', 'festival', 'festivals', 'tour', 'tours', 'live', 'world',
  'with', 'feat', 'featuring', 'show', 'night', 'nights', 'fight', 'grand', 'prix',
  'formula', 'open', 'cup', 'final', 'finals', 'championship', 'championships',
  'anniversary', 'opener', 'week', 'weekend', 'music', 'international', 'presents',
  'stadium', 'arena', 'vision', 'edition', 'official', 'post', 'big', 'ass', 'the',
  'and', 'asia', 'asian', 'summer', 'winter', 'series', 'games', 'league',
  // Nation adjectives — "Italian Grand Prix" must not anchor on "italian" (→ an
  // Italian landscape painting); let it fall to the event-type image.
  'italian', 'spanish', 'french', 'german', 'korean', 'japanese', 'chinese',
  'vietnamese', 'thai', 'turkish', 'indian', 'malaysian', 'indonesian', 'filipino',
  'taiwanese', 'continental', 'european', 'americas', 'national', 'live',
  // Months — "SEPTEMBER Grand Sumo Tournament" anchored on "september" and the
  // candidates were a tightrope walker, a school choir and a ribbon-cutting:
  // September things, none of them sumo. A month is a date, never the act.
  'january', 'february', 'march', 'april', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
]);

// A COMMON word that keyToken ends up choosing as an event's anchor (forever,
// football, super, moon, autumn…). It is the weakest key an event has — worse
// than its venue — and never identity on its own (2026-08-16 "After Forever",
// 2026-08-22 "Vietnamese Super Cup" → twelve German handball Super Cups).
export const COMMON_ANCHOR = /^(forever|football|soccer|super|moon|open|autumn|spring|summer|winter|snooker|festival|fest|cup|final|live|show|night|day|street|park|city|world|music|art|food|film|beer|wine|light|fire|water|sea|lake|river|hill|mountain|garden|market)$/;

// Is this word ordinary English, and therefore not identity on its own?
//
// COMMON_ANCHOR above is the hand-written half and it can never be finished —
// "quick", "one", "style" and "surprises" were all missing from it, and each
// one shipped a photo of something else (2026-09-10). The measured half comes
// from our own guides: a word our English prose writes in lower case
// mid-sentence is an ordinary word, a word it never lower-cases is a name.
// Rebuilt by scripts/build-common-words.mjs; see that file for the numbers.
//
// Read with readFileSync, not a JSON import: this module is also loaded by
// plain-TS checks where a .json import needs resolveJsonModule.
import { readFileSync as _readCommonWords } from 'node:fs';
const COMMON_WORDS = (() => {
  try {
    const raw = JSON.parse(_readCommonWords(new URL('../../data/common-words.json', import.meta.url), 'utf8'));
    return new Set(raw.words ?? []);
  } catch { return new Set(); }
})();
export const isCommonAnchor = (w) => {
  const t = String(w ?? '').toLowerCase();
  return !!t && (COMMON_ANCHOR.test(t) || COMMON_WORDS.has(t));
};

// Most distinctive word of a name — e.g. "Gyeongbokgung Palace" -> "gyeongbokgung",
// "Post Malone – Big Ass World Tour" -> "malone", "UFC Fight Night …" -> "ufc".
export const keyToken = (s = '', exclude = '') => {
  const all = tokens(s); // already length > 2
  const ordinal = (w) => /^\d+(st|nd|rd|th)$/i.test(w); // "83rd" must not anchor
  const yearLike = (w) => /^(19|20)\d{2}$/.test(w); // "2026" must not anchor either
  // Optional: words that name the WHERE, not the WHAT. An event's own city
  // in its name ("Dubai Summer Surprises", "Hue Festival") is the least
  // distinctive word in it — anchoring there searched Commons for the city
  // and found skyline photos of nothing in particular. Callers that know the
  // post's region/country pass them here; every other caller is unchanged.
  const excl = new Set(tokens(exclude));
  const bad = (w) => ANCHOR_STOP.has(w) || ordinal(w) || yearLike(w) || excl.has(w);
  // The act's name is almost always the FIRST word, and K-pop acts are short:
  // "BTS World Tour – Arlington" anchored on "arlington" (tokens() drops
  // ≤2-char words and the >3 preference skipped "bts"), "F4 … Meteor Garden"
  // on "meteor", "PLK Stade de France" on "stade", "U-Know … Yunho" on
  // "know". Thirteen of the 33 photoless event posts on 2026-08-15 were this
  // one defect — searching Commons for the venue or tour name instead of the
  // act, and finding nothing, while "BTS concert" returns CC Wembley photos.
  // So: a short (2-3 char) leading word that is not a stop-word anchors,
  // ahead of the length>3 preference. Only the FIRST word gets this
  // exemption — "Live at F1" must not anchor on "f1".
  // Accents fold first ("Tiësto" → "tiesto", not "ti"), and a hyphenated
  // lead word is one name ("U-Know" → "u-know", not "know").
  const folded = fold(s);
  const leadRaw = folded.match(/^[^a-z0-9]*([a-z0-9]+(?:-[a-z0-9]+)*)/)?.[1] || '';
  const leadCore = leadRaw.replace(/-/g, '');
  if (leadRaw.includes('-') && leadCore.length >= 3 && !bad(leadCore)) return leadRaw;
  const lead = leadCore.length >= 2 && leadCore.length <= 3 ? leadCore : '';
  if (lead && !bad(lead) && !/^(an?|of|in|at|to|on|by|de|la|el|le|il|un|le|the)$/.test(lead)) return lead;
  // If EVERY token is a stop-word/ordinal (e.g. "Italian Grand Prix" → all stops),
  // return '' — an empty anchor cleanly routes to the event-TYPE image instead of
  // falling back to all[0] ("italian") and fetching an Italian-landscape photo.
  return (
    all.find((w) => w.length > 3 && !bad(w)) ||
    all.find((w) => !bad(w)) ||
    ''
  );
};

// Raw candidate list for a query (ranked by Commons search relevance).
// Only free (CC / public-domain) JPEG/PNG files are returned.
// File titles describing something other than the place as a visitor sees it.
// Construction shots are the common trap: correctly tagged with the landmark's
// name, and full of scaffolding.
// The landmark named as a VANTAGE POINT rather than the subject: 'Chicago from
// under the Cloud Gate' is a photo of office towers, 'Michigan Avenue from Cloud
// Gate' is a photo of a street. Both name the landmark, both pass a subject
// check, and neither shows it — the Cloud Gate carousel opened with one.
const SHOT_FROM_NOT_OF = /\b(?:from|by|near|beside|outside|toward|towards|overlooking|seen\s+from|view\s+from|looking\s+at)\s+(?:the\s+|under\s+the\s+|inside\s+the\s+|in\s+front\s+of\s+the\s+)?$/i;
// Commons search is loose: a "Cloud Gate" query returned an Alan Bean NASA
// portrait (the sculpture is nicknamed The Bean) and a coffee-bean diagram.
// A candidate must actually name the subject, and must name it as the subject
// rather than as the spot the photo was taken from.
// Matched word by word rather than as one string, because Commons file names
// pluralise freely: "Phi Phi Islands" found nothing until "Phi Phi Island"
// (singular, as the uploaders wrote it) also counted.
const stem = (w) => w.replace(/(?:es|s)$/i, '');
// Connectives carry no identity — "Gran Premio DE Aragón" is not more specific
// for containing "de", and requiring it rejected every real photo of the race.
const NAME_STOP = new Set(['de', 'del', 'la', 'las', 'los', 'the', 'of', 'and', 'el', 'le', 'les', 'da', 'do', 'di']);
// A name made of nothing but the city and a KIND of place — "Ulaanbaatar
// Park", "Hanoi Market", "Central Square" — names no particular place. Every
// word of it is also in the file name of every other park in that city, so the
// word test below passed "National Garden Park (Ulaanbaatar)", 2.3km away, as a
// photo of Ulaanbaatar Park, and vision cannot tell one park from another
// (2026-10-12, live on the home page). Such a name proves identity only when a
// file carries it as the PHRASE, in order and unbroken.
const PLACE_KIND = new Set([
  'park', 'garden', 'square', 'market', 'bazaar', 'museum', 'gallery', 'beach',
  'lake', 'river', 'temple', 'church', 'cathedral', 'mosque', 'pagoda', 'shrine',
  'monastery', 'palace', 'castle', 'fort', 'fortress', 'tower', 'bridge', 'mall',
  'plaza', 'street', 'road', 'avenue', 'station', 'stadium', 'arena', 'zoo',
  'aquarium', 'library', 'theatre', 'theater', 'hall', 'center', 'centre', 'city',
  'town', 'old', 'central', 'national', 'public', 'people', 'peoples', 'night',
  'walking', 'waterfront', 'promenade', 'bay', 'hill', 'mountain', 'island',
  'port', 'harbour', 'harbor', 'pier', 'art', 'arts', 'history', 'memorial',
  'monument', 'statue', 'village', 'quarter', 'district', 'downtown', 'main',
  'grand', 'great', 'new', 'botanical', 'botanic', 'amusement', 'children',
  'childrens', 'family', 'sports', 'cultural', 'culture', 'heritage',
].map(stem));
// CamelCase split first: "PeoplesHistoryMuseum.JPG" is three words; and the
// possessive joins up, so "People's" and "Peoples" are one word.
const nameWords = (s) => (fold(String(s ?? '').replace(/['’]/g, '').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')).match(/[\p{L}\p{N}]{2,}/gu) || []).filter((w) => !NAME_STOP.has(w)).map(stem);
export function placeKindOnly(subject, region = '') {
  const reg = new Set(nameWords(region));
  const words = nameWords(subject);
  return words.length > 0 && words.every((w) => reg.has(w) || PLACE_KIND.has(w));
}
// The phrase followed by another kind of business is that business: "Grand
// Palace Hotel" is not the Grand Palace (Codex review, 10-15).
const OTHER_VENUE_AFTER = new Set([
  'hotel', 'hostel', 'resort', 'inn', 'apartment', 'residence', 'condo', 'villa',
  'station', 'metro', 'mrt', 'bt', 'mall', 'restaurant', 'cafe', 'bar', 'pub',
  'hospital', 'school', 'university', 'office', 'clinic', 'bank', 'shop', 'store',
].map(stem));
export function namesPhrase(title, subject) {
  const want = nameWords(subject);
  const have = nameWords(title);
  if (!want.length) return false;
  for (let i = 0; i + want.length <= have.length; i++) {
    if (want.every((w, j) => have[i + j] === w) && !OTHER_VENUE_AFTER.has(have[i + want.length])) return true;
  }
  return false;
}

// One letter added, dropped or changed — and never the first letter. Uploaders
// misspell: Sokcho's hilltop lighthouse is on Commons only as "Sockcho
// Lighthouse 1–3", geotagged 5–38 m from it, and the guide sat photoless for
// eight nights while the patrol offered the hand-rejected breakwater light
// four times (2026-11-28). Long words only: "Seoul"/"Seol" stays a different
// word, and so does any short name a letter off another.
export function oneEditApart(a, b) {
  if (a === b || a.length < 5 || b.length < 5 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
// A kind or trade word is never forgiven a letter: "Hostel" is not a misspelt
// "Hotel", and the hostel next door is another business (Codex, 11-28).
const isKindWord = (w) => {
  const s = stem(w);
  return PLACE_KIND.has(s) || POINT_KIND.has(s) || AREA_WORDS.has(s) || BUSINESS_KIND.has(s) || OTHER_VENUE_AFTER.has(s);
};
/** A misspelling of a NAME word (never of a kind word). */
export const typoTwin = (a, b) => oneEditApart(a, b) && !isKindWord(a) && !isKindWord(b);

// A two-character capitals brand a name opens with ("PS.Cafe", "P.S. Cafe",
// "(PS.Cafe)", "CQ @ Clarke Quay", "28 Restaurant") is too short to count as a
// name word anywhere, so identity fell to what followed it: "PS.Cafe Marina
// Bay Sands" took the Marina Bay Sands Boardwalk's skyline on 'sands' alone
// (live 11-29, and the same before 11-28). Not a brand: an article in
// capitals ("EL PATIO DE SAN LUIS"), or the start of a longer word ("GRŌN",
// "ANZAC", "M14") (Codex, 11-29).
const NOT_A_BRAND = new Set(['el', 'la', 'le', 'lo', 'de', 'da', 'di', 'du', 'al', 'an', 'at', 'by', 'of', 'in', 'on', 'to', 'my']);
const BRAND_AT = /^[\s(\[【「]*([A-Z0-9])\.?([A-Z0-9])\.?(?![\p{L}\p{N}])/u;
export const initialismBrand = (name) => {
  const m = String(name ?? '').match(BRAND_AT);
  const b = m ? (m[1] + m[2]).toLowerCase() : '';
  return b && !NOT_A_BRAND.has(b) ? b : '';
};
// Whether a text names the brand our NAME opens with: as a word ("PS"), dotted
// ("P.S."), run into its kind ("PSCafe"), or spelt out — and spelt out only
// where the next word of our name follows it ("Western Australian Maritime"
// for WA Maritime Museum, the file that guide carries). Any two words have
// initials: "… Boardwalk panorama singapore" is not P.S. (Codex, 11-29).
// A name with no such brand requires nothing.
export const namesBrand = (text, name) => {
  const brand = initialismBrand(name);
  if (!brand) return true;
  const next = (fold(String(name).replace(BRAND_AT, '')).match(/[\p{L}\p{N}]+/gu) || [])[0] || '';
  const t = fold(text).match(/[\p{L}\p{N}]+/gu) || [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === brand) return true;
    if (t[i].startsWith(brand) && t[i].length > brand.length + 2 && isKindWord(t[i].slice(brand.length))) return true;
    if (i + 1 < t.length && t[i] + t[i + 1] === brand) return true;
    if (next && i + 2 < t.length && t[i].length > 2 && t[i + 1].length > 2 && t[i][0] + t[i + 1][0] === brand &&
        stem(t[i + 2]) === stem(next)) return true;
  }
  return false;
};

// typo: a misspelt word counts — but only a word of the CITY (region), and
// only for a file whose own coordinates put it beside the place (see
// TYPO_NEAR_KM): the spelling alone proves nothing. The city is not what tells
// two places apart, so "Sockcho Lighthouse" beside Sokcho Lighthouse is a
// slip; the venue's own name is, so "Marta Cafe" 111 m from "Maria Cafe" is the
// café next door, not a typo (Codex, 11-29).
const PREPOSITION = new Set(['from', 'by', 'near', 'beside', 'outside', 'toward', 'towards', 'overlooking', 'at', 'in', 'on']);
export const namesSubjectNotVantage = (title, subject, { typo = false, everyWord = false, region = '' } = {}) => {
  const words = fold(subject).match(/[\p{L}\p{N}]{2,}/gu) || [];
  if (!words.length) return true;
  const hay = fold(title);
  const haystack = (hay.match(/[\p{L}\p{N}]{2,}/gu) || []).map(stem);
  const city = new Set(nameWords(region));
  const forgive = (w) => typo && city.has(stem(w));
  const has = (w) => haystack.includes(w) || (forgive(w) && haystack.some((h) => typoTwin(h, w)));

  // Short names must match whole: "Cloud Gate" with one word missing is a
  // different place. Long EVENT-style names ("MotoGP Gran Premio de Aragón")
  // must not: Commons files say "Gran Premio de Aragón 2019" or "MotoGP Aragon"
  // — never the full ceremonial title — and the all-words rule sent the owner a
  // two-slide set for a race with hundreds of free photos. 60% of the
  // distinctive words is enough to be talking about the same thing.
  const sig = [...new Set(words.filter((w) => !NAME_STOP.has(w)).map(stem))];
  const matched = sig.filter(has).length;
  const needed = sig.length <= 2 ? sig.length : Math.ceil(sig.length * 0.6);
  if (matched < needed) return false;

  // A viewpoint inverts the vantage rule: "View from Khao Rang" is not a
  // mis-captioned photo of something else, it is the subject itself — the
  // panorama is what visitors climb up for. Without this, every correctly
  // titled photo of a viewpoint's view was filtered before vision ever saw it.
  if (/\b(viewpoint|view\s?point|overlook|observation|lookout|skywalk)\b/i.test(subject)) return true;

  // Where each word of the subject is first mentioned; what stands before it
  // decides whether the photo is OF the place or merely taken FROM it. Every
  // word, not just the first: "Sokcho from the Lighthouse Observatory" opens
  // with the city, and five such views of the town headed Sokcho
  // Lighthouse's list while its own photos waited behind them (2026-11-28).
  const firstAt = (w) => {
    const at = hay.search(new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    // Misspelt, the name is still where the vantage test must look: "View from
    // Sockcho Lighthouse" is a view, not the lighthouse.
    if (at >= 0 || !forgive(w)) return at;
    return [...hay.matchAll(/[\p{L}\p{N}]{2,}/gu)].find((m) => typoTwin(stem(m[0]), stem(w)))?.index ?? -1;
  };
  // Only when choosing (everyWord): the hero audit keeps the first-word test,
  // because live heroes that pass it and fail this — "View of Banff from
  // Gondola" on the gondola guide, the Burj Khalifa view on "At The Top" —
  // are views the guide is about, approved by vision, and the audit would
  // strip them. A word the subject itself puts after "by"/"from" is part of
  // the name: "Gardens by the Bay", "The View from The Shard".
  const subj = fold(subject);
  const ownPreposition = (w) => new RegExp(String.raw`\b(?:from|by|near|beside|outside|toward|towards|overlooking|at)\s+(?:the\s+)?` + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + String.raw`\b`).test(subj);
  const everyChecked = words.filter((w, i) => i === 0 || (!NAME_STOP.has(w) && !PREPOSITION.has(w) && !ownPreposition(w)));
  // When the name has words of its own — not the city, not a kind of place —
  // those are what say where the subject is mentioned. "Wat Arun seen from the
  // Temple of Wat Pho" names Wat Arun first and plainly; the "Temple" after
  // "from" is Wat Pho's (Codex, 11-29). Only a name made of city and kind
  // ("Sokcho Lighthouse") has every word looked at. Without the city we cannot
  // tell which word is which, so every word stays checked.
  const named = region ? everyChecked.filter((w) => !isKindWord(w) && !city.has(stem(w))) : [];
  const checked = !everyWord ? [words[0]] : named.length ? [...new Set([words[0], ...named])] : everyChecked;
  // The name may be written out whole after the "from": in "Sokcho from the
  // Sokcho Lighthouse" the word before "Lighthouse" is "Sokcho", not "the"
  // (Codex, 11-28). Step back over the subject's own words to where its
  // mention starts, then look at what stands before that.
  // A preposition is stepped over only where the name itself puts it before
  // the word that follows: "Sculptures by Merab" is the name, but in "Marina
  // Bay Sands by Gardens by the Bay" the "by" before Gardens is the vantage,
  // however often the name says "by" elsewhere (Codex, 11-29).
  const own = new Set(sig);
  const mentionStart = (at) => {
    for (;;) {
      const prev = hay.slice(0, at).match(/([\p{L}\p{N}]+)[^\p{L}\p{N}]*$/u);
      if (!prev) return at;
      const p = stem(prev[1]);
      const next = hay.slice(at).match(/^[\p{L}\p{N}]+/u)?.[0] ?? '';
      const ours = PREPOSITION.has(prev[1])
        ? ownPreposition(next)
        : own.has(p) || [...own].some((o) => forgive(o) && typoTwin(p, o));
      if (!ours) return at;
      at = prev.index;
    }
  };
  return !checked.some((w) => {
    const at = firstAt(w);
    if (at <= 0) return false;
    const from = everyWord ? mentionStart(at) : at;
    return from > 0 && SHOT_FROM_NOT_OF.test(title.slice(0, from));
  });
};

const UNUSABLE_SUBJECT =
  // Stamps, coins, medals, tickets, emblems, mascots, maps: Commons is full of
  // them for any big event ("Stamp of Indonesia … 2018 Asian Games" was three
  // of the four Asian Games results, 2026-08-22) and none is ever a hero.
  /\b(?:construction|scaffold|scaffolding|crane|renovation|restoration|demolition|closed|closure|notice|signboard|plaque|placard|floor\s?plan|diagram|blueprint|schematic|logo|poster|screenshot|stamp|stamps|coin|coins|medal|medals|ticket|tickets|emblem|mascot|banknote|postcard|map|maps)\b/i;

// Why a file name disqualifies a photo, or '' if it does not. Exported so the
// hero audit applies the same test the carousel does — the Cloud Gate guide
// failed both places at once, and fixing one would have left the other.
// A file whose NAME dates it 15+ years back is an archive shot. Fine for a
// castle; wrong for an event guide — a 1986 paddock photo headed the 2026
// Misano MotoGP page, a 2004 Ferrari the Monza one (owner, 2026-08-15).
// The Commons width prefix ("1920px-") is stripped first so it can't read
// as a year, and the check is exported so callers that know they are
// choosing for an EVENT can apply it; venue posts are left alone.
const ARCHIVE_YEARS = 15;
export function archiveYearProblem(fileName, now = new Date().getFullYear()) {
  const bare = String(fileName).replace(/^\d+px-/, '');
  const m = bare.match(/(?<![0-9])(18[0-9]{2}|19[0-9]{2}|20[0-9]{2})(?![0-9])/);
  return m && now - Number(m[1]) >= ARCHIVE_YEARS ? `archive-${m[1]}` : '';
}

export function heroTitleProblem(fileName, subject, { event = false } = {}) {
  if (UNUSABLE_SUBJECT.test(fileName)) return 'unusable';   // construction, signage, plans
  if (event) { const a = archiveYearProblem(fileName); if (a) return a; }
  if (!namesSubjectNotVantage(fileName, subject)) {
    const words = fold(subject).match(/[\p{L}\p{N}]{2,}/gu) || [];
    const hay = (fold(fileName).match(/[\p{L}\p{N}]{2,}/gu) || []).map(stem);
    return words.every((w) => hay.includes(stem(w))) ? 'vantage' : 'off-subject';
  }
  return '';
}

// Great-circle distance in km.
const haversine = (a, b, c, d) => {
  const R = 6371, r = Math.PI / 180;
  const dLat = (c - a) * r, dLng = (d - b) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
// How far a photo may sit from the place before it is a different place. Wide
// enough for a city-scale subject, far short of "another country".
const SAME_PLACE_KM = 30;
// That ring is for a subject that is itself kilometres wide: a national park,
// a bay, a canal, a town. A restaurant, a temple, a market or a statue is one
// address, and inside 30 km of it stand its own other branches and its
// namesakes. Tim Ho Wan (Central) wore the Po Lam branch 11 km off, Din Tai
// Fung 101 the Xinyi Road shop, the Macau-peninsula Kun Iam temple the Taipa
// one, Cusco's craft market the one in Pisac, Chiayi's Taiping Old Street the
// one in Douliu: 50-odd live heroes, every one inside the old ring (owner
// photo review 2026-11-13). Measured on the 1,618 geotagged venue heroes:
// 1,498 sit within 2 km of the place, and of the 59 beyond 5 km a third were
// another place of the same name.
const POINT_PLACE_KM = 3;
// How close a file's own coordinates must be before a one-letter misspelling
// of the name is forgiven. Sokcho's "Sockcho Lighthouse" files sit 5–38 m off.
export const TYPO_NEAR_KM = 0.3;
const AREA_WORDS = new Set([
  'lake', 'lago', 'laguna', 'lagoon', 'bay', 'bahia', 'baie', 'river', 'rio', 'canal', 'canyon', 'valley', 'valle',
  'gorge', 'island', 'isla', 'ile', 'koh', 'ko', 'pulau', 'nusa', 'mountain', 'mount', 'mt', 'monte', 'cerro', 'uul',
  'volcano', 'glacier', 'coast', 'costa', 'peninsula', 'desert', 'forest', 'trail', 'track', 'fall', 'waterfall',
  'pass', 'archipelago', 'fjord', 'highland', 'reef', 'dune', 'steppe', 'railway', 'rail', 'wall', 'fortification',
  'line', 'harbour', 'harbor', 'strait', 'cape', 'cabo', 'reserve', 'reserva', 'geopark', 'wetland', 'safari',
  'town', 'quarter', 'district', 'village', 'chinatown', 'downtown',
  // stem() takes "es" off a plural, so a word ending in e needs its plural listed.
  'lakes', 'gorges', 'lines', 'reserves', 'villages', 'dunes', 'capes', 'isles', 'isle',
].map(stem));
const BIG_PARK = new Set(['national', 'nacional', 'nazionale', 'naturale', 'natural', 'nature', 'country', 'marine', 'geoforest', 'provincial', 'state', 'regional', 'wildlife'].map(stem));
const PARK_WORD = new Set(['park', 'parque', 'parc', 'parco'].map(stem));
// A building or a business is one address whatever else its name says: "Tin
// Hau Temple, Causeway Bay" is a temple, and with the 30 km ring its 'Bay'
// earned, the Joss House Bay Tin Hau temple 10 km east passed (Codex, 11-13).
const POINT_KIND = new Set([
  'temple', 'church', 'cathedral', 'mosque', 'pagoda', 'shrine', 'monastery', 'palace', 'castle', 'fort', 'fortress',
  'tower', 'bridge', 'mall', 'plaza', 'square', 'market', 'bazaar', 'museum', 'gallery', 'station', 'stadium',
  'arena', 'zoo', 'aquarium', 'library', 'theatre', 'theater', 'hall', 'center', 'centre', 'statue', 'monument',
  'memorial', 'lighthouse', 'viewpoint', 'lookout', 'pier', 'fountain', 'house', 'mansion', 'tomb', 'gate',
  'cafe', 'coffee', 'restaurant', 'bar', 'bistro', 'hotel', 'shop', 'store', 'bakery', 'kitchen', 'grill',
].map(stem));
// What a business calls itself by trade. Not a word of its own name.
const BUSINESS_KIND = new Set([
  'cafe', 'caffe', 'coffee', 'restaurant', 'restaurante', 'ristorante', 'bar', 'bistro', 'hotel', 'hostel', 'shop',
  'store', 'bakery', 'kitchen', 'grill', 'house', 'club', 'lounge', 'pub', 'diner', 'eatery', 'roaster', 'roastery',
].map(stem));
/** The ring a photo of this subject may come from, in km. */
export function samePlaceKm(subject, region = '') {
  const words = nameWords(subject);
  if (!words.length) return SAME_PLACE_KM; // nothing known about the subject
  const reg = new Set(nameWords(region));
  // The town itself as the subject ("Tulum", "El Chaltén").
  if (words.every((w) => reg.has(w))) return SAME_PLACE_KM;
  if (words.some((w) => POINT_KIND.has(w))) return POINT_PLACE_KM;
  if (words.some((w) => AREA_WORDS.has(w))) return SAME_PLACE_KM;
  if (words.some((w) => PARK_WORD.has(w)) && words.some((w) => BIG_PARK.has(w))) return SAME_PLACE_KM;
  return POINT_PLACE_KM;
}
/** The subject's words that are neither its city nor a kind of place. */
export function ownNameWords(subject, region = '') {
  const reg = new Set(nameWords(region));
  // Each word once, and not the trade: "Ngam Cafe" has one word of its own.
  return [...new Set(nameWords(subject).filter((w) => !reg.has(w) && !PLACE_KIND.has(w) && !BUSINESS_KIND.has(w)))];
}

export async function commonsCandidates(query, limit = 10, subject = '', near = null, { region = '' } = {}) {
  // A name with no word of its own once its city and its trade are taken away
  // — "Guangzhou Restaurant", "The Hanoi Cafe" — is held to the phrase like a
  // city-and-kind name: every other restaurant in Guangzhou has both words.
  // "Tenshin Restaurant in Guangzhou", 2 km off, passed the word test and
  // vision for the 广州酒家 guide (2026-11-28).
  const phraseOnly = !!subject && (placeKindOnly(subject, region) || ownNameWords(subject, region).length === 0);
  const hasCoords = !!(near?.lat && near?.lng);
  // A place we cannot locate, whose name is one word once its city is taken
  // away: no file name can prove which "Cherry", "Magnolia" or "The Dome" it
  // shows. Paris's Cherry wore a cherry tree in blossom and Shanghai's The Dome
  // another hotel's Sky Dome Bar (owner photo review 2026-11-13). Two own
  // words, or coordinates, or no Commons photo.
  // A phrase-only name is no exception here: "Hanoi Cafe in Bangkok.jpg" holds
  // the whole phrase, and without coordinates nothing says which Hanoi Cafe it
  // shows (Codex, 11-29). Only a city-and-kind name keeps the route it had.
  if (subject && !hasCoords && !placeKindOnly(subject, region) && ownNameWords(subject, region).length < 2) return [];
  const ringKm = samePlaceKm(subject, region);
  // Ask for far more than we need. The filters below are aggressive on purpose,
  // and a Cloud Gate search that returned 8 rows kept only 1 of them — a
  // carousel needs several. Over-fetching costs one request either way.
  const fetchLimit = Math.min(50, Math.max(limit * 5, 20));
  // With coordinates, restrict the search itself to that spot on earth. This is
  // the only thing that separates Chicago's Cloud Gate from the Cloud Gate
  // Theater in Tamsui, Taiwan: both are genuinely named Cloud Gate, so the file
  // name proves nothing and neither does looking at the picture. A search for
  // the sculpture came back twelve-for-twelve Taiwanese; with nearcoord, zero.
  const geoQuery = near?.lat && near?.lng
    ? `${query} nearcoord:${ringKm}km,${near.lat},${near.lng}`
    : query;
  // A bracketed note in the name may be ours rather than the uploader's:
  // Commons search wants every word, and "Lanzhou Beef Noodles (Halal
  // restaurant)" found nothing while "Lanzhou Beef Noodles (Khan Uul,
  // Ulaanbaatar).jpg" sat 2 m from the place (2026-11-28). But the bracket may
  // also be the branch — "Sakura Coffee (East)" — and dropping it lets the
  // West shop's file through on two words of three (Codex, 11-28). So the
  // bracket-free search runs only when the full one found nothing, and keeps
  // only files whose own coordinates put them beside the place.
  const bare = String(query).replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const bareQuery = bare && bare !== query && near?.lat && near?.lng
    ? `${bare} nearcoord:${ringKm}km,${near.lat},${near.lng}`
    : '';

  const ask = async (search) => {
    const url =
      'https://commons.wikimedia.org/w/api.php?action=query&format=json' +
      '&generator=search&gsrnamespace=6&gsrlimit=' + fetchLimit +
      '&gsrsearch=' + encodeURIComponent(search) +
      // 2400 rather than 1600: these feed a 1080x1350 portrait social card, and
      // a 1600-wide landscape shot is blown up to fill 1350px of height.
      // colimit counts coordinates for the WHOLE answer, not per file: at 1,
      // one file in the fourteen came back geotagged and the other thirteen
      // read as "untagged — pass", so the ring below and every distance test
      // after it judged one file a search (measured 2026-11-28, Sokcho:
      // colimit=1 → 1 of 14 with coordinates, max → 14 of 14).
      '&prop=imageinfo|coordinates&coprop=type&colimit=max' +
      '&iiprop=url|extmetadata|mime|size&iiurlwidth=2400&origin=*';
    try {
      const r = await cfetch(url);
      if (!r.ok) return null;
      return (await r.json().catch(() => null))?.query?.pages ?? null;
    } catch { return null; }
  };

  // Geotagged beside the place: close enough that a misspelt name is the
  // uploader's slip, not another place.
  const besidePlace = (c) => !!(near?.lat && near?.lng && c.lat != null) &&
    haversine(near.lat, near.lng, c.lat, c.lng) <= Math.min(ringKm, TYPO_NEAR_KM);
  const keep = (pages) => Object.values(pages || {})
    .map(pageToCandidate)
    .filter(Boolean)
    // Geotagged somewhere else entirely — a different place with the same name.
    // Untagged files pass: most Commons uploads carry no coordinates, and
    // dropping them would leave nothing to choose from.
    .filter((c) => {
      if (!near?.lat || !near?.lng || c.lat == null) return true;
      return haversine(near.lat, near.lng, c.lat, c.lng) <= ringKm;
    })
    .filter(usableFile)
    .filter((c) => namesSubjectNotVantage(c.title, subject, { everyWord: true, region }) ||
      (besidePlace(c) && namesSubjectNotVantage(c.title, subject, { typo: true, everyWord: true, region })))
    .filter((c) => !phraseOnly || namesPhrase(c.title, subject))
    // Choosing only: the hero audit keeps its own test, so a live hero is not
    // re-judged by this (Codex, 11-29).
    .filter((c) => namesBrand(c.title, subject))
    .sort((a, b) => a.index - b.index);

  // With coordinates, the geo-limited search is the ONLY search. Falling back to
  // the plain one when it comes up empty is exactly how Taiwan's Cloud Gate
  // Theater got into a Chicago carousel — the fallback re-admits every
  // same-name-different-place file the coordinates just excluded. Four of five
  // test places filled all eight slots from the geo search alone; the fifth
  // (Cloud Gate) has no free photos of the sculpture at all, US copyright law
  // being what it is, and a short carousel is the right answer there.
  const found = keep(await ask(geoQuery));
  if (!bareQuery) return found.slice(0, limit);
  // Not only when the full search came back empty: for Lanzhou Beef Noodles it
  // returned the Sukhbaatar branch (hand-rejected), and the file at the door
  // was never asked for. The door rule is what keeps the extra search safe.
  const atTheDoor = (c) => c.lat != null && haversine(near.lat, near.lng, c.lat, c.lng) <= BRACKET_NEAR_KM;
  const have = new Set(found.map((c) => c.url));
  // A file found without the bracket must not name ANOTHER branch: "Sakura
  // Coffee West", 22 m from the East shop, is at the door and still the wrong
  // shop (Codex, 11-29).
  const ours = new Set(branchCues(subject || query));
  const extra = keep(await ask(bareQuery))
    .filter((c) => atTheDoor(c) && !have.has(c.url) && branchCues(c.title).every((w) => ours.has(w)));
  return [...found, ...extra].slice(0, limit);
}
// How close a file found without the bracket must have been taken: at the
// door, closer than any second branch would stand. Lanzhou Beef Noodles' file
// is 2 m off; Codex's East/West branches were 111 m apart.
const BRACKET_NEAR_KM = 0.05;
// Words that say WHICH branch, wing or floor of a place: two shops that share a
// name are told apart by these and by nothing else in their names.
const BRANCH_CUE = /^(?:east|west|north|south|central|centre|center|upper|lower|annex|annexe|wing|branch|terminal|\d+f|b\d+|level|floor)$/;
export const branchCues = (s) => [...new Set((fold(String(s ?? '')).match(/[\p{L}\p{N}]+/gu) || []).filter((w) => BRANCH_CUE.test(w)))];

// The photos FILED under a performer on Commons. Category membership is the
// identity: Haddaway's 50 stage shots are named "Sunshine Live - Die 90er Live
// on Stage - … DV3P5579", with no name in them, so no filename rule could ever
// find them, and a text search for "Khalid" or "Joji" returns a Bangladeshi
// minister and a Japanese dancer while Category:Khalid (singer) holds his 2018
// Seoul show (2026-10-06, owner: a singer's post may carry any photo of them).
// Disambiguated categories first; the bare name is tried last, and Commons
// keeps a bare category empty when the name is shared (Category:Khalid: 0).
const OFFSTAGE = /\b(airport|KLIA|ICN|Incheon International|Gimpo|Narita|Haneda|arrival|departure|departing|arriving)\b/i;
// A title that says the act is performing goes first: Jay Park's 2023 sub-category
// is a spirits-company event ("Won Spirits CEO Jay Park"), his 2012 one a stage.
const ONSTAGE = /\b(perform\w*|concert|stage|live|singing|sings|tour|festival|showcase|music bank|inkigayo|countdown|fancon|fan meeting)\b/i;
const PERFORMER_SUFFIXES = ['singer', 'musician', 'band', 'group', 'rapper', 'South Korean group', 'Japanese group', 'DJ', 'composer'];
// The act's category when its title is not one we can spell (2026-10-26).
// BIGBANG's is "Big Bang (musical group from South Korea)" — a space, and a
// suffix no fixed list held — so 11 BIGBANG guides never reached it: six
// shared one text-search series, two shipped photoless, and Tokyo's carried
// Norway's rock band Bigbang. Search the category namespace, keep the musical
// ones whose name squashes to the act's, and when namesakes remain (South
// Korea, Norway, the UK) take the one whose member sub-categories — G-Dragon,
// Taeyang — the guide itself names. No winner, no category: a namesake's
// photo is worse than none.
const MUSIC_PAREN = /\(([^)]*\b(?:musical group|band|singer|rapper|musician|idol|duo|trio|girl group|boy group)\b[^)]*)\)\s*$/i;
const squash = (s) => fold(String(s)).replace(/[^a-z0-9]/g, '');
// How a guide says where an act is from. A city does not count — BIGBANG's
// London guide says London because the show is there.
const COUNTRY_CUES = {
  'South Korea': /\bk-?pop\b|\bkorean\b|\bsouth korea\b/i,
  Japan: /\bj-?pop\b|\bjapanese\b/i,
  China: /\bc-?pop\b|\bmandopop\b|\bchinese\b/i,
  Taiwan: /\bmandopop\b|\btaiwanese\b/i,
  Norway: /\bnorwegian\b|\bnorway\b/i,
  'United Kingdom': /\bbritish\b|\bunited kingdom\b/i,
  'United States': /\bamerican\b/i,
};
export function pickPerformerCategory(name, candidates, memberHits = new Map()) {
  const cands = [...new Set(candidates.filter((t) => MUSIC_PAREN.test(t)
    && !/\b(?:19|20)\d{2}\b/.test(t)
    && squash(t.replace(/\s*\(.*\)$/, '')) === squash(name)))];
  if (cands.length <= 1) return cands[0] || null;
  const scored = cands.map((c) => [memberHits.get(c) || 0, c]).sort((a, b) => b[0] - a[0]);
  return scored[0][0] > 0 && scored[0][0] > scored[1][0] ? scored[0][1] : null;
}
// Parent categories that say "this is a person or an act".
const PERSON_PARENT = /musical group|music group|boy band|girl group|\bbands\b|singers|rappers|musicians|composers|comedians|actors|actresses|\bbirths\b|living people|entertainers|\bdjs\b|\bidols?\b/i;
const personCache = new Map();
export async function isPersonCategory(cat) {
  if (personCache.has(cat)) return personCache.get(cat);
  const pages = (await commonsJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=categories&cllimit=60&origin=*&titles=' + encodeURIComponent(`Category:${cat}`)))?.query?.pages ?? {};
  const parents = Object.values(pages).flatMap((p) => (p.categories || []).map((c) => c.title));
  const ok = parents.some((t) => PERSON_PARENT.test(t));
  personCache.set(cat, ok);
  return ok;
}

async function searchedPerformerCategory(n, context) {
  const found = (await commonsJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=14&srlimit=15&origin=*&srsearch=' + encodeURIComponent(n)))?.query?.search ?? [];
  const titles = found.map((s) => s.title.replace(/^Category:/, ''));
  const ctx = ` ${allWords(context).join(' ')} `;
  const memberHits = new Map();
  const musical = titles.filter((t) => MUSIC_PAREN.test(t) && squash(t.replace(/\s*\(.*\)$/, '')) === squash(n));
  // A lone namesake is not proof either: if search only surfaced Norway's
  // Bigbang while the guide says "K-pop", it is the wrong band (review 10-27).
  if (musical.length === 1) {
    const from = (musical[0].match(/\bfrom (?:the )?([^)]+)\)/i) || [])[1] || '';
    const own = COUNTRY_CUES[from];
    const other = Object.entries(COUNTRY_CUES).some(([k, re]) => k !== from && re.test(context));
    if (from && other && !(own && own.test(context))) return null;
  }
  if (musical.length > 1) {
    for (const c of musical) {
      const subs = (await commonsJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=categorymembers&cmtype=subcat&cmlimit=50&origin=*&cmtitle=' + encodeURIComponent(`Category:${c}`)))?.query?.categorymembers ?? [];
      let hits = 0;
      for (const m of subs) {
        const base = m.title.replace(/^Category:/, '').replace(/\s*\(.*\)$/, '');
        if (/\b(?:19|20)\d{2}\b/.test(base)) continue;
        const w = allWords(base).filter((x) => x.length > 2);
        if (w.length && w.every((x) => ctx.includes(` ${x} `))) hits++;
      }
      // The country in the category's own name, against what the guide says
      // the act is ("a K-pop group", "the Korean five-piece"). Most guides name
      // a member; Kaohsiung's names none and says only "K-pop" (10-26).
      const from = (c.match(/\bfrom (?:the )?([^)]+)\)/i) || [])[1] || '';
      const cue = COUNTRY_CUES[from] || (from && new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
      if (cue && cue.test(context)) hits += 2;
      memberHits.set(c, hits);
    }
  }
  return pickPerformerCategory(n, titles, memberHits);
}

export async function performerCategoryPhotos(name, { limit = 8, context = '' } = {}) {
  const n = String(name ?? '').trim();
  if (!n) return [];
  // Category titles are case-sensitive past the first letter: an act styled
  // in capitals (BABYMONSTER) is filed as Category:Babymonster.
  const spellings = [...new Set([n, /^[^a-z]+$/.test(n) ? n[0] + n.slice(1).toLowerCase() : n])];
  const fixed = spellings.flatMap((sp) => [...PERFORMER_SUFFIXES.map((s) => `${sp} (${s})`), sp]);
  for (let k = 0; k < fixed.length + 1; k++) {
    let cat = fixed[k];
    if (k === fixed.length) {
      // Every spelled guess came back empty: look the category up instead.
      cat = await searchedPerformerCategory(n, `${n} ${context}`);
      if (!cat) break;
    } else if (!/\(/.test(cat) && !(await isPersonCategory(cat))) {
      // The bare name is somebody's only when Commons files it under people:
      // Category:Plave is a Slovenian village ("PLAVE 04.08.2014 002" even
      // passes a filename check), Category:Twice holds fried tofu (review,
      // 2026-10-27). Babymonster, BTS, Trevor Noah, Gong Yoo all pass.
      continue;
    }
    // The act's own files, then its sub-categories that carry its name (2026-10-09:
    // Category:Jay Park holds two files, a signboard among them, while his stage
    // photos sit in "Jay Park by year" → "Jay Park in 2014" — the London guide
    // was left with ENHYPEN's Jay because the act's real photos were never reached).
    const own = allWords(cat.replace(/\s*\(.*\)$/, ''));
    const named = (t) => own.every((w) => allWords(t).includes(w)) && !/signature|logo|autograph/i.test(t);
    const titles = [`Category:${cat}`];
    for (let i = 0; i < titles.length && titles.length < 12; i++) {
      if (i > 0 && !/\b(?:19|20)\d{2}\b|by year/i.test(titles[i])) continue; // descend only year groupings
      const subs = (await commonsJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=categorymembers&cmtype=subcat&cmlimit=50&origin=*&cmtitle=' + encodeURIComponent(titles[i])))?.query?.categorymembers ?? [];
      for (const m of subs) if (named(m.title) && !titles.includes(m.title)) titles.push(m.title);
    }
    // newest year first among the sub-categories
    const yearOf = (t) => Number((t.match(/\b(?:19|20)\d{2}\b/) || [0])[0]);
    const ordered = [titles[0], ...titles.slice(1).sort((a, b) => yearOf(b) - yearOf(a))];
    const all = [];
    for (const t of ordered) {
      const pages = (await commonsJson(fileQuery(t)))?.query?.pages ?? {};
      all.push(...Object.values(pages).map(pageToCandidate).filter(Boolean).filter(usableFile));
      if (all.length >= 150) break; // every year, so a 2012 stage shot can outrank a 2023 office one
    }
    const found = all.filter((c, i) => all.findIndex((x) => x.url === c.url) === i)
      // Stage shots before airport ones, then biggest first: an act's category is
      // full of arrival photos ("Chiquita at KLIA"), the largest files, and vision
      // passes them as "the performer" — a concert guide should show a stage
      // (BABYMONSTER Taipei and Bangkok, 2026-10-09).
      .sort((a, b) => (OFFSTAGE.test(a.title) - OFFSTAGE.test(b.title)) || (ONSTAGE.test(b.title) - ONSTAGE.test(a.title)) || ((b.w || 0) - (a.w || 0)))
      .map((c) => ({ ...c, via: 'performer-category', category: cat }));
    if (found.length) return found.slice(0, limit);
  }
  return [];
}

// Past editions of an EVENT, from the event's own Commons category (2026-10-08,
// 픽서님: "예전에도 같은 행사가 있었다면 예전 사진을 넣어도 된다"). Lucca Comics &
// Games failed seven nightly patrols: the text search found festival photos
// titled with the guests in them ("… Robert Crumb"), and the filename rule
// refused each as another act. Category:Lucca Comics & Games 2024 is the
// event by membership, the same proof performerCategoryPhotos uses for a
// singer. Year subcategories come first, newest first — a parent category
// can also hold a series' old venues (United States Grand Prix → Watkins
// Glen). A category is accepted only when every word of its title, years
// aside, is in the event's name or region, and one of them is the event's.
const singular = (w) => (w === 'christmas' ? w : w.replace(/(?<=\w{3})s$/, ''));
const fileQuery = (title) => 'https://commons.wikimedia.org/w/api.php?action=query&format=json' +
  '&generator=categorymembers&gcmtype=file&gcmlimit=50&gcmtitle=' + encodeURIComponent(title) +
  '&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=2400&origin=*';
async function commonsJson(url) {
  try { const r = await cfetch(url); return r.ok ? await r.json().catch(() => null) : null; } catch { return null; }
}
// Event-type words name a KIND of event, not one: a category made only of them
// ("Music festivals") is every festival. Codex 10-09, reproduced: that title,
// "UK Grand Prix" for the US one (the two-letter word was dropped), and
// "Marathons in Bangkok" for the Bangkok Marathon all fitted.
const EVENT_KIND = new Set(['music', 'festival', 'fest', 'marathon', 'maratona', 'half', 'race', 'run', 'grand', 'prix',
  'concert', 'tour', 'world', 'international', 'internazionale', 'game', 'cup', 'championship', 'fair', 'show', 'live',
  'open', 'master', 'super', 'night', 'event', 'parade', 'carnival', 'expo', 'fan', 'meeting', 'art', 'film', 'day', 'week', 'light',
  // 2026-12-31: Category:Exhibitions put a Yerevan sculpture show on a Malaga guide, Category:Christmas a street in Portugal on Auckland's.
  'exhibition', 'christmas']);
const EDITION_QUALIFIER = new Set(['indoor', 'outdoor', 'women', 'womens', 'junior', 'youth', 'half', 'kids', 'para', 'paralympic', 'senior']);
const CAT_GLUE = new Set(['the', 'of', 'in', 'and', 'at', 'de', 'di', 'la', 'le', 'del', 'du', 'des', 'el']);
export function eventCategoryFits(title, name, region = '') {
  const strip = (s) => String(s).replace(/\b(?:19|20)\d{2}\b/g, ' ').replace(/&/g, ' and ');
  // Every word, short ones too — "UK" and "US" are the whole difference.
  const raw = allWords(strip(title)).filter((w) => !CAT_GLUE.has(w));
  const words = raw.map(singular);
  const own = new Set(allWords(strip(name)).map(singular));
  const place = new Set(allWords(region).map(singular));
  if (!words.length || !words.every((w) => own.has(w) || place.has(w))) return false;
  // A qualifier in the event's name that the category lacks makes it a sibling
  // event: "ISTAF 2019" (the stadium meet) fitted ISTAF Indoor, and its photo
  // went into the indoor guide (2026-10-17). Same for a half marathon, a
  // women's or junior edition.
  if ([...own].some((w) => EDITION_QUALIFIER.has(w) && !words.includes(w))) return false;
  // One word that is this event's own name (Lucca "comics", "United States", "Deepavali").
  const distinctive = words.some((w) => own.has(w) && !place.has(w) && !EVENT_KIND.has(w));
  if (distinctive) return true;
  // Otherwise only the city can name it (Dubai Sevens, Maratona di Palermo) — and not
  // with a plural kind word, which makes it a collection: "Marathons in Bangkok".
  if (raw.some((w, i) => w !== words[i] && EVENT_KIND.has(words[i]))) return false;
  // ...and the city alone is the city: "Category:Hong Kong" fitted the Hong Kong
  // Sixes and handed a harbour skyline to a cricket guide (2026-10-17), and
  // "Bangkok" fitted the Bangkok Marathon. The kind word must be there too.
  if (words.every((w) => place.has(w))) return false;
  return words.some((w) => place.has(w) && own.has(w));
}
/**
 * Does the file spell out this event's own name with ONE word inside it changed?
 * Category:Four Continents Championships holds the figure skaters and the speed
 * skaters. On 2026-12-23 it gave the figure skating guide "ISU Four Continents
 * SPEED Skating Championships 2022": the category fitted, and vision saw a skater.
 * The changed word stands between words that agree, so another sponsor in front is
 * still the same event. A touring act is itself on every tour ("Babymetal US Tour").
 * Against the 1,684 event heroes of that day it refuses one, rightly: an adults'
 * chess final on the World Cadet championship.
 */
export function namesSiblingEvent(file, name) {
  if (/\b(tour|concert|live|fan ?meeting|showcase)\b/i.test(name)) return false;
  const clean = (s) => allWords(s).filter((w) => !CAT_GLUE.has(w) && !/^\d+(st|nd|rd|th)?$/.test(w)).map(singular);
  const own = clean(name);
  const words = clean(file);
  for (let i = 0; own.length > 2 && i + own.length <= words.length; i++) {
    const off = own.flatMap((w, k) => (w === words[i + k] ? [] : [k]));
    if (off.length === 1 && off[0] > 0 && off[0] < own.length - 1) return true;
  }
  return false;
}
// A category can carry the name of a WORK, and then it holds every staging there
// ever was: Category:Oliver! put a 1963 rehearsal in the Netherlands on the Cairo
// production, "Faust (opera)" a night at Orange on Istanbul's. Those records name no
// country, so nothing contradicts; from such a category a photo has to say it was
// taken here. Of the live covers of 2026-12-31 this touches three, all three wrong.
const STAGED_WORK = /\b(?:musical|opera|operetta|ballet|play|theat(?:re|er)|on ice|exhibition)\b/i;
export async function eventCategoryPhotos(name, { region = '', country = '', limit = 8 } = {}) {
  const n = String(name ?? '').trim();
  if (!n) return [];
  // Imported here: commons-identity reads this file's helpers, so a top-level import would be a circle.
  const { fromAnotherEvent, judgeIdentity, loadWorld } = await import('./commons-identity.mjs');
  const world = country ? await loadWorld() : null;
  const staged = STAGED_WORK.test(n);
  const elsewhere = (p) => {
    if (!world) return false;
    const em = p.imageinfo?.[0]?.extmetadata ?? {};
    const record = { description: em.ImageDescription?.value, categories: String(em.Categories?.value ?? '').split('|') };
    return staged ? judgeIdentity(record, { country, region }, world).verdict !== 'supports' : fromAnotherEvent(record, { country, region }, world);
  };
  const bare = n.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\b7s\b/gi, 'Sevens').replace(/\s+/g, ' ').trim();
  const exact = [...new Set([n, bare, n.replace(/\band\b/gi, '&'), bare.replace(/\band\b/gi, '&'), bare.replace(/^(?:F1|Formula 1|Formula One)\s+/i, '')])];
  // Commons names an event its own way ("Dubai Sevens", "Deepavali in
  // Singapore"), so search too: the bare name, and its first word with the city.
  const queries = [...new Set([bare, region ? `${bare.split(' ')[0]} ${region}` : ''].filter(Boolean))];
  const found = [];
  for (const q of queries) {
    const search = await commonsJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=14&srlimit=6&origin=*&srsearch=' + encodeURIComponent(q));
    found.push(...(search?.query?.search ?? []).map((s) => s.title.replace(/^Category:/, '')));
  }
  const cats = [...new Set([...exact, ...found])].filter((c) => eventCategoryFits(c, n, region));
  for (const cat of cats) {
    const subs = await commonsJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=categorymembers&cmtype=subcat&cmlimit=200&origin=*&cmtitle=' + encodeURIComponent(`Category:${cat}`));
    const years = (subs?.query?.categorymembers ?? []).map((m) => m.title)
      .filter((t) => /\b(?:19|20)\d{2}\b/.test(t) && eventCategoryFits(t.replace(/^Category:/, ''), n, region))
      .sort((a, b) => Number(b.match(/\b(?:19|20)\d{2}\b/)[0]) - Number(a.match(/\b(?:19|20)\d{2}\b/)[0]))
      .slice(0, 3);
    const out = [];
    for (const t of [...years, `Category:${cat}`]) {
      const pages = (await commonsJson(fileQuery(t)))?.query?.pages ?? {};
      out.push(...Object.values(pages).filter((p) => !elsewhere(p)).map(pageToCandidate).filter(Boolean).filter(usableFile)
        .filter((c) => !namesSiblingEvent(c.title, n))
        .sort((a, b) => (b.w || 0) - (a.w || 0))
        .map((c) => ({ ...c, via: 'event-category', category: t.replace(/^Category:/, '') })));
      if (out.length >= limit) break;
    }
    // One file per series: the biggest files of Lucca 2025 were three frames
    // of the same guest portrait ("… LCG25 - 1226 01/02/03"), and vision
    // refused all three — the crowd and stand shots were never offered.
    const stem = (t) => String(t).replace(/[\s_\-–()]*\d[\d\s_\-–()]*$/, '').trim().toLowerCase();
    const uniq = out.filter((c, i) => out.findIndex((x) => x.url === c.url || stem(x.title) === stem(c.title)) === i);
    if (uniq.length) return uniq.slice(0, limit);
  }
  return [];
}

/** One named Commons file as a hero candidate ("File:" optional), or null. */
export async function commonsFileCandidate(title) {
  const t = /^File:/i.test(title) ? title : `File:${title}`;
  const u = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=2400&origin=*&titles=' + encodeURIComponent(t);
  const pages = (await commonsJson(u))?.query?.pages ?? {};
  const p = Object.values(pages)[0];
  return p && !p.missing ? pageToCandidate(p) : null;
}

// One Commons API page → a hero candidate, or null when it is not a photo.
function pageToCandidate(p) {
  const ii = p.imageinfo?.[0];
  if (!ii || !/image\/(jpe?g|png)/i.test(ii.mime || '')) return null;
  const em = ii.extmetadata || {};
  const license = stripHtml(em.LicenseShortName?.value) || '';
  const artist = shortArtist(stripHtml(em.Artist?.value)) || 'Wikimedia Commons contributor';
  const assessment = stripHtml(em.Assessments?.value).toLowerCase();
  const title = (p.title || '').replace(/^File:/, '').replace(/\.(jpe?g|png)$/i, '');
  return {
    title,
    index: p.index ?? 999,
    url: cleanCommonsUrl(ii.thumburl || ii.url),
    // The SERVED size: MediaWiki answers a request for a 2400px thumb of a
    // 500px original with the original, yet reports thumbwidth=2400. Trusting
    // that passed a 500px dog through a 1024px floor every night (2026-10-05).
    w: servedDim(ii.thumbwidth, ii.width),
    h: servedDim(ii.thumbheight, ii.height),
    featured: /featured|quality|valued/.test(assessment),
    credit: `Photo: ${artist} / Wikimedia Commons (${license || 'CC'})`,
    license: 'wikimedia',
    source:
      ii.descriptionurl ||
      `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title || '')}`,
    licenseShort: license,
    lat: p.coordinates?.[0]?.lat ?? null,
    lng: p.coordinates?.[0]?.lon ?? null,
  };
}

// Free licence, a real photo subject, and wide enough for the banner. Shared by
// the text search and the performer category so the two cannot drift apart.
function usableFile(c) {
  // keep only clearly-free licenses (drops "all rights reserved" edge cases)
  if (!/cc|public domain|pdm|cc0|fal/i.test(c.licenseShort)) return false;
  // A photo can be genuinely OF the subject and still be unusable. Commons has
  // deep archives, so searching a landmark surfaces its construction site, its
  // closure notice, its floor plan and its plaque alongside the landmark — and
  // a vision check passes all of them, because they ARE about it. A Cloud Gate
  // carousel went out with a crane lifting the unfinished frame and a blurred
  // "temporarily closed" sign.
  if (UNUSABLE_SUBJECT.test(c.title)) return false;
  // Below 1200px is upscaling into a 1080-wide social card; the closure-notice
  // slide shipped visibly soft.
  return (c.w || 0) >= 1200;
}

/**
 * Best accurate match for `query`.
 * @param mustInclude tokens (lower-case) that MUST appear in the file title —
 *        an anti-mismatch guard (e.g. the venue's key word or the region), so a
 *        "Gwangjang Market" query can't return a "Dongdaemun" photo.
 * @param used optional Set of already-used URLs to skip (de-duplication).
 */
// Drab / non-scenic subjects a travel hero should never be. Commons often has
// an accurately-named-but-ugly photo (e.g. "Haeundae Police Station"); relying
// on title match alone once put a police station on the Haeundae beach post.
// geograph.org.uk is exclusively BRITISH/IRISH photography — the site covers
// neither country, so ANY geograph file is by definition the wrong place
// (Art Picture House UK on an Abu Dhabi cafe, Blickling Park on a Bali village,
// Hitchin on Provence — all geograph).
const BORING =
  /geograph|police|\bstation\b|fire station|parking|office|government|city hall|district office|hospital|clinic|\bsign\b|signage|\bmap\b|diagram|schematic|construction|scaffold|toilet|restroom|manhole|number plate|license plate|logo|\bflag\b|coat of arms|panorama of reed|\bash\b|volcanic ash|eruption|erupting|\bflood(ing|ed|s)?\b|protest|\briot\b|demonstration|funeral|\bdisaster\b|shipwreck|\bwreck\b|\bcrash\b|wildfire|\bdebris\b|rubble|demolition|aftermath|heron|egret|\bbird\b|\bduck\b|pigeon|sparrow|wildlife|butterfly|insect|squirrel|\bcat\b|\bdog\b|self.?portrait|\bbabylon\b|\bincense\b|\b1[0-8]\d\d\b|\b19[0-4]\d\b|\bwar\b|warfare|\bmilitary\b|\bsoldier|\barmy\b|\bnavy\b|weapon|\bbattle\b|\bcombat\b|troops|\btank\b|artillery|refugee|prisoner|execution|massacre|genocide|\bbomb|air ?raid|casualt|\bmemorial\b|cemetery|\bgrave\b|tomb of/i;
// NOTE: cave/waterfall/grotto/ruins/ancient/pyramid were REMOVED from BORING —
// they're legit scenic ATTRACTIONS (Manjanggul Cave, Cheonjiyeon Waterfall,
// Seokguram Grotto/UNESCO). Event homonyms (Babylon→ancient, Rock en Seine→rock)
// are now blocked by crossCheck/GEO_STOP/keyToken + the vintage-year guard, not
// by banning these travel subjects.

// The LEAD image of a place's Wikipedia article — the photo Wikipedia editors
// chose as the single most representative view of that place (user directive
// 2026-07-26: heroes must be iconic AND factual, e.g. "Amalfi Coast" should be
// the classic coastal vista, not an accurately-named-but-obscure watchtower).
// Identity is stronger than filename matching: the image is attached to the
// article FOR the place. Only free Commons files pass (non-free en-wiki logos
// resolve as missing on Commons and are dropped). Returns a commonsBest-shaped
// candidate or null; callers fall back to commonsBest search.
export async function wikipediaLeadImage(name, { used, minWidth = 1200, near = null, region = '' } = {}) {
  if (!name) return null;
  // '|' is MediaWiki's MULTI-TITLE separator: "Earth House | Restaurant |
  // Wine Bar" queried the generic 'Restaurant' and 'Wine bar' articles and a
  // Bangkok post shipped a Washington D.C. hotel restaurant as its hero
  // (found live 2026-08-10, reproduced byte-for-byte). The any-token redirect
  // check passed because 'restaurant' IS a query token, and generic articles
  // carry no coordinates so the geo guard silently skipped. A pipe never
  // belongs in a single venue lookup — refuse and let commonsBest handle it.
  if (String(name).includes('|')) return null;
  const wikiUrl =
    'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1' +
    '&titles=' + encodeURIComponent(name) +
    '&prop=pageimages|pageprops|coordinates&piprop=name&ppprop=disambiguation';
  let page;
  try {
    const res = await cfetch(wikiUrl);
    if (!res.ok) return null;
    page = Object.values((await res.json())?.query?.pages || {})[0];
  } catch {
    return null;
  }
  if (!page || page.missing !== undefined || !page.pageimage) return null;
  if (page.pageprops?.disambiguation !== undefined) return null;
  // Redirect sanity: the resolved article must still be about OUR place — its
  // title must share a token with the query (guards "Foo Cafe" → unrelated page).
  const qtok = new Set(tokens(name));
  if (!tokens(page.title || '').some((t) => qtok.has(t))) return null;
  // "PS.Cafe Marina Bay Sands" is not the Marina Bay Sands article.
  if (!namesBrand(page.title || '', name)) return null;
  // "Ulaanbaatar Park" redirecting to Ulaanbaatar, or to some other park: a
  // city-and-kind name only counts when the article carries that exact name.
  if (placeKindOnly(name, region) && !namesPhrase(page.title || '', name)) return null;
  if (BORING.test(page.pageimage)) return null;
  // Same archival guard as commonsBest — underscores defeat BORING's \b
  // anchors ('Comiket_Special_1978.jpg' passed), and a lead image can be a
  // century-old engraving as easily as a search hit can.
  if (/(18|19)\d{2}/.test(String(page.pageimage).replace(/[_-]+/g, ' '))) return null;
  // The article is about a place somewhere else entirely — or about no place
  // at all. An article with no coordinates used to skip this test, and such
  // an article is a company, a chain, a plant or a language: "Magnolia" (a
  // restaurant in Tskaltubo) took the flower from the botany article, "Bartola"
  // a theatre organ from the Bartola Musical Instrument Company, "Black Sheep
  // Coffee" in Belfast the chain's Bishopsgate shop, "TOPTEN" in Gangneung a
  // branch in Ilsan (all live until the owner photo review of 2026-11-13).
  // A place has coordinates; where ours are unknown too, nothing here can tie
  // the article to our place, so it is not used.
  const co = page.coordinates?.[0];
  if (!co || !near?.lat || !near?.lng) return null;
  // The ring follows the kind of place: "WA Shipwrecks Museum" in Fremantle
  // redirects to its parent, the Western Australian Museum, 15 km off in Perth.
  if (haversine(near.lat, near.lng, co.lat, co.lon) > samePlaceKm(name, region)) return null;
  // The same two file-name tests every other candidate goes through: a lead
  // image can be the landmark's construction site, or the view FROM it.
  const leadName = String(page.pageimage).replace(/\.(jpe?g|png)$/i, '').replace(/_/g, ' ');
  if (heroTitleProblem(leadName, name) === 'vantage' || heroTitleProblem(leadName, name) === 'unusable') return null;

  const fileUrl =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*' +
    '&titles=' + encodeURIComponent('File:' + page.pageimage) +
    '&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=1600';
  let fp;
  try {
    const res = await cfetch(fileUrl);
    if (!res.ok) return null;
    fp = Object.values((await res.json())?.query?.pages || {})[0];
  } catch {
    return null;
  }
  const ii = fp?.imageinfo?.[0];
  if (!ii || !/image\/(jpe?g|png)/i.test(ii.mime || '')) return null;
  const em = ii.extmetadata || {};
  const license = stripHtml(em.LicenseShortName?.value) || '';
  // KOGL Type 1 = Korea Open Government License, attribution-only (free for
  // commercial use; Commons hosts it) — common on Korean-heritage lead images.
  if (!/cc|public domain|pdm|cc0|fal|kogl type 1/i.test(license)) return null;
  const w = servedDim(ii.thumbwidth, ii.width); // see commonsBest: never wider than the original
  const h = servedDim(ii.thumbheight, ii.height);
  if (w && w < minWidth) return null;
  if (!bannerShaped(w, h)) return null; // heroes need a landscape banner, not a portrait or a strip
  const url = cleanCommonsUrl(ii.thumburl || ii.url);
  if (!url || isUsedImage(used, url)) return null;
  const artist = shortArtist(stripHtml(em.Artist?.value)) || 'Wikimedia Commons contributor';
  return {
    title: page.pageimage.replace(/\.(jpe?g|png)$/i, ''),
    url,
    credit: `Photo: ${artist} / Wikimedia Commons (${license || 'CC'})`,
    license: 'wikimedia',
    source:
      ii.descriptionurl ||
      `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(page.pageimage)}`,
    licenseShort: license,
  };
}

// minWidth 1200: Google Discover only serves large image cards from photos at
// least 1200px wide, and the hero doubles as og:image — a narrower pick costs
// the page Discover distribution. Events share the same 1200 floor since
// 2026-08-28 — the old 600 override is what fed the attach-then-strip churn.
// Commons file names glue a name together where our title spaces it out
// ("LeeHi 2019" for our "Lee Hi") and space it out where our title glues it.
// So the anchor guard compares with every space, underscore and hyphen removed
// from both sides — without that, an artist whose romanisation is spaced
// differently had 5+ CC concert photos on Commons and the event stayed
// photoless (2026-08-09).
//
// The trap in that comparison is what the removal lets a name straddle. As a
// plain substring test over the flattened title, the anchor "u-know" flattens
// to "uknow" and "Do yo|u know?" flattens to "doyouknow" — which contains it.
// The U-KNOW post's candidate search came back with sixteen consecutive scanned
// pages of an old book ("Do you know? - DPLA - …"), burned the whole refusal
// budget on them, and was then correctly judged a dead search and abandoned
// (2026-08-30). Vision cannot tell acts apart, so a file like that has to be
// stopped by the search, not by the gate behind it.
//
// So the match must respect where words begin. It may sit entirely INSIDE one
// word — Commons is full of glued file names, and "FranceNormandieLeMont-
// SaintMichelAbbaye" is how the Mont-Saint-Michel hero is spelled — or it may
// span several words as long as it STARTS where a word starts ("Hazrat imam"
// is the only spelling that satisfies the anchor "hazrati", and that too is a
// live hero). The one thing it may no longer do is begin in the middle of one
// word and run into the next. Measured over all 854 live Wikimedia heroes:
// none of them loses its match.
const respace = (s) => String(s).toLowerCase().replace(/[\s_-]+/g, '');

export function containsRespaced(text, needle) {
  const need = respace(needle);
  if (!need) return false;
  const words = String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  // Inside a single word.
  if (words.some((w) => w.includes(need))) return true;
  // Or across whole words, starting where one begins.
  for (let i = 0; i < words.length; i++) {
    let run = '';
    for (let j = i; j < words.length; j++) {
      run += words[j];
      if (run.startsWith(need)) return true;
      if (run.length >= need.length) break;
    }
  }
  return false;
}

export async function commonsBest(query, opts = {}) {
  return (await commonsRanked(query, opts))[0] ?? null;
}

// Widest photo a hero banner can wear. The banner shows 16:9 (4:3 on phones),
// so a 9:1 skyline strip is cut to its middle fifth and blown up, blurry
// (owner review 2026-11-13: Barcelona, Paris, London, Mexico City, Denpasar
// strips, a 1281×105 F1 start line, four Wikivoyage 7:1 banners). The bar
// sits above the 3.1–3.2 performer and stadium shots already on the site.
export const BANNER_MAX_ASPECT = 3.3;

/** Can a w×h photo be a hero banner? Unknown size passes (judged later). */
export function bannerShaped(w, h, { allowPortrait = false } = {}) {
  if (!w || !h) return true;
  if (w > h * BANNER_MAX_ASPECT) return false;
  return allowPortrait ? h <= w * 1.8 : w >= h * 0.95;
}

/**
 * Every candidate commonsBest would accept, best first. A caller with its own
 * later test (a vision check, a rejection record) walks down this list; asking
 * commonsBest again returns the same first file every time, and the event city
 * tier stood empty on that for Dubai, London and Hong Kong (2026-11-12).
 */
export async function commonsRanked(query, { mustInclude = [], used, allowPortrait = false, minWidth = 1200, crossCheck = null, minCross = 0, subject = '', near = null, event = false, region = '' } = {}) {
  // subject/near were added to commonsCandidates for the Instagram carousel and,
  // for a while, ONLY the carousel passed them — so the vantage test and the
  // geo limit did nothing at all on the path that picks the hero image every
  // article is published with. An empty subject makes namesSubjectNotVantage
  // return true for everything, so the filter was not merely weaker, it was off.
  const cands = await commonsCandidates(query, 14, subject, near, { region });
  if (!cands.length) return [];
  const qtok = tokens(query);
  const must = mustInclude.map((s) => fold(s)).filter(Boolean);
  // crossCheck: require the image title to share ≥minCross tokens with these words
  // (usually the full event name). Guards an anchor-only search — "david" alone
  // must match ≥2 event-name tokens, so a "Michelangelo David" statue is rejected
  // but "Magomed Ankalaev at UFC Fight Night" (ankalaev+ufc+fight+night) passes.
  const cross = crossCheck && minCross > 0 ? new Set(crossCheck.map((t) => fold(t))) : null;

  // A file whose own coordinates put it beside the place: where it was taken is
  // proof of what it shows, and search rank is not (see the sort below). Its
  // misspelt name word still counts towards the cross-check — the same
  // allowance commonsCandidates made to let it in.
  // Only the city's word is forgiven a letter (see namesSubjectNotVantage).
  const cityTok = new Set(tokens(region));
  const beside = (c) => (near?.lat && near?.lng && c.lat != null &&
    haversine(near.lat, near.lng, c.lat, c.lng) <= TYPO_NEAR_KM ? 1 : 0);
  const eligible = cands
    .map((c, i) => {
      const ttok = new Set(tokens(c.title));
      const overlap = qtok.filter((t) => ttok.has(t)).length;
      const inCross = (t) => cross.has(t) || (beside(c) === 1 && [...cross].some((x) => cityTok.has(x) && typoTwin(t, x)));
      const crossN = cross ? [...ttok].filter(inCross).length : Infinity;
      // A title token that is neither in the event name NOR a pure number is a
      // FOREIGN proper noun ("Michelangelo", "Hedgehog") = mismatch. Zero foreign
      // tokens means the title is just the act + a date ("Itzy 241023") → accept
      // even at crossN=1, so ITZY/BIGBANG-style real photos aren't false-rejected.
      const foreignN = cross ? [...ttok].filter((t) => !inCross(t) && !/^\d+$/.test(t)).length : 0;
      const titleLc = fold(c.title);
      // Space-insensitive on BOTH sides: a K-pop act stored as "LeeHi" must
      // match Commons files named "Lee Hi …" (and vice versa). Without this
      // the anchor guard rejected every real photo of an artist whose romanized
      // name is spaced differently than our title (found 2026-08-09 — Lee Hi
      // had 5+ CC concert photos on Commons and the event stayed photoless).
      const passesMust = must.length === 0 ||
        must.some((m) => titleLc.includes(m) || containsRespaced(titleLc, m) ||
          // The anchor misspelt, by a file taken beside the place ("Sockcho").
          (beside(c) === 1 && cityTok.has(m) && [...ttok].some((t) => typoTwin(t, m))));
      // Scenery heroes want a wide banner. For events, the RIGHT image is the
      // performer/athlete — usually a PORTRAIT — so allowPortrait relaxes the
      // aspect gate (still rejecting extreme 1:>1.8 slivers) and lets a real
      // portrait through instead of a wrong-topic city fallback. Width is NOT
      // relaxed: the caller's 1200 floor applies (600 caused the 08-28 churn).
      // Skyline strips are refused at the other end (bannerShaped).
      const landscape = bannerShaped(c.w, c.h, { allowPortrait });
      const bigEnough = !c.w || c.w >= minWidth;
      // A 19xx/18xx year in the FILE TITLE marks an archival photo. The event
      // path picked "Comiket_Special_1978.jpg" — genuinely Comiket, correctly
      // identity-matched, half a century stale — as a 2026 event hero
      // (2026-08-09; the region-cover backfill hit the same class twice the
      // same day). Historical photos are wrong for venue tiles too.
      // Events get the stricter 15-year rule on top: "Fale_F1_Monza_2004",
      // "Tomatina_2006", a 1986 Misano paddock — genuinely the event,
      // decades stale for a 2026 guide (owner, 2026-08-15). Venue tiles keep
      // the 18xx/19xx rule alone; a castle photographed in 2004 is fine.
      const archival = /(18|19)\d{2}/.test(c.title) || (event && !!archiveYearProblem(c.title));
      const scenic = !BORING.test(c.title);
      return { c, overlap, rank: i, ok: passesMust && overlap >= 1 && landscape && bigEnough && scenic && !archival && (!cross || crossN >= minCross || foreignN === 0) };
    })
    .filter((s) => s.ok)
    // By photo, not by string: a file another post wears at a different width
    // or host is taken (2026-09-03, two tour cities in one portrait).
    .filter((s) => !isUsedImage(used, s.c.url));

  // Prefer Commons-assessed great photos; otherwise keep Commons' own relevance
  // order (which ranks the iconic shot first), NOT raw title-token overlap.
  // A file beside the place goes ahead of both. "Lighthouse in Sokcho" — the
  // breakwater lights 1.2 km off, inside the 3 km ring and named exactly
  // right — out-ranked "Sockcho Lighthouse 1", taken 11 m from the hilltop
  // lighthouse, and vision passed the breakwater (2026-11-28).
  eligible.sort((a, b) => (beside(b.c) - beside(a.c)) || (b.c.featured - a.c.featured) || (a.rank - b.rank));
  return eligible.map((s) => s.c);
}
