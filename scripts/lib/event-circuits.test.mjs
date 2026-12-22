// lib/event-circuits — the circuit lane and China's own borders (12-01).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { searchedApart, apartSentence, calendarCandidates, routeCircuits, circuitLead, CIRCUITS } from './event-circuits.mjs';

const ACTIVE = ['China', 'Hong Kong', 'Macau', 'Taiwan', 'United Kingdom', 'Malaysia'];

test("China's search leaves out the territories searched on their own — only the active ones", () => {
  assert.deepEqual(searchedApart('China', ACTIVE), ['Hong Kong', 'Macau', 'Taiwan']);
  assert.deepEqual(searchedApart('China', ['China', 'Hong Kong']), ['Hong Kong']);
  assert.deepEqual(searchedApart('Japan', ACTIVE), []);
  assert.match(apartSentence('China', ACTIVE), /^Only events held in China itself: Hong Kong, Macau, Taiwan are searched separately/);
  assert.match(apartSentence('China', ['China', 'Macau']), /Macau is searched separately/);
  assert.equal(apartSentence('Japan', ACTIVE), '');
  assert.equal(apartSentence('China', ['China']), '', 'nothing to leave out when no territory has its own search');
});

test('circuit finds go to their own country, ahead of its own finds, marked; unknown countries are dropped', () => {
  const lists = new Map([['China', [{ name: 'Own A' }]], ['United Kingdom', []], ['Malaysia', [{ name: 'Own M' }]]]);
  const logs = [];
  const n = routeCircuits([
    { name: 'BWF Malaysia Open', city: 'Kuala Lumpur', country: 'Malaysia' },
    { name: 'The Masters (snooker)', city: 'London', country: 'United Kingdom' },
    { name: 'Qatar Masters', city: 'Doha', country: 'Qatar' },
    { name: 'No country', city: 'X' },
    { name: 'WTT Champions Chongqing', city: 'Chongqing', country: 'China' },
    { name: 'China Open (snooker)', city: 'Beijing', country: 'China' },
  ], lists, (l) => logs.push(l));
  assert.equal(n, 4);
  assert.deepEqual(lists.get('China').map((x) => x.name), ['WTT Champions Chongqing', 'China Open (snooker)', 'Own A'], 'in found order, before the country’s own');
  assert.deepEqual(lists.get('Malaysia').map((x) => x.name), ['BWF Malaysia Open', 'Own M']);
  assert.equal(lists.get('United Kingdom')[0].circuit, true);
  assert.equal(lists.get('United Kingdom')[0].country, undefined, 'the routing field does not travel on');
  assert.equal(lists.get('China')[2].circuit, undefined, 'own finds stay unmarked');
  assert.equal(logs.length, 2);
  assert.equal(routeCircuits(null, lists), 0);
});

test('the lead names every circuit and every active country', () => {
  const lead = circuitLead(ACTIVE);
  for (const c of CIRCUITS) assert.ok(lead.includes(c), c);
  assert.ok(lead.includes(ACTIVE.join(', ')));
  assert.match(lead, /spelled exactly as in that list/);
});

test('discovery wires the lane: own search, apart sentence, separate cap in all three passes', () => {
  const src = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /apartSentence\(country, activeNames\) \+\s*eventRules\(MAX_CANDIDATES\)/);
  assert.match(src, /eventRules\(MAX_CIRCUIT_CANDIDATES, `"country":/);
  assert.match(src, /const circuitsOn = CIRCUIT_PER_RUN > 0 && !only;/);
  assert.match(src, /routeCircuits\(\[\.\.\.known, \.\.\.found\], lists, console\.log\)/);
  // each pass takes a slot before planning, and the old per-country break is gone
  assert.equal((src.match(/const s = slot\(item, /g) || []).length, 3);
  assert.doesNotMatch(src, /if \(n >= EVENTS_PER_COUNTRY(?: \+ VERIFY_SPARE)?\) break;/);
  assert.doesNotMatch(src, /if \(ev >= EVENTS_PER_COUNTRY\) break;/);
  assert.match(src, /slot\(item, n, EVENTS_PER_COUNTRY \+ VERIFY_SPARE, 'verify', CIRCUIT_PER_RUN \+ CIRCUIT_VERIFY_SPARE\)/);
  // the verify probe does NOT drop a country's copy of a circuit find (review, 12-01)
  assert.doesNotMatch(src, /probe\.existing\.add\(/);
});

test('a circuit find past the circuit cap falls back to its country slots (review, 12-01)', () => {
  const src = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');
  const def = /const slot = \(item, used, cap, pass, circuitCap = CIRCUIT_PER_RUN\) =>\s*([^;]+);/.exec(src);
  assert.ok(def, 'slot() definition');
  const circuitTaken = { real: 0 };
  // eslint-disable-next-line no-new-func
  const slot = new Function('circuitTaken', 'CIRCUIT_PER_RUN', `return (item, used, cap, pass, circuitCap = CIRCUIT_PER_RUN) => ${def[1]};`)(circuitTaken, 2);
  const c = { circuit: true }, own = {};
  assert.equal(slot(c, 0, 4, 'real'), 'circuit');
  circuitTaken.real = 2;
  assert.equal(slot(c, 0, 4, 'real'), 'country', 'circuit cap full → country slot');
  assert.equal(slot(c, 4, 4, 'real'), null, 'both full');
  assert.equal(slot(own, 3, 4, 'real'), 'country');
  assert.equal(slot(own, 4, 4, 'real'), null);
});

test('the calendar offers what starts inside the window, soonest first, and nothing else', () => {
  const cal = [
    { name: 'Later', country: 'China', city: 'Beijing', startDate: '2027-04-21', endDate: '2027-05-02', source: 'https://x.org' },
    { name: 'B', country: 'China', city: 'Chongqing', startDate: '2027-03-09', endDate: '2027-03-14', source: 'https://x.org' },
    { name: 'A', country: 'Japan', city: 'Tokyo', startDate: '2027-03-07', endDate: '2027-03-07', source: 'https://x.org' },
    { name: 'Past', country: 'Japan', city: 'Tokyo', startDate: '2026-12-01', endDate: '2026-12-01', source: 'https://x.org' },
  ];
  const got = calendarCandidates(cal, '2026-12-22');
  assert.deepEqual(got.map((e) => e.name), ['A', 'B']);
  assert.equal(got[0].category, 'event');
  assert.equal(got[0].organizerUrl, undefined); // the page the dates came from is not the organiser's site
  assert.equal(got[0].source, undefined);
  assert.equal(got[0].recurring, false);
  assert.equal(calendarCandidates(undefined, '2026-12-22').length, 0);
});
test('every calendar row names an active country and carries dates and an official address', () => {
  const rows = JSON.parse(readFileSync(new URL('../../data/circuit-calendar.json', import.meta.url), 'utf8'));
  const active = new Set(JSON.parse(readFileSync(new URL('../../data/countries.json', import.meta.url), 'utf8')).countries.filter((c) => c.active).map((c) => c.name));
  for (const e of rows) {
    assert.ok(active.has(e.country), `${e.name}: ${e.country}`);
    assert.match(e.startDate, /^\d{4}-\d{2}-\d{2}$/); assert.ok(e.endDate >= e.startDate, e.name);
    assert.match(e.source, /^https:\/\//); assert.ok(e.city, e.name); assert.equal(typeof e.recurring, 'boolean', e.name);
  }
});

// A calendar row takes over last year's guide only when city + name make that
// guide's slug (discover-events planDiscovered). "Hong Kong Open 2027" would
// have been written as a second guide beside "Hong Kong Open".
test('a calendar row whose event already has a guide is named so that it refreshes that guide', async () => {
  const { readdirSync } = await import('node:fs');
  const { slugify } = await import('./slugify.mjs');
  const have = new Set(readdirSync(new URL('../../src/content/posts/', import.meta.url)).map((f) => f.replace(/\.md$/, '')));
  const rows = JSON.parse(readFileSync(new URL('../../data/circuit-calendar.json', import.meta.url), 'utf8'));
  const wrong = rows.filter((e) => {
    const bare = slugify(`${e.city}-${e.name.replace(/\b20\d\d\b/g, '')}`);
    return have.has(bare) && slugify(`${e.city}-${e.name}`) !== bare;
  }).map((e) => e.name);
  assert.deepEqual(wrong, []);
  for (const s of ['hong-kong-hong-kong-open-badminton', 'ho-chi-minh-city-vietnam-open-badminton']) {
    assert.ok(have.has(s) && rows.some((e) => slugify(`${e.city}-${e.name}`) === s), s);
  }
});
