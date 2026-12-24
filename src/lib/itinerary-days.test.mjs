// The parts of the day, and the plan a page already shows.
//
//   node --test src/lib/itinerary-days.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildItinerary, misplacedStops, openInSlot, walkLeg } from './itinerary.mjs';
import { durations } from './visit-length.mjs';

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const week = (hours) => WEEK.map((d) => `${d}: ${hours}`);
const place = (id, lat, lng, hours, { category = 'attraction', body = 'Allow two hours here.', ...data } = {}) => ({
  id, body, data: { title: id, category, draft: false, tags: [], place: { lat, lng, businessStatus: 'OPERATIONAL', ...(hours && { openingHours: week(hours) }) }, ...data } });

// Three parts of a town, each with a museum, a house, a tower, a dinner bar and a kitchen.
const town = (change = {}) => [['a', 37.50, 127.00], ['b', 37.55, 127.06], ['c', 37.60, 127.12]].flatMap(([k, lat, lng]) => [
  place(`${k}-museum`, lat, lng, '10:00 AM – 5:00 PM'),
  place(`${k}-house`, lat + 0.004, lng, '9:00 AM – 6:00 PM'),
  place(`${k}-tower`, lat, lng + 0.004, '10:00 AM – 10:00 PM', { body: 'Budget an hour.' }),
  place(`${k}-bar`, lat + 0.004, lng + 0.004, '6:00 PM – 2:00 AM', { category: 'hidden-gem', body: 'Budget an hour.' }),
  place(`${k}-kitchen`, lat + 0.002, lng + 0.002, '11:00 AM – 9:00 PM', { category: 'restaurant' }),
]).map((p) => (change[p.id] ? change[p.id](p) : p));
const hours = (h) => (p) => ({ ...p, data: { ...p.data, place: { ...p.data.place, openingHours: week(h) } } });
const held = (p) => ({ ...p, data: { ...p.data, draft: true } });

const plan = (posts, keep) => { const r = buildItinerary(posts, { days: 3, keep }); assert.equal(r.ok, true, r.reason); return r.days; };
const slotOf = (days, slug) => days.flatMap((d) => d.stops).find((s) => s.slug === slug)?.slot;
const dayOf = (days, slug) => days.findIndex((d) => d.stops.some((s) => s.slug === slug));
const slugs = (day) => day.stops.map((s) => s.slug).sort();
const wrongIn = (posts, days) => days.flatMap((d) => misplacedStops(d.stops.map((s) => ({ post: posts.find((p) => p.id === s.slug), slot: s.slot }))));

test('a new plan reaches every stop while it is open, and a bar at night', () => {
  const days = plan(town());
  assert.deepEqual(wrongIn(town(), days), []);
  for (const d of days) {
    assert.equal(d.stops[0].slot, 'morning');
    for (const s of d.stops) {
      if (s.slug.endsWith('-bar')) assert.equal(s.slot, 'evening', s.slug);
      if (/-(?:museum|house)$/.test(s.slug)) assert.notEqual(s.slot, 'evening', s.slug);
    }
  }
});

// The nightly job plans every city again. What the page shows must come out of it unchanged,
// or a text in five languages is written again for nothing.
test('a published plan comes back exactly as it is', () => {
  const days = plan(town());
  assert.deepEqual(plan(town(), days), days);
  assert.deepEqual(plan([...town()].reverse(), days), days, 'whatever the order of the posts');
});

test('new hours that still fit the plan move nothing', () => {
  const days = plan(town());
  const posts = town({ 'a-museum': hours('9:30 AM – 5:30 PM'), 'b-house': hours('8:00 AM – 7:00 PM') });
  assert.deepEqual(plan(posts, days), days);
});

test('a new guide across town moves nothing', () => {
  const days = plan(town());
  assert.deepEqual(plan([...town(), place('0-new-gallery', 37.551, 127.061, '9:00 AM – 9:00 PM')], days), days);
});

test('a stop that is taken down changes its own day and no other', () => {
  const days = plan(town());
  const gone = days[1].stops.at(1).slug;
  const next = plan(town({ [gone]: held }), days);
  assert.equal(dayOf(next, gone), -1);
  assert.deepEqual(next[0].stops, days[0].stops);
  assert.deepEqual(next[2].stops, days[2].stops);
  const kept = slugs(days[1]).filter((s) => s !== gone);
  assert.ok(kept.every((s) => slugs(next[1]).includes(s)), `${slugs(next[1])} should keep ${kept}`);
  assert.deepEqual(wrongIn(town(), next), []);
});

test('a house that now opens after lunch stays in its day, later in it', () => {
  const days = plan(town());
  const d = dayOf(days, 'a-house');
  assert.equal(slotOf(days, 'a-house'), 'morning');
  const posts = town({ 'a-house': hours('1:00 PM – 8:00 PM') });
  const next = plan(posts, days);
  assert.deepEqual(slugs(next[d]), slugs(days[d]));
  assert.notEqual(slotOf(next, 'a-house'), 'morning');
  days.forEach((day, i) => { if (i !== d) assert.deepEqual(next[i].stops, day.stops); });
  assert.deepEqual(wrongIn(posts, next), []);
});

test('a place whose hours fit no part of a day gives way to an unused sight', () => {
  const days = plan(town());
  const d = dayOf(days, 'a-house');
  const posts = [...town({ 'a-house': hours('5:00 – 7:00 AM') }), place('a-gallery', 37.503, 127.001, '10:00 AM – 6:00 PM')];
  const next = plan(posts, days);
  assert.equal(dayOf(next, 'a-house'), -1);
  assert.equal(next[d].stops.length, days[d].stops.length);
  days.forEach((day, i) => { if (i !== d) assert.deepEqual(next[i].stops, day.stops); });
  assert.deepEqual(wrongIn(posts, next), []);
});

// Until 2026-12-25 one day beyond mending threw the whole trip away, and its text with it.
test('a day whose stops are all taken down is laid out again, and the others stay', () => {
  const days = plan(town());
  const lost = new Set(slugs(days[1]));
  const spare = ['d-museum', 'd-house', 'd-tower'].map((id, i) => place(id, 37.56 + i * 0.003, 127.07, '10:00 AM – 6:00 PM'));
  const posts = [...town(Object.fromEntries([...lost].map((s) => [s, held]))), place('d-kitchen', 37.561, 127.071, '11:00 AM – 9:00 PM', { category: 'restaurant' }), ...spare];
  const next = plan(posts, days);
  assert.deepEqual(next[0].stops, days[0].stops);
  assert.deepEqual(next[2].stops, days[2].stops);
  assert.ok(next[1].stops.length >= 3 && next[1].stops.every((s) => !lost.has(s.slug)), slugs(next[1]).join());
  assert.deepEqual(wrongIn(posts, next), []);
});

// Four of the free places come to three and a half hours; the whole plan used to be given up for that.
test('a day laid out again may take a fifth stop when the places are short ones', () => {
  const days = plan(town());
  const lost = new Set(slugs(days[1]));
  const short = [0, 1, 2, 3, 4].map((i) => place(`d-photo-${i}`, 37.56 + i * 0.001, 127.07, '9:00 AM – 9:00 PM', { body: 'Allow 50 minutes.' }));
  const rest = town(Object.fromEntries([...lost].map((s) => [s, held]))).filter((p) => !p.data.draft);
  const kept = new Set([...slugs(days[0]), ...slugs(days[2])]);
  const next = plan([...rest.filter((p) => kept.has(p.id)), ...short], days);
  assert.deepEqual([next[0].stops, next[2].stops], [days[0].stops, days[2].stops]);
  assert.equal(next[1].stops.length, 5, slugs(next[1]).join());
});

// Rome came out without the Colosseum, Kyoto without Fushimi Inari: whatever lay off the way.
test('a new plan has the best-known sights of the town, and a published one keeps its own', () => {
  // Every day opens with its house, which most people know; the museum of the first part is
  // then left out for a bar and a tower that stand nearer to one another.
  const known = (museum) => town(Object.fromEntries(town().map((p) => [p.id, (q) => ({ ...q, data: { ...q.data,
    place: { ...q.data.place, userRatingsTotal: q.id.endsWith('-house') ? 100000 : q.id === 'a-museum' ? museum : 400 } } })])));
  const before = plan(known(700));
  assert.equal(slotOf(before, 'a-museum'), undefined, 'not twice as well known as any stop');
  const days = plan(known(90000));
  assert.notEqual(slotOf(days, 'a-museum'), undefined);
  assert.notEqual(slotOf(days, 'a-house'), undefined, 'the least known one goes, not the best');
  assert.equal(days.flatMap((d) => d.stops).length, before.flatMap((d) => d.stops).length);
  assert.deepEqual([days[1].stops, days[2].stops], [before[1].stops, before[2].stops]);
  assert.deepEqual(wrongIn(known(90000), days), []);
  assert.deepEqual(plan(known(90000), before), before);
});

test('a place that is closed all week is neither a stop nor the plan for a wet day', () => {
  const shut = place('a-hall-museum', 37.501, 127.001, 'Closed', { title: 'City Museum' });
  const all = [...town(), ...['x', 'y', 'z'].map((k, i) => place(`${k}-gallery`, 37.5 + i * 0.05, 127.02 + i * 0.05, '10:00 AM – 6:00 PM', { title: 'Museum of Glass' }))];
  const days = plan([...all, shut]);
  assert.ok(!JSON.stringify(days).includes('a-hall-museum'));
  assert.deepEqual(plan([...all, shut], days), plan(all, days));
});

// Ten of the published cities stood at exactly twelve places: with one guide taken down for its
// photo, the page kept a hole in it until the twelfth came back.
test('the gate is for a new page: one the site has is mended below it', () => {
  const days = plan(town());
  const used = new Set(days.flatMap(slugs));
  const out = [...used].filter((s) => /tower|house/.test(s)).slice(0, 2).concat(town().map((p) => p.id).filter((s) => !used.has(s))).slice(0, 4);
  const posts = town(Object.fromEntries(out.map((s) => [s, held])));
  assert.equal(posts.filter((p) => !p.data.draft).length, 11);
  assert.equal(buildItinerary(posts, { days: 3 }).ok, false);
  const next = plan(posts, days);
  assert.ok(next.every((d) => d.stops.length >= 3));
  assert.deepEqual(wrongIn(posts, next), []);
});

test('a plan for another number of days is not one to keep', () => {
  assert.deepEqual(plan(town(), plan(town()).slice(0, 2)), plan(town()));
});

// ── when is a stop in the wrong part of the day? ────────────
const at = (post, slot) => ({ post, slot });
const museum = place('museum', 37.5, 127, '10:00 AM – 5:00 PM');
const house = place('house', 37.501, 127, '9:00 AM – 9:00 PM');
const tower = place('tower', 37.502, 127, '10:00 AM – 10:00 PM');
const bar = place('bar', 37.502, 127, '6:00 PM – 2:00 AM', { category: 'hidden-gem' });
const kitchen = place('kitchen', 37.501, 127, '11:00 AM – 9:00 PM', { category: 'restaurant' });
const park = place('River Park', 37.501, 127, null);

test('openInSlot: hours decide, and unknown hours decide nothing', () => {
  assert.equal(openInSlot(museum, 'morning'), true);
  assert.equal(openInSlot(museum, 'evening'), false);
  assert.equal(openInSlot(bar, 'lunch'), false);
  assert.equal(openInSlot(park, 'evening'), null);
  // Shut for the season, every day of the week: known, and never open. Lines nobody can read
  // are not the same thing.
  for (const slot of ['morning', 'lunch', 'afternoon', 'evening']) {
    assert.equal(openInSlot(place('garden', 37.5, 127, 'Closed'), slot), false, slot);
    assert.equal(openInSlot(place('garden', 37.5, 127, 'by appointment'), slot), null, slot);
  }
});

test('misplacedStops: a locked door, a dark park, a day that runs backwards', () => {
  const bad = (...stops) => misplacedStops(stops);
  assert.deepEqual(bad(at(house, 'morning'), at(kitchen, 'lunch'), at(museum, 'afternoon')), []);
  assert.deepEqual(bad(at(house, 'morning'), at(kitchen, 'lunch'), at(tower, 'afternoon'), at(museum, 'evening')), ['museum'], 'shut in the evening');
  assert.deepEqual(bad(at(house, 'morning'), at(kitchen, 'lunch'), at(tower, 'afternoon'), at(park, 'evening')), ['River Park'], 'a park after dark');
  assert.deepEqual(bad(at(museum, 'morning'), at(kitchen, 'lunch'), at(house, 'morning')), ['house'], 'a morning after lunch');
  assert.deepEqual(bad(at(bar, 'morning'), at(house, 'afternoon'), at(tower, 'afternoon')), ['bar'], 'a bar in the morning');
});

test('misplacedStops: nobody waits from lunch to the evening for a sight that is open all day', () => {
  assert.deepEqual(misplacedStops([at(museum, 'morning'), at(kitchen, 'lunch'), at(tower, 'evening')]), ['tower']);
  assert.deepEqual(misplacedStops([at(museum, 'morning'), at(kitchen, 'lunch'), at(bar, 'evening')]), [], 'a bar is worth the wait');
});

// ── a walk or a ride? ───────────────────────────────────────
// Real ids: what side of the water a place is on stands in data/itinerary-places.json.
const near = (id, i, body = '') => place(id, 13.744 + i * 0.002, 100.49, null, { body });

const PALACE = 'bangkok-the-grand-palace', ARUN = 'bangkok-wat-arun-ratchawararam-ratchawaramahawihan', TOURS = 'bangkok-hidden-bangkok-tours';

test('walkLeg: across the river is no walk, however near', () => {
  assert.equal(walkLeg(near(PALACE, 0), near(ARUN, 1)).transit, true);
  assert.equal(walkLeg(near(ARUN, 0), near(PALACE, 1)).transit, true);
});

test('walkLeg: a guide that mentions a ferry does not turn a walk on one side into a ride', () => {
  const leg = walkLeg(near(TOURS, 0), near(ARUN, 1, 'Take the ferry from Tha Tien pier.'));
  assert.equal(leg.transit, false);
  assert.ok(leg.minutes > 0);
  assert.equal(walkLeg(near('unjudged-a', 0), near('unjudged-b', 1, 'The old pier next door is a ruin.')).transit, false);
});

test('walkLeg: a place nobody has judged yet goes by what its guide says about the way there', () => {
  const isle = 'The island is reached by ferry.';
  assert.equal(walkLeg(near('unjudged-a', 0), near('unjudged-b', 1, isle)).transit, true);
  assert.equal(walkLeg(near('unjudged-b', 1, isle), near('unjudged-a', 0)).transit, true, 'the same way back');
  assert.equal(walkLeg(near('unjudged-b', 0, isle), near('unjudged-c', 1, isle)).transit, false, 'two places on one island');
});

// ── the judgements themselves ───────────────────────────────
test('data/itinerary-places.json: parts of the day only, never both good and bad, and lengths that can be read', () => {
  const file = fileURLToPath(new URL('../../data/itinerary-places.json', import.meta.url));
  const notes = JSON.parse(readFileSync(file, 'utf8'));
  const PARTS = ['morning', 'afternoon', 'evening'];
  assert.ok(Object.keys(notes).length > 600);
  for (const [slug, n] of Object.entries(notes)) {
    const best = n.best ?? [], bad = n.bad ?? [];
    assert.ok([...best, ...bad].every((p) => PARTS.includes(p)), slug);
    assert.ok(!best.some((p) => bad.includes(p)), slug);
    assert.ok(bad.length < 3, `${slug} suits no part of the day: say why in "out"`);
    assert.ok(Object.keys(n).every((k) => ['best', 'bad', 'stay', 'side', 'out'].includes(k)), slug);
    assert.ok(n.out === undefined || n.out.length > 10, `${slug}: "out" gives the reason`);
    if (n.stay) assert.ok(durations(n.stay).length, `${slug}: no length in "${n.stay}"`);
  }
});
