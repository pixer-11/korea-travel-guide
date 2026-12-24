import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pausedRegionCheck } from './paused-regions.mjs';
import { buildRotatedQueue } from '../generate.mjs';

const { countries } = JSON.parse(readFileSync('data/countries.json', 'utf8'));
const { targets } = JSON.parse(readFileSync('data/targets.json', 'utf8'));
const PILOT = ['Matsuyama', 'Takamatsu', 'Naoshima', 'Teshima', 'Okayama', 'Kurashiki', 'Sapa'];
// Listed for its one guide (the Danzanravjaa Museum), not to be filled up: a
// small Gobi railway town, paused the day it was added (2026-12-24).
const PAUSED = [...PILOT, 'Sainshand'];
const inPilot = (t) => PAUSED.includes(t.region);
const active = countries.filter((c) => c.active);
const without = active.map(({ pausedRegions, ...c }) => c);

test('a paused city must still be one of its country\'s regions, or the name does nothing', () => {
  for (const c of countries) for (const r of c.pausedRegions ?? []) assert.ok(c.regions.includes(r), `${c.name}: ${r}`);
});

test('the pilot cities queue no place guide, from targets or from templates', () => {
  // The control: the same data without pausedRegions does queue them, both ways.
  const before = buildRotatedQueue(targets, new Set(), without).filter(inPilot);
  assert.ok(before.some((t) => t.curated), 'no curated pilot target left to pause: the test proves nothing');
  assert.ok(before.some((t) => !t.curated), 'no template target either');
  assert.deepEqual(buildRotatedQueue(targets, new Set(), active).filter(inPilot), []);
});

test('a hand-dispatched CITY run on a paused city writes nothing; on another city it still runs', () => {
  for (const city of PAUSED) assert.deepEqual(buildRotatedQueue(targets, new Set(), active, [], { onlyRegion: city }), [], city);
  assert.ok(buildRotatedQueue(targets, new Set(), active, [], { onlyRegion: 'Kyoto' }).length > 0);
});

test('nothing else leaves the queue', () => {
  const key = (t) => `${t.country}|${t.region}|${t.query}`;
  const kept = new Set(buildRotatedQueue(targets, new Set(), active).map(key));
  const lost = buildRotatedQueue(targets, new Set(), without).filter((t) => !inPilot(t) && !kept.has(key(t)));
  assert.deepEqual(lost.map(key), []);
});

test('a seasonal event in a paused city is still queued', () => {
  const event = { country: 'Japan', region: 'Matsuyama', query: 'Matsuyama Spring Festival', category: 'event', topic: 'Matsuyama Spring Festival', months: [4] };
  assert.ok(buildRotatedQueue([], new Set(), active, [event]).some((t) => t.query === event.query));
});

test('the check reads the country with the city', () => {
  const paused = pausedRegionCheck([{ name: 'Japan', pausedRegions: ['Okayama'] }, { name: 'Vietnam' }]);
  assert.equal(paused('Japan', ' okayama '), true);
  assert.equal(paused('Japan', 'Kyoto'), false);
  const vn = pausedRegionCheck([{ name: 'Vietnam', pausedRegions: ['Sapa'] }]);
  for (const same of ['Sa Pa', 'SaPa', 'Sa Pả']) assert.equal(vn('Vietnam', same), true, same);
  assert.equal(vn('Vietnam', 'Sa Dec'), false);
  assert.equal(paused('Vietnam', 'Okayama'), false);
  assert.equal(paused('Japan', undefined), false);
  assert.equal(pausedRegionCheck(undefined)('Japan', 'Okayama'), false);
});

// discover-events runs on import, so its plan is checked in the source.
test('the web-search lane asks before it writes a place, and only a place', () => {
  const src = readFileSync('scripts/discover-events.mjs', 'utf8');
  const plan = src.slice(src.indexOf('function planDiscovered('), src.indexOf('async function writeDiscovered('));
  assert.match(plan, /if \(kind !== 'event' && pausedRegionCheck\(ctx\.countries\)\(country, item\.city\)\) \{\s*log\([^\n]*\);\s*return null;\s*\}/);
});
