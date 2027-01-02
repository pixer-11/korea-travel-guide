// Itinerary solver — PURE functions only. No AI, and no IO but one: what
// data/itinerary-places.json says about a place. Every number shown to a
// reader (walk minutes, dwell, closed days) is computed here from verified post
// data, never model-generated. Shared by scripts/build-itineraries.mjs (assembly),
// scripts/validate-itineraries.mjs (gate) and the Astro pages (render + filter).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openHourSetsByDay } from './hours.mjs';
import { visitLength } from './visit-length.mjs';

// What a program cannot tell from hours and prose, one line per place, read from its own
// guide: the parts of the day that suit it best, those that let the visitor down, and,
// where the guide names several lengths of time, the words that give the visit's (`stay`,
// quoted from the guide: once the guide drops them they no longer count). `side` is the bank
// or hilltop it stands on (see walkLeg), `out` why no plan may lead there at all.
//
// Read on first use, and never replaced by an empty list when it cannot be read. Without
// it every day comes out in another order, and the nightly run would pay to rewrite all
// of them. (The site's pages import this module too, but nothing that needs the file.)
let placeNotes;
const noteOf = (post) => (placeNotes ??= JSON.parse(
  readFileSync(fileURLToPath(new URL('../../data/itinerary-places.json', import.meta.url)), 'utf8'),
))[post.id];

const DWELL_DEFAULT = { attraction: 120, restaurant: 60, 'hidden-gem': 90, trendy: 90, essentials: 60 };
const WALK_KMH = 4.5;            // conservative city walking speed
const TRANSIT_KM = 2;            // beyond this we say "take the subway/taxi", never a walk estimate
const TRANSIT_FLAT_MIN = 30;     // budget figure for a transit leg (not shown as a promise)
const DAY_BUDGET_MIN = 600;      // 10h hard cap, spec §2
const PACE = { relaxed: 3, normal: 4, packed: 5 };
const MIN_STOPS = 3;             // plan bound: a day is never thinner than three stops
// 4h floor. The solver used to enforce a MINIMUM STOP COUNT and a MAXIMUM day
// budget, while validate-itineraries enforced a minimum in MINUTES — so a day
// of three short stops satisfied the builder and was rejected by the validator
// forever after. new-york-3-days day 3 (229 min) failed every nightly publish
// from 2026-08-08 on, burning a model call each time and never shipping.
// The number lives here, with the code that has to satisfy it; the validator
// imports it so the two can no longer disagree.
export const DAY_MIN_MINUTES = 240;
const MEND_TO = DAY_MIN_MINUTES + 30;
const LUNCH_DETOUR_KM = 2.5;     // a lunch stop may not bend the day's route by more than this

export function qualifyingPosts(posts) {
  const eligible = posts.filter((p) => {
    const d = p.data;
    if (d.draft || d.category === 'event') return false;
    const pl = d.place || {};
    if (typeof pl.lat !== 'number' || typeof pl.lng !== 'number') return false;
    if (String(pl.businessStatus || '').startsWith('CLOSED')) return false;
    return !neverOpen(p) && !noteOf(p)?.out;
  });

  // One venue, one stop. The generator already refuses to publish a place it
  // has published before (USED_PLACE_IDS in scripts/generate.mjs) — but that
  // ledger is built from `place.id`, and a PLACELESS post has no place block
  // to be found by, so it is invisible to the check. Publish a venue while its
  // first write-up is placeless and you get two posts for it; attach
  // coordinates later (scripts/geocode-placeless.mjs) and both become
  // itinerary candidates at the same lat/lng. Tokyo's SAMAA_ did exactly that
  // — 2026-09-09 and 2026-09-16, both resolving to ChIJO5u-SQ_1GGAR… — and the
  // solver could not see it, because its own de-duplication is by post id
  // (slug). The day would have carried the same bar twice with a 0-minute walk
  // between them, and the gate count would have counted one venue as two.
  //
  // Earliest pubDate wins so the choice is stable across runs and independent
  // of directory order; post id breaks a tie for the same reason. Posts with
  // no place.id are never merged — a missing id is not a shared identity.
  const byPlace = new Map();
  for (const p of eligible) {
    const id = p.data.place?.id;
    if (!id) continue;
    const prev = byPlace.get(id);
    if (!prev || isEarlierPost(p, prev)) byPlace.set(id, p);
  }
  return eligible.filter((p) => {
    const id = p.data.place?.id;
    return !id || byPlace.get(id) === p;
  });
}

function isEarlierPost(a, b) {
  const t = (p) => {
    const v = new Date(p.data.pubDate ?? 0).getTime();
    return Number.isFinite(v) ? v : 0;
  };
  const ta = t(a), tb = t(b);
  if (ta !== tb) return ta < tb;
  return String(a.id) < String(b.id);
}

export function gateFor(n) {
  return { threeDay: n >= 12, packed: n >= 15, fiveDay: n >= 24 };
}

// Google Places weekdayDescriptions → days that are fully closed.
export function closedDaysOf(openingHours) {
  if (!Array.isArray(openingHours)) return [];
  const out = [];
  for (const line of openingHours) {
    const m = /^(\w+):\s*(.+)$/.exec(String(line).trim());
    if (m && /^closed$/i.test(m[2].trim())) out.push(m[1]);
  }
  return out;
}

// How long a stop takes: what our own guide says (lib/visit-length.mjs), or the default of
// its category when the guide does not say. Never under half an hour, never over five.
export function dwellMinutes(post) {
  const said = visitLength(post, noteOf(post)?.stay);
  if (said != null) return clamp(said);
  const text = `${post.body || ''} ${post.data?.quickAnswer || ''}`;
  return /\ba\s+quick\s+(?:stop|visit|look)\s+(?:for|at|on)\b/i.test(text) ? 30 : clamp(DWELL_DEFAULT[post.data?.category] ?? 90);
}

function clamp(mins) {
  return Math.max(30, Math.min(300, Math.round(mins)));
}

const rad = (x) => (x * Math.PI) / 180;
export function haversineKm(aLat, aLng, bLat, bLng) {
  const R = 6371;
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

const BY_WATER = /\b(?:by (?:ferry|boat)|cross[- ](?:the |river )?(?:river|ferry|harbour|harbor)|take (?:a|the) (?:[\w-]+ ){0,3}(?:ferry|boat)|ferry (?:from|across|to))\b/i;

export function walkLeg(a, b) {
  const A = a.data.place, B = b.data.place;
  const km = haversineKm(A.lat, A.lng, B.lat, B.lng) * 1.3; // 1.3 = street-grid detour factor

  // R4: near is not always walkable. Wat Arun is 400 metres from Wat Pho, across a river
  // with no bridge; the Peak stands 400 metres above Central. Such places name the side they
  // are on in data/itinerary-places.json, and a leg from one side to another is not a walk.
  // This used to go by the words ferry, pier and boat anywhere in the guide of the second
  // stop, and told readers to take the subway between two temples 100 metres apart in
  // Coloane, or on Miyajima, which has none (45 of 303 legs, 2026-12-25). Those words count
  // only for a place nobody has judged yet, and only where they say how you get there. The
  // answer is the same in both directions: two places you reach by boat are taken to be on
  // one island.
  const [na, nb] = [noteOf(a), noteOf(b)];
  const across = (p, note) => (note ? Boolean(note.side) : BY_WATER.test(`${p.data?.title || ''} ${p.body || ''}`));
  const apart = na && nb ? na.side !== nb.side : across(a, na) !== across(b, nb);

  const transit = km > TRANSIT_KM || apart;
  return {
    km: Math.round(km * 10) / 10,
    // Only return minutes for walkable legs. Transit legs use TRANSIT_FLAT_MIN (~30 min) in budget;
    // we never estimate actual transit times as the page links Google Maps for real routing.
    // Water crossings especially: we cannot stand behind a walking estimate for something requiring a ferry.
    minutes: transit ? null : Math.round((km / WALK_KMH) * 60),
    transit
  };
}

const byId = (a, b) => a.id.localeCompare(b.id);
const latOf = (p) => p.data.place.lat;
const lngOf = (p) => p.data.place.lng;
const kmBetween = (a, b) => haversineKm(latOf(a), lngOf(a), latOf(b), lngOf(b));
const kmFromPoint = (c, p) => haversineKm(c.lat, c.lng, latOf(p), lngOf(p));
const centroidOf = (list) => ({
  lat: list.reduce((s, p) => s + latOf(p), 0) / list.length,
  lng: list.reduce((s, p) => s + lngOf(p), 0) / list.length,
});

// Greedy geographic clustering: seed each day with the farthest-apart anchors,
// then assign every post to the nearest seed. Deterministic (sorted input).
// NOTE: no rebalancing here — an uneven or even empty cluster is fine, because
// buildItinerary repairs thin days afterwards by moving posts between days
// (see repairDay). The old in-cluster rebalance loop could oscillate forever.
function clusterByDay(posts, days) {
  const sorted = [...posts].sort(byId);
  const seeds = [sorted[0]];
  while (seeds.length < days) {
    let best = null, bestD = -1;
    for (const p of sorted) {
      if (seeds.includes(p)) continue;
      const d = Math.min(...seeds.map((s) => haversineKm(s.data.place.lat, s.data.place.lng, p.data.place.lat, p.data.place.lng)));
      if (d > bestD) { bestD = d; best = p; }
    }
    if (!best) break;
    seeds.push(best);
  }
  const clusters = seeds.map(() => []);
  for (const p of sorted) {
    let ci = 0, cd = Infinity;
    seeds.forEach((s, i) => {
      const d = haversineKm(s.data.place.lat, s.data.place.lng, p.data.place.lat, p.data.place.lng);
      if (d < cd) { cd = d; ci = i; }
    });
    clusters[ci].push(p);
  }
  return { clusters, seeds };
}

// Detect a HARD time-of-day lock from the post's own text (R2).
// Returns 'evening', 'morning', or null.
//
// This is deliberately narrow. Our guides constantly say things like "go early
// morning to beat the crowds" or "evenings after dinner are calmest" — those are
// crowd-avoidance tips about an all-day venue, NOT opening-hours locks. Treating
// them as locks made almost every post evening-locked and left no feasible day
// plan at all. A lock only fires on wording that describes the venue's own
// service window:
//   * unambiguous, any category: "evening dinner service", "dinner-only",
//     "dinner service", "opens for dinner", "bar-club", "breakfast-and-brunch",
//     "breakfast only" / "brunch only"
//   * eat-and-drink venues (restaurant / trendy) only, where a whole-evening
//     phrasing really does mean the seating is at night: "a full evening",
//     "a relaxed evening", "after 9pm", "rooftop bar"
const HARD_EVENING = /evening dinner service|\bdinner[\s-]only\b|\bdinner service\b|\bopens?\s+(?:only\s+)?(?:for|at)\s+dinner\b|\bbar[\s-]club\b/;
const HARD_MORNING = /\bbreakfast[\s-]and[\s-]brunch\b|\b(?:breakfast|brunch)[\s-]only\b|\bonly\s+(?:serves?|opens?\s+for)\s+(?:breakfast|brunch)\b/;
const SERVICE_EVENING = /\b(?:a\s+)?(?:full|relaxed|whole|entire|long)\s+evening\b|\bafter\s+\d{1,2}\s*(?:pm|p\.m\.)|\brooftop\s+bar\b/;
const EAT_DRINK = new Set(['restaurant', 'trendy']);

// A guide's prose is not only its body: description, quickAnswer and the FAQ answers
// carry just as much of the venue's own voice. bangkok-somsak's "bar-club energy,
// especially after 9pm" is in an FAQ answer, so a body-only read missed the lock and
// the validator caught Somsak sitting in an afternoon slot.
function postProse(post) {
  const d = post.data || {};
  const parts = [String(post.body || ''), String(d.title || ''), String(d.description || ''), String(d.quickAnswer || '')];
  if (Array.isArray(d.tags)) parts.push(d.tags.join(' '));
  if (Array.isArray(d.faq)) for (const f of d.faq) parts.push(String(f?.q || ''), String(f?.a || ''));
  return parts.join(' ').toLowerCase();
}

export function preferredSlot(post) {
  const text = postProse(post);

  if (HARD_EVENING.test(text)) return 'evening';
  if (HARD_MORNING.test(text)) return 'morning';
  if (EAT_DRINK.has(post.data?.category) && SERVICE_EVENING.test(text)) return 'evening';
  return null;
}

// Order one day. A day is: morning sight → (optional lunch restaurant) → afternoon
// sights → evening sight, always in that chronological order, 3–5 stops, one area,
// walked nearest-neighbour. Slot locks from preferredSlot() are honoured by EXCLUDING
// a venue from the day rather than mis-slotting it; buildItinerary then backfills.
//
// Pure and total: it never throws and never depends on anything outside `dayPosts`.
// It may legitimately return fewer than MIN_STOPS stops — that is the signal to
// buildItinerary that this day needs more posts moved into it.
const quietMorning = (p) => (p.data.place?.busyness?.weekdayQuiet || []).some((h) => h >= 8 && h <= 11);

// Lower sorts first: a venue that is quiet mid-morning (or reads as a morning venue)
// makes the better day-opener; popularity then id break the remaining ties.
function anchorRank(p) {
  return (quietMorning(p) ? 0 : 2) + (preferredSlot(p) === 'morning' ? -1 : 0);
}

function nearestNeighbourChain(pool) {
  if (!pool.length) return [];
  const rest = [...pool].sort((a, b) =>
    anchorRank(a) - anchorRank(b) ||
    (b.data.place?.userRatingsTotal || 0) - (a.data.place?.userRatingsTotal || 0) ||
    byId(a, b));
  const chain = [rest.shift()];
  while (rest.length) {
    const cur = chain[chain.length - 1];
    let bi = 0, bd = Infinity;
    for (let i = 0; i < rest.length; i++) {
      const d = kmBetween(cur, rest[i]);
      if (d < bd) { bd = d; bi = i; }
    }
    chain.push(rest.splice(bi, 1)[0]);
  }
  return chain;
}

// dist(prev,rest) + dist(rest,next) − dist(prev,next): how far the lunch stop bends the route.
function lunchDetourKm(prev, rest, next) {
  return kmBetween(prev, rest) + kmBetween(rest, next) - kmBetween(prev, next);
}

function dayTotalMinutes(stops) {
  let total = 0;
  for (let i = 0; i < stops.length; i++) {
    total += dwellMinutes(stops[i].post);
    if (i < stops.length - 1) {
      const leg = walkLeg(stops[i].post, stops[i + 1].post);
      total += leg.transit ? TRANSIT_FLAT_MIN : (leg.minutes ?? 0);
    }
  }
  return total;
}

function layoutDay(dayPosts, maxStops) {
  const sights = dayPosts.filter((p) => p.data.category !== 'restaurant');
  // A restaurant only ever takes the lunch slot, so an evening-locked one is never eligible.
  const lunchable = dayPosts.filter((p) => p.data.category === 'restaurant' && preferredSlot(p) !== 'evening');
  if (!sights.length) return [];

  const eveningLocked = sights.filter((p) => preferredSlot(p) === 'evening');
  const openSights = sights.filter((p) => preferredSlot(p) !== 'evening');

  // Every sight here is evening-locked: only one of them can honestly be scheduled.
  if (!openSights.length) {
    return [{ post: [...eveningLocked].sort(byId)[0], slot: 'evening' }];
  }

  const chain = nearestNeighbourChain(openSights);
  let head;            // morning + afternoon stops, in walking order
  let eveningPost = null;

  if (eveningLocked.length) {
    // An evening-locked venue owns the evening slot; the rest of them are excluded
    // from this day entirely (they stay available for another day or a rain swap).
    head = chain.slice(0, Math.max(1, maxStops - 1));
    const tail = head[head.length - 1];
    eveningPost = [...eveningLocked].sort((a, b) => kmBetween(tail, a) - kmBetween(tail, b) || byId(a, b))[0];
  } else if (chain.length >= 2) {
    const take = chain.slice(0, maxStops);
    let lastIdx = take.length - 1;
    if (preferredSlot(take[lastIdx]) === 'morning') {
      // A breakfast/brunch venue must never close the day: swap it inward if we can,
      // otherwise this day simply has no evening stop.
      let swap = -1;
      for (let i = lastIdx - 1; i >= 1; i--) { if (preferredSlot(take[i]) !== 'morning') { swap = i; break; } }
      if (swap > 0) { const t = take[swap]; take[swap] = take[lastIdx]; take[lastIdx] = t; }
      else lastIdx = -1;
    }
    if (lastIdx >= 0) { eveningPost = take[lastIdx]; head = take.slice(0, lastIdx); }
    else head = take;
  } else {
    head = chain.slice(0, maxStops);
  }
  if (!head.length) head = [chain[0]];

  // R1: lunch only if the detour is genuinely small. Otherwise it is skipped, and the
  // freed capacity goes back to sights (that is what `room` below does).
  const afternoonPool = head.slice(1);
  const nextAfterMorning = afternoonPool[0] ?? eveningPost;
  let lunchPost = null;
  if (lunchable.length && nextAfterMorning) {
    let best = null, bestDetour = Infinity;
    for (const r of [...lunchable].sort(byId)) {
      const d = lunchDetourKm(head[0], r, nextAfterMorning);
      if (d < bestDetour) { bestDetour = d; best = r; }
    }
    if (best && bestDetour <= LUNCH_DETOUR_KM) lunchPost = best;
  }

  const room = maxStops - 1 - (lunchPost ? 1 : 0) - (eveningPost ? 1 : 0);
  const stops = [{ post: head[0], slot: 'morning' }];
  if (lunchPost) stops.push({ post: lunchPost, slot: 'lunch' });
  for (const p of afternoonPool.slice(0, Math.max(0, room))) stops.push({ post: p, slot: 'afternoon' });
  if (eveningPost) stops.push({ post: eveningPost, slot: 'evening' });

  return withinBudget(stops);
}

// Enforce the 10h budget by dropping stops, never by shrinking a dwell time.
function withinBudget(stops) {
  while (stops.length > 1 && dayTotalMinutes(stops) > DAY_BUDGET_MIN) {
    let idx = -1;
    for (let i = stops.length - 1; i >= 1; i--) { if (stops[i].slot === 'afternoon') { idx = i; break; } }
    if (idx === -1) idx = stops.findIndex((s) => s.slot === 'evening');
    if (idx === -1) idx = stops.findIndex((s) => s.slot === 'lunch');
    if (idx === -1) break;
    stops.splice(idx, 1);
  }
  return stops;
}

// ── the same stops, in an order that suits them ─────────────
// Every stop carries a part of the day, and a reader takes it as advice. It used to
// be nothing but the order of the walk: the last stop was "evening" whatever its
// hours, so 32 of 412 stops sent people to a locked gate (the Forbidden City, MONA,
// the Statue of Liberty), Golden Gai was a morning stop, and a restaurant that only
// serves dinner was lunch (2026-12-24).
//
// None of this chooses the places: layoutDay and the repairs above do. It takes the
// finished day and settles which stop comes when and what each part is called.
//
// The hours of the clock each part of the day covers, and how many of them a venue
// has to be open for. A bakery that shuts at two is not an afternoon stop.
const SLOT_HOURS = { morning: [8, 12, 1], lunch: [11, 14, 1], afternoon: [13, 17, 2], evening: [18, 21, 1] };

// The open hours of each day the venue opens at all: none when every day of the week says
// Closed (a garden shut for the winter), null when we do not know the hours.
function openDays(post) {
  const lines = post.data?.place?.openingHours;
  const week = openHourSetsByDay(lines);
  const open = week ? [...week.values()].filter((h) => h.size) : [];
  if (open.length) return open;
  return week && lines.every((l) => /:\s*closed\s*$/i.test(String(l))) ? [] : null;
}
/** Every day of the week says Closed: a garden shut for the winter, a hall under repair. */
export const neverOpen = (post) => openDays(post)?.length === 0;
const most = (days, test) => days.filter(test).length * 2 > days.length;

/** Is it open in this part of the day, on most of the days it opens? null: hours unknown. */
export function openInSlot(post, slot) {
  const days = openDays(post);
  if (!days) return null;
  const [from, to, need] = SLOT_HOURS[slot];
  return most(days, (h) => {
    let n = 0;
    for (let x = from; x < to; x++) if (h.has(x)) n++;
    return n >= need;
  });
}

// Which parts of the day suit a place, and which let the visitor down. Hours cannot say
// it alone: a bar alley is a public street at nine in the morning, and a garden with no
// gate is dark at six in winter. data/itinerary-places.json has an answer for every place
// that was a candidate on 2026-12-24. A place nobody has judged yet goes by its hours, its
// category and its name: nobody is sent to a park, a sea cave or a coastal trail as the
// evening stop.
const BY_DAYLIGHT = /\b(?:parks?|gardens?|trail|cave|forest|reserve|mountain|hills?|lake|beach|falls|waterfalls?|zoo|manor|cemetery)\b/i;

function partsOf(post) {
  const note = noteOf(post);
  if (note) return { best: note.best ?? [], bad: note.bad ?? [] };
  const open = (slot) => openInSlot(post, slot);
  const dinnerOnly = open('evening') && !open('lunch') && (post.data?.category === 'restaurant' || !(open('afternoon') || open('morning')));
  const lock = dinnerOnly ? 'evening' : open('morning') && !open('afternoon') && !open('evening') ? 'morning' : preferredSlot(post);
  if (lock) return { best: [lock], bad: ['morning', 'afternoon', 'evening'].filter((p) => p !== lock) };
  const name = `${String(post.data?.title || '').split(':')[0]} ${post.data?.place?.name || ''}`;
  return { best: [], bad: BY_DAYLIGHT.test(name) && !openDays(post)?.some((h) => h.size < 24) ? ['evening'] : [] };
}

const PART = { morning: 'morning', lunch: 'afternoon', afternoon: 'afternoon', evening: 'evening' };

const factsOf = ({ post, slot }, at) => {
  const { best, bad } = partsOf(post);
  const suits = (s) => !bad.includes(PART[s]) && openInSlot(post, s) !== false;
  return { post, at, best, suits, lunch: slot === 'lunch' && suits('lunch'), days: openDays(post), dwell: dwellMinutes(post) };
};

const EVENING_MAX = 200;
const EARLY_MIN = 90;
const EARLY_MAX = 120;

// Lunch stays lunch. The last stop is the evening only where an evening there makes
// sense, and dinner before a bar makes two of them. With `early`, the second stop still
// belongs to the morning: half an hour over breakfast leaves room for a garden.
function slotsFor(facts, early = false) {
  const slots = facts.map((f, i) => (i === 0 || (early && i === 1) ? 'morning' : f.lunch ? 'lunch' : 'afternoon'));
  for (let i = facts.length - 1; i > 0; i--) {
    if (!facts[i].suits('evening') || (i < facts.length - 1 && facts[i].suits('afternoon'))) break;
    // A stop straight after the morning belongs to the afternoon if it can: nobody waits
    // from noon to dusk for it. After lunch only a place that is at its best in the evening
    // is worth the wait. And two evening stops have to fit one evening: dinner and a bar,
    // not a temple and then four hours on the beach.
    if (facts[i].suits('afternoon') && (slots[i - 1] === 'morning' || idleAfterLunch(facts[i], slots[i - 1]))) break;
    if (slots[i + 1] === 'evening' && facts[i].dwell + facts[i + 1].dwell > EVENING_MAX) break;
    slots[i] = 'evening';
  }
  return slots;
}

// The day by the clock, for one question only: is the door shut when you get there?
// It is a generous clock. The day starts at nine, or when the first stop opens; an hour
// and a half is the most a visit has to fit; a door that opens within ninety minutes is a
// coffee around the corner, not a fault.
const idleAfterLunch = (f, before) => before === 'lunch' && f.suits('afternoon') && !f.best.includes('evening');

const SLOT_FROM = { morning: 540, lunch: 690, afternoon: 780, evening: 1080 };

function shutOnArrival(f, t) {
  if (!f.days) return false;
  const stay = Math.min(f.dwell, 90);
  const hour = (m) => Math.floor(m / 60) % 24;
  const inside = (h) => { for (let m = t; m < t + stay; m += 30) if (!h.has(hour(m))) return false; return h.has(hour(t + stay - 1)); };
  return !most(f.days, inside) && !most(f.days, (h) => h.has(hour(t + 90)));
}

// Minutes from one stop to the next; the transit figure is the solver's flat one.
const legMinutes = (a, b) => { const leg = walkLeg(a, b); return leg.transit ? TRANSIT_FLAT_MIN : (leg.minutes ?? 0); };

// The positions of the stops this order of the day reaches at the wrong time: the door is
// shut, the place has nothing to offer at that hour, or the evening follows straight on the
// morning although another stop of the day would have filled the afternoon.
function misplaced(facts, slots) {
  const out = [];
  const filler = facts.some((f, i) => i && f.suits('afternoon'));
  let t = 0;
  facts.forEach((f, i) => {
    t = Math.max(t, SLOT_FROM[slots[i]]);
    if (i === 0 && f.days) for (let h = 9; h < 12 && !most(f.days, (x) => x.has(h)); h++) t = (h + 1) * 60;
    const idle = slots[i] === 'evening' && ((filler && slots[i - 1] === 'morning') || idleAfterLunch(f, slots[i - 1]));
    const backwards = i > 0 && SLOT_FROM[slots[i]] < SLOT_FROM[slots[i - 1]];
    if (!f.suits(slots[i]) || idle || backwards || (slots[i] === 'afternoon' && shutOnArrival(f, t))) out.push(i);
    t += f.dwell + (i < facts.length - 1 ? legMinutes(f.post, facts[i + 1].post) : 0);
  });
  return out;
}

function* orders(list) {
  if (list.length < 2) { yield list; return; }
  for (let i = 0; i < list.length; i++) {
    for (const rest of orders([...list.slice(0, i), ...list.slice(i + 1)])) yield [list[i], ...rest];
  }
}

// The walked order stands whenever it reaches every stop at a good time; at most its last
// stop turns out to be an afternoon and not an evening. Otherwise the stops are tried in
// every other order, and the fewest misplaced ones win, then the shortest way round that
// stays close to the first plan and puts places where they are at their best: Golden Gai
// moves from the morning to the evening, the ferry to the Statue of Liberty to the start.
const MOVED_KM = 0.5; // what overtaking one stop counts for, against a kilometre on the road
const LIKED_KM = 1;   // and what a stop at its best time is worth
const LATE_KM = 1;    // a second stop still called the morning when it starts after half past ten

function fitToDay(stops, isNew) {
  const facts = stops.map(factsOf);
  const asPlanned = stops.map((s, i) => (s.slot === 'evening' && !facts[i].suits('evening') ? 'afternoon' : s.slot));
  let best = facts, slots = asPlanned;
  let wrong = isNew ? Infinity : misplaced(facts, asPlanned).length;
  if (wrong) {
    const lunch = facts.find((f) => f.lunch);
    let cost = Infinity;
    for (const order of orders(facts.filter((f) => f !== lunch))) {
      const list = lunch && order.length ? [order[0], lunch, ...order.slice(1)] : order;
      const total = dayTotalMinutes(list);
      if (total > DAY_BUDGET_MIN || total < DAY_MIN_MINUTES) continue;
      let km = 0;
      list.forEach((f, i) => {
        if (i) km += kmBetween(list[i - 1].post, f.post);
        for (let k = 0; k < i; k++) if (list[k].at > f.at) km += MOVED_KM;
      });
      const second = list[0].dwell + (list[1] ? legMinutes(list[0].post, list[1].post) : 0);
      const early = list.length > 2 && !list[1].lunch && second <= EARLY_MAX;
      for (const names of early ? [slotsFor(list), slotsFor(list, true)] : [slotsFor(list)]) {
        const now = misplaced(list, names).length;
        const c = km + (names[1] === 'morning' && second > EARLY_MIN ? LATE_KM : 0)
          - LIKED_KM * list.filter((f, i) => f.best.includes(PART[names[i]])).length;
        if (now < wrong || (now === wrong && cost < Infinity && c < cost - 1e-9)) { best = list; slots = names; wrong = now; cost = c; }
      }
    }
  }
  return best.map((f, i) => ({ post: f.post, slot: slots[i] }));
}

/** The stops of a planned day that the plan reaches at the wrong time, by post id. */
export function misplacedStops(stops) {
  return misplaced(stops.map(factsOf), stops.map((s) => s.slot)).map((i) => stops[i].post.id);
}

// R3: is this post a place you can actually shelter in?
//
// The verdict comes from the TITLE and TAGS, not the body. Our post bodies all carry
// boilerplate ("photo gallery", nearby-venue name-drops), so body keyword matching
// declared an open-air photo spot indoor because the prose happened to mention a
// museum down the road. Title + tags name the venue itself.
//   * an open-air noun in the title ("… Park", "… Weekend Market") vetoes, unless an
//     enclosed noun is also there ("Covered Market", "Museum")
//   * an enclosed noun in the title settles it
//   * otherwise, an eat-and-drink venue is an enclosed room by definition — unless its
//     own prose says it is a street-food stall, a night market, an alley or a rooftop
const OPEN_AIR_NOUN = /street food|open[\s-]?air|\bmarkets?\b|\bpark\b|\bgarden\b|\bpier\b|\bbeach\b|\bplaza\b|\bsquare\b|\bvillage\b|\balley\b|\bstreets?\b|\boutdoors?\b/;
const ENCLOSED_NOUN = /museum|gallery|\bmall\b|department store|aquarium|arcade|\bspa\b|onsen|bathhouse|library|\bhall\b|\bcentre\b|\bcenter\b|covered market|cinema|theatre|theater/;
const OPEN_AIR_PROSE = /street food|night market|weekend market|open[\s-]?air|\boutdoors?\b|\balley\b|rooftop bar|open to the sky|no shelter/;
// "a chef-driven concept restaurant rather than casual street food" is prose ABOUT
// street food, not a street-food stall. A contrast marker in the same sentence
// disqualifies the open-air signal.
const CONTRAST = /rather than|instead of|as opposed to|\bversus\b|\bvs\.?\b|\bunlike\b/;

function readsOpenAir(body) {
  for (const sentence of body.split(/(?<!\d)[.!?]+(?=\s|$)/)) {
    if (OPEN_AIR_PROSE.test(sentence) && !CONTRAST.test(sentence)) return true;
  }
  return false;
}

function isGenuinelyIndoor(p) {
  const head = (String(p.data.title || '') + ' ' + (p.data.tags || []).join(' ')).toLowerCase();
  const prose = postProse(p);
  if (OPEN_AIR_NOUN.test(head) && !ENCLOSED_NOUN.test(head)) return false;
  if (ENCLOSED_NOUN.test(head)) return !readsOpenAir(prose);
  if (EAT_DRINK.has(p.data.category)) return !readsOpenAir(prose);
  return false;
}

// A wet afternoon is decided that same morning. A room that opens for dinner only, or one
// that is booked weeks ahead, is no use to whoever wants somewhere dry at two o'clock:
// Istanbul named a two-star tasting menu and Tokyo a reservation-only counter (2027-01-02).
const BOOKED_AHEAD = /reservation[\s-]only|\bby reservation\b|\breservations? (?:is|are) (?:essential|required|a must)\b|\b(?:weeks?|months?) (?:ahead|in advance|out)\b/;
export function shelterFromRain(p) {
  if (!isGenuinelyIndoor(p)) return false;
  if (!EAT_DRINK.has(p.data.category)) return true;
  const byDay = openInSlot(p, 'lunch') !== false || openInSlot(p, 'afternoon') !== false;
  // What the guide opens with, not its whole text: a café may mention a rooftop next door.
  const lead = `${p.data.title || ''} ${p.data.description || ''} ${p.data.quickAnswer || ''}`;
  return byDay && !BOOKED_AHEAD.test(postProse(p)) && !/\brooftop\b/i.test(lead);
}

// Where a day "is", for backfill and rain-swap distance. Falls back to the posts
// merely assigned to the day, then to the day's cluster seed, so it is always defined.
function dayCentre(stops, assigned, seed) {
  if (stops.length) return centroidOf(stops.map((s) => s.post));
  if (assigned.length) return centroidOf(assigned);
  return { lat: latOf(seed), lng: lngOf(seed) };
}

// THE BACKFILL STEP. A day came out under MIN_STOPS — because lunch was skipped, a
// slot lock excluded a venue, the budget trimmed a stop, or its cluster was simply
// thin. Pull in the nearest post that actually makes the day longer, taking either a
// post no day is using or a stop from a day that can spare one (stays ≥ MIN_STOPS).
// Returns true if it moved something. Never breaks another day.
function repairDay(target, assign, layouts, seeds, maxStops) {
  const centre = dayCentre(layouts[target], assign[target], seeds[target]);
  const candidates = [];
  for (let src = 0; src < assign.length; src++) {
    if (src === target) continue;
    const srcStops = new Set(layouts[src].map((s) => s.post.id));
    for (const p of assign[src]) {
      // A post its own day is not using is free. A post that IS a stop can only move
      // if its day would still hold MIN_STOPS without it.
      if (srcStops.has(p.id) && layouts[src].length <= MIN_STOPS) continue;
      candidates.push({ post: p, src });
    }
  }
  candidates.sort((a, b) => kmFromPoint(centre, a.post) - kmFromPoint(centre, b.post) || byId(a.post, b.post));

  for (const c of candidates) {
    const nextTarget = layoutDay([...assign[target], c.post], maxStops);
    if (nextTarget.length <= layouts[target].length) continue;   // did not help — try the next one
    const srcRemaining = assign[c.src].filter((p) => p !== c.post);
    const nextSrc = layoutDay(srcRemaining, maxStops);
    if (nextSrc.length < Math.min(MIN_STOPS, layouts[c.src].length)) continue; // would break the donor
    assign[c.src] = srcRemaining;
    assign[target] = [...assign[target], c.post];
    layouts[c.src] = nextSrc;
    layouts[target] = nextTarget;
    return true;
  }
  return false;
}

// A day that already holds its four stops cannot take a fifth, however short they are: an
// hour-long square, two photo stops and a cafe came to 223 minutes in Buenos Aires while
// the Casa Rosada next door went unused. The shortest stop makes room for a longer sight
// nobody is using: the one that keeps the walk shortest.
const walkKm = (stops) => stops.reduce((n, s, i) => n + (i ? kmBetween(stops[i - 1].post, s.post) : 0), 0);

function swapInLonger(stops, unused) {
  const given = stops.map((s, i) => ({ i, min: dwellMinutes(s.post), lunch: s.slot === 'lunch' }))
    .filter((x) => !x.lunch).sort((a, b) => a.min - b.min || b.i - a.i);
  for (const { i, min } of given) {
    let best = null, km = Infinity;
    for (const p of unused) {
      if (dwellMinutes(p) <= min) continue;
      const next = stops.map((x, j) => (j === i ? { ...x, post: p } : x));
      const total = dayTotalMinutes(next);
      if (total >= DAY_MIN_MINUTES && total <= DAY_BUDGET_MIN && walkKm(next) < km) { best = next; km = walkKm(next); }
    }
    if (best) return best;
  }
  return null;
}

// Sights no day is using. A meal is planned around, never added to fill an hour; a bar that
// only comes alive at night cannot fill one either, nor can a market held on Sundays.
function unusedSights(pool, layouts) {
  const used = new Set(layouts.flatMap((l) => l.map((s) => s.post.id)));
  return pool.filter((p) => !used.has(p.id) && p.data.category !== 'restaurant' && preferredSlot(p) === null
    && (openDays(p)?.length ?? 7) >= 5).sort(byId);
}

// Two markets that are both over by noon cannot share a day, and a hall may change its hours
// to none that suit it. Where no order of the stops helps, the one that cannot be reached in
// time gives way to the unused sight that keeps the walk shortest.
function inGoodTime(q, layouts, d, isNew) {
  layouts[d] = fitToDay(layouts[d], isNew);
  for (let wrong = misplacedStops(layouts[d]); wrong.length;) {
    let best = null, left = wrong, km = Infinity;
    for (const id of wrong) {
      for (const p of unusedSights(q, layouts)) {
        const list = layouts[d].map((s) => (s.post.id === id ? { post: p, slot: 'afternoon' } : s));
        const total = dayTotalMinutes(list);
        if (total < DAY_MIN_MINUTES || total > DAY_BUDGET_MIN) continue;
        const next = fitToDay(list, true);
        const still = misplacedStops(next);
        if (next[0].slot !== 'morning' || still.length > left.length || (still.length === left.length && !best)) continue;
        if (still.length < left.length || walkKm(next) < km) { best = next; left = still; km = walkKm(next); }
      }
    }
    if (!best) return;
    layouts[d] = best;
    wrong = left;
  }
}

// ── a plan that is already published ────────────────────────
// Readers save these pages and come back to them, and a new plan means a new text in five
// languages. So the places of a published plan stay for as long as they make a day. They
// used to go through the sorter again every night, and a guide published across town, or
// an hour more in one museum, came out as another day in another part of the city, as
// often worse as better: when the visit lengths were put right (2026-12-25) 31 days of 117
// changed places, and Istanbul lost Topkapi. Only a day that no longer works is touched:
// a stop has closed or been taken down, or the day has run over ten hours or under four.
//
// A day that cannot be mended is laid out again from the places the others do not use; the
// others stay. Returns the days, or null when even that fails; then the whole plan is made
// afresh.
const holdsUp = (stops) => {
  const total = dayTotalMinutes(stops);
  return stops.length >= MIN_STOPS && total >= DAY_MIN_MINUTES && total <= DAY_BUDGET_MIN;
};

// All the stops of a day taken down at once, or a day no single place can save. As close
// together as the free places come.
function freshDay(q, layouts, d, maxStops) {
  const used = new Set(layouts.flatMap((l, i) => (i === d ? [] : l.map((s) => s.post.id))));
  const free = q.filter((p) => !used.has(p.id)).sort(byId);
  let best = null, km = Infinity;
  for (const seed of free) {
    const near = [...free].sort((a, b) => kmBetween(seed, a) - kmBetween(seed, b) || byId(a, b));
    for (let n = MIN_STOPS; n <= near.length; n++) {
      const stops = layoutDay(near.slice(0, n), maxStops);
      if (!holdsUp(stops)) continue;
      if (walkKm(stops) < km) { best = stops; km = walkKm(stops); }
      break;
    }
  }
  return best;
}

function keepPublished(q, published, maxStops) {
  // Four short stops can come to three and a half hours. A fifth on the way is a better
  // mend than taking a sight out, and five is what the page can show.
  const roomFor = Math.min(maxStops + 1, PACE.packed);
  const byPost = new Map(q.map((p) => [p.id, p]));
  const layouts = published.map((day) => withinBudget((day.stops ?? [])
    .map((s) => ({ post: byPost.get(s.slug), slot: s.slot })).filter((s) => s.post)));
  for (let d = 0; d < layouts.length; d++) {
    while (!holdsUp(layouts[d])) {
      const stops = layouts[d];
      const unused = unusedSights(q, layouts);
      let next = null, detour = Infinity;
      if (stops.length && stops.length < roomFor) {
        // The sight that bends the walk least, wherever in the day it falls. Of two on the
        // way, one that makes the day whole, with half an hour to spare, goes before one that
        // leaves it on the edge: a day that only just holds breaks again at the next edit.
        for (const p of unused) {
          for (let i = 1; i <= stops.length; i++) {
            const before = stops[i - 1].post, after = stops[i]?.post;
            const list = [...stops.slice(0, i), { post: p, slot: 'afternoon' }, ...stops.slice(i)];
            const total = dayTotalMinutes(list);
            if (total > DAY_BUDGET_MIN) continue;
            const km = kmBetween(before, p) + (after ? kmBetween(p, after) - kmBetween(before, after) : 0) + (total < MEND_TO ? 1 : 0);
            if (km < detour) { detour = km; next = list; }
          }
        }
      } else {
        next = swapInLonger(stops, unused);
      }
      next ??= freshDay(q, layouts, d, maxStops) ?? freshDay(q, layouts, d, roomFor);
      if (!next) return null;
      layouts[d] = next;
    }
    // Whatever was taken out or put in, a day opens in the morning.
    layouts[d][0] = { ...layouts[d][0], slot: 'morning' };
  }
  return layouts;
}

/**
 * Plan `days` days from a city's posts. `keep` is the plan the site shows now (the
 * `itinerary` list of its file): it is mended, not made again. Leave it out for a new one.
 */
export function buildItinerary(posts, { days, keep }) {
  const q = qualifyingPosts(posts);
  if (q.length < MIN_STOPS * days) {
    return { ok: false, reason: `only ${q.length} qualifying posts for ${days}-day (minimum ${MIN_STOPS * days} needed)`, days: [] };
  }
  const gates = gateFor(q.length);
  const maxStops = gates.packed ? PACE.packed : PACE.normal;

  // The gates are for a page the site does not have yet. One it has stays up, mended, for as
  // long as its days can be filled: ten of the published cities stand at exactly twelve
  // places, and one guide taken down for its photo used to leave the page with a hole in it.
  let layouts = Array.isArray(keep) && keep.length === days ? keepPublished(q, keep, maxStops) : null;
  const published = layouts ? keep : [];
  if (!layouts) {
    if ((days === 3 && !gates.threeDay) || (days === 5 && !gates.fiveDay)) {
      return { ok: false, reason: `only ${q.length} qualifying posts for ${days}-day`, days: [] };
    }
    const fresh = planAfresh(q, days, maxStops);
    if (!fresh.ok) return fresh;
    layouts = fresh.layouts;
    famousFirst(q, layouts);
  }

  // The places are chosen; now put them in an order their doors allow.
  for (let d = 0; d < days; d++) inGoodTime(q, layouts, d, !published.length);

  // R3: rain swaps last, once every stop on every day is final — so a swap is never
  // also a stop somewhere, and never repeats across days. Null is honest when the
  // city has no unused indoor venue left. The one a published day already names stays.
  const stopIds = new Set(layouts.flatMap((l) => l.map((s) => s.post.id)));
  const takenSwaps = new Set();
  const sortedQ = [...q].sort(byId);
  const canSwap = (p) => p && !stopIds.has(p.id) && !takenSwaps.has(p.id) && shelterFromRain(p);
  const swaps = layouts.map((_, d) => {
    const p = q.find((x) => x.id === published[d]?.rainSwapSlug);
    if (!canSwap(p)) return null;
    takenSwaps.add(p.id);
    return p;
  });
  const out = [];
  for (let d = 0; d < days; d++) {
    const stops = layouts[d];
    const centre = centroidOf(stops.map((s) => s.post));
    let rain = swaps[d];
    if (!rain) {
      let bestDist = Infinity;
      for (const p of sortedQ) {
        if (!canSwap(p)) continue;
        const dist = kmFromPoint(centre, p);
        if (dist < bestDist) { bestDist = dist; rain = p; }
      }
      if (rain) takenSwaps.add(rain.id);
    }
    out.push({
      stops: stops.map((s, i) => ({
        slug: s.post.id,
        slot: s.slot,
        dwellMin: dwellMinutes(s.post),
        walkToNext: i < stops.length - 1 ? walkLeg(s.post, stops[i + 1].post) : null,
      })),
      rainSwapSlug: rain?.id ?? null,
    });
  }
  return { ok: true, days: out };
}

// The sorter goes by neighbourhood, so what it leaves out is whatever lies off the way: with a
// dozen places to choose from, Rome came out without the Colosseum, Kyoto without Fushimi
// Inari and Seattle without Pike Place Market (21 cities tried on 2026-12-25). A sight that
// was left out and has twice the reviews of a stop takes its place, where the day still
// holds and is reached in good time. The stop to go is the least known one that costs the
// least way: ten times the reviews are worth about three kilometres. A café that everybody
// has reviewed is no reason to drop a museum, so what comes in is a sight.
const FAME_KM = 12;
const reviews = (p) => p.data.place?.userRatingsTotal || 0;

function famousFirst(q, layouts) {
  for (let again = true; again;) {
    again = false;
    const left = unusedSights(q, layouts).filter((p) => p.data.category !== 'trendy');
    for (const p of left.sort((a, b) => reviews(b) - reviews(a) || byId(a, b))) {
      const swaps = layouts.flatMap((stops, d) => stops.flatMap((s, i) => {
        if (s.slot === 'lunch' || !reviews(s.post) || reviews(s.post) * 2 > reviews(p)) return [];
        const rest = stops.filter((_, j) => j !== i);
        const km = Math.min(...stops.map((_, at) => walkKm([...rest.slice(0, at), { post: p }, ...rest.slice(at)]))) - walkKm(stops);
        return km > FAME_KM ? [] : [{ d, i, cost: km + Math.log2(reviews(s.post) + 1) }];
      })).sort((a, b) => a.cost - b.cost || a.d - b.d || a.i - b.i);
      for (const { d, i } of swaps) {
        const next = fitToDay(layouts[d].map((s, j) => (j === i ? { post: p, slot: 'afternoon' } : s)), true);
        if (!holdsUp(next) || misplacedStops(next).length > misplacedStops(fitToDay(layouts[d], true)).length) continue;
        layouts[d] = next;
        again = true;
        break;
      }
      if (again) break; // the stop that went may be better known than another that is still in
    }
  }
}

// A plan from nothing: the sights in as many parts of town as there are days, each day laid
// out on its own and the thin ones mended from the others.
function planAfresh(q, days, maxStops) {
  // Biggest cluster first → Day 1 is the headline area. Index breaks size ties.
  const { clusters, seeds } = clusterByDay(q, days);
  const order = clusters.map((_, i) => i).sort((a, b) => clusters[b].length - clusters[a].length || a - b);
  const assign = order.map((i) => [...clusters[i]]);
  const daySeeds = order.map((i) => seeds[i]);
  const layouts = assign.map((a) => layoutDay(a, maxStops));

  // Each successful repair strictly increases Σ min(stops, MIN_STOPS), which is bounded
  // by MIN_STOPS * days — so this terminates; the cap is belt-and-braces.
  for (let iter = 0; iter <= MIN_STOPS * days; iter++) {
    const short = layouts.findIndex((s) => s.length < MIN_STOPS);
    if (short === -1) break;
    if (!repairDay(short, assign, layouts, daySeeds, maxStops)) {
      return {
        ok: false,
        days: [],
        reason: `day ${short + 1} has only ${layouts[short].length} stops and no unused sight can be added within the ${DAY_BUDGET_MIN}-minute day budget (restaurant-only or under-provisioned area)`,
      };
    }
  }
  for (let d = 0; d < days; d++) {
    if (layouts[d].length < MIN_STOPS) {
      return { ok: false, days: [], reason: `day ${d + 1} has only ${layouts[d].length} stops, need ≥${MIN_STOPS} per plan bounds` };
    }
  }

  // Three stops can still be a thin day: Statue of Liberty (45) + Castle Clinton
  // (30) + One World Observatory (105) plus legs is 229 minutes, under the 4h
  // floor the validator applies. Same repair as a short day — pull in the
  // nearest post that lengthens it — but measured in minutes, because that is
  // what the file is judged on. A day that cannot reach the floor makes the
  // whole variant unbuildable: skipping it leaves the last good itinerary in
  // place, where emitting it means a build that fails validation every night.
  for (let iter = 0; iter <= maxStops * days; iter++) {
    const thin = layouts.findIndex((s) => dayTotalMinutes(s) < DAY_MIN_MINUTES);
    if (thin === -1) break;
    if (repairDay(thin, assign, layouts, daySeeds, maxStops)) continue;
    const swapped = swapInLonger(layouts[thin], unusedSights(assign[thin], layouts));
    if (swapped) layouts[thin] = swapped;
    else {
      return {
        ok: false,
        days: [],
        reason: `day ${thin + 1} totals only ${dayTotalMinutes(layouts[thin])} min (floor ${DAY_MIN_MINUTES}) and no further sight can be added to it`,
      };
    }
  }

  // A day of four stops with no wet-weather option is worth less than a day of three
  // that has one. Where a day is over the minimum and one of its own later stops is a
  // genuinely indoor venue, hand that venue back to the rain-swap pool. The day stays
  // ≥ MIN_STOPS and stays chronological (we only ever remove, never reorder).
  // Give up an afternoon first and the evening stop only as a fallback. The lunch stop
  // is never given up — a day plan without a meal in it is worse than a day plan
  // without a wet-weather option.
  // It also may not push the day back under the 4h floor the repair above just
  // cleared — a wet-weather option is not worth turning the day into a stub.
  for (const layout of layouts) {
    if (layout.length <= MIN_STOPS) continue;
    let release = -1;
    for (const slot of ['afternoon', 'evening']) {
      for (let i = layout.length - 1; i >= 1; i--) {
        if (layout[i].slot !== slot || !isGenuinelyIndoor(layout[i].post)) continue;
        const without = layout.filter((_, j) => j !== i);
        if (dayTotalMinutes(without) < DAY_MIN_MINUTES) continue;
        release = i;
        break;
      }
      if (release >= 0) break;
    }
    if (release >= 0) layout.splice(release, 1);
  }

  return { ok: true, layouts };
}
