// Are two event guides about the SAME event? One rule for the discovery run
// (before anything is written) and for validate-content (after) — the two had
// drifted into separate copies, and a test file kept a third.
//
// 2026-10-05: four same-event pairs were live, two with a date a week off:
//   "EDC Korea (Electric Daisy Carnival)" / "Electric Daisy Carnival (EDC) Korea 2026"
//       — anchor words 'edc' vs 'electric'
//   "Charlie Puth Seoul 2026" Oct 11 / "Charlie Puth Concert" Oct 17-18
//       — same anchor, but outside the 3-day window
//   "5SOS: Everyone's A Star!" Manila / "5 Seconds of Summer: …" Pasay
//       — same arena, region spelled as the district
//   "Pertamina Grand Prix of Indonesia" Mandalika / "MotoGP Indonesia" Lombok
//       — same circuit, region spelled as the island
// A shared name word alone is NOT enough — widening to that found 12 false
// pairs in the 278 live events — so it must come with the same city or the
// same venue.
import { keyToken, tokens as nameTokens, ANCHOR_STOP } from './commons.mjs';
import { eventSchemaName } from '../../src/lib/eventName.mjs';
import { canonicalRegion } from '../../src/lib/region-alias.mjs';

export const TWIN_WINDOW_DAYS = 10;

// Event-type words that name no particular event: an anchor made of one of
// these alone cannot prove two guides are one event without the place.
export const GENERIC_ANCHORS = new Set(['marathon', 'halfmarathon', 'half', 'ultra', 'ultramarathon', 'trail', 'triathlon',
  'ironman', 'run', 'race', 'expo', 'fair', 'carnival', 'parade', 'fireworks', 'countdown']);

// Words every venue name shares; what is left names the place.
const VENUE_GENERIC = new Set(['the', 'of', 'and', 'at', 'international', 'national', 'street', 'circuit', 'arena', 'stadium',
  'resort', 'entertainment', 'hall', 'center', 'centre', 'park', 'convention', 'exhibition', 'theatre', 'theater', 'dome',
  'ground', 'grounds', 'complex', 'venue', 'city', 'club', 'square', 'plaza', 'auditorium', 'indoor', 'outdoor']);
const venueTokens = (v) => new Set(String(v ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !VENUE_GENERIC.has(t)));

const isoDay = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d ?? '').slice(0, 10));

/** The comparable shape of one event (an existing post or a discovery candidate). */
export function eventKey({ title, country, region, start, end, venue }) {
  const schemaName = eventSchemaName(String(title ?? ''));
  const s = isoDay(start);
  const geo = new Set(nameTokens(`${region ?? ''} ${country ?? ''}`));
  const v = venueTokens(venue);
  return {
    country: String(country ?? ''),
    // Lowercased AFTER the alias: canonicalRegion answers "Frankfurt", the plain
    // path "frankfurt", and the two never matched (Codex, 10-05).
    region: (canonicalRegion(String(region ?? '')) || String(region ?? '')).toLowerCase(),
    anchor: keyToken(schemaName, `${region} ${country}`) || '',
    // The city, country and venue are not part of an event's NAME: "Istanbul
    // Marathon" and "WTT Contender Istanbul" share only the city, "PLK Stade
    // de France" and "Jay-Z Stade de France" only the stadium.
    words: new Set(schemaName.toLowerCase().match(/[a-z]+/g) ?? []),
    toks: new Set(nameTokens(schemaName).filter((t) => !ANCHOR_STOP.has(t) && !/^(19|20)\d{2}$/.test(t)
      && !geo.has(t) && !v.has(t))),
    start: s,
    end: isoDay(end) || s,
    venue: v,
  };
}

const sameVenue = (a, b) => {
  if (!a.size || !b.size) return false;
  const shared = [...a].filter((t) => b.has(t)).length;
  return shared >= 2 || (shared === 1 && (a.size === 1 || b.size === 1));
};

// "Skriptonit" / "Skryptonite", "BABYMONSTA" / "BABYMONSTER": one act, two spellings.
const oneSpellingOff = (x, y) => {
  if (Math.min(x.length, y.length) < 7 || x.slice(0, 3) !== y.slice(0, 3)) return false;
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    row = next;
  }
  return row[y.length] <= 2;
};
const CONTEST = ['open', 'masters', 'cup', 'championship', 'championships', 'smash', 'slam', 'classic'];

/**
 * Two guides with the same city and the same first AND last day (2026-12-22:
 * four pairs were live). The same dates alone prove little, so also: the same
 * venue and one act spelled two ways; the same venue for two weeks or more (a
 * Christmas market under its German and its English name); or a contest of four
 * days or more under one contest word ("Petronas Malaysia Open" / "Malaysia
 * Open (BWF Super 1000)", whose arena changed its name).
 */
function sameDatesTwin(a, b) {
  if (!a.region || a.region !== b.region || !a.start || a.start !== b.start || a.end !== b.end) return false;
  const span = (new Date(a.end) - new Date(a.start)) / 864e5;
  if (sameVenue(a.venue, b.venue)) {
    if (span >= 14) return true;
    if ([...a.toks].some((x) => [...b.toks].some((y) => oneSpellingOff(x, y)))) return true;
  }
  return span >= 4 && CONTEST.some((w) => a.words?.has(w) && b.words?.has(w));
}

/** True when a and b (eventKey shapes) are the same event. */
export function isEventTwin(a, b) {
  if (a.country !== b.country) return false;
  if (sameDatesTwin(a, b)) return true;
  const dated = a.start && b.start;
  const days = dated ? Math.abs(new Date(a.start) - new Date(b.start)) / 864e5 : 0;
  const overlap = dated && a.start <= (b.end || b.start) && b.start <= (a.end || a.start);
  const close = !dated || overlap || days <= 3;          // the old window
  const within = !dated || overlap || days <= TWIN_WINDOW_DAYS;
  if (!within) return false;
  // One race filed under its township and again under its county: "Tianzhong
  // Marathon" in Changhua, "Rice Heaven Tianzhong Marathon" in Tianzhong (11-08),
  // a day apart in date. The name of one is the place of the other. On its own
  // this proves nothing: a shared name word still has to agree below, which is
  // what keeps a Chiba event and a Tokyo one apart.
  const namedPlace = (a.anchor && a.anchor === b.region) || (b.anchor && b.anchor === a.region);
  const place = (a.region && a.region === b.region) || sameVenue(a.venue, b.venue) || namedPlace;
  // A city race's name is its city plus a generic word; with the city taken
  // out as geography, "Kunming Marathon" and "Shanghai Marathon" both anchor
  // on "marathon" and, on the same Sunday, read as one event. China runs
  // several city marathons a weekend: "Shenzhen Marathon — already covered
  // (marathon)" was skipped by discovery on 11-25 for exactly this (12-01).
  // A generic anchor still counts below, where the place has to agree.
  const anchor = a.anchor && a.anchor === b.anchor && !GENERIC_ANCHORS.has(a.anchor);
  // The anchor alone still needs the old 3-day window: "Palermo Marathon" and
  // "Ravenna Marathon" share it a week apart. Further apart, or with only a
  // shared name word, the same city or venue has to agree too.
  if (anchor && close) return true;
  const shared = [...a.toks].some((t) => b.toks.has(t));
  if ((anchor || shared) && place) return true;
  // generic titles (no distinctive words at all): same city and the same
  // first day — "2026 Vietnam National Games" and "Miss Charm 2026" overlap
  // in Ho Chi Minh City and are not one event.
  return (!a.toks.size || !b.toks.size) && !!a.region && a.region === b.region && (!dated || a.start === b.start);
}
