import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { axisHours, backdropFor, contrast, dayScene, dressFor, firstHour, INK, landAt, lightInk, peoplePer, sunElevation, WEAR, zoneOffset } from './day-scene.mjs';
import { folkSvg } from '../../scripts/build-folk.mjs';

const row = (levels) => ({ cells: Object.entries(levels).map(([h, level]) => ({ h: Number(h), level })), days: ['Monday'], quiet: [], come: [], busy: [] });
const open = (from, to, level = 'mid') => row(Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, level])));
const DEC = new Date('2026-12-26T00:00:00Z');
const NARA = { lat: 34.685, lng: 135.843, timeZone: 'Asia/Tokyo' };

test('the sun: Tokyo at Christmas, London in June, Sydney the other way round', () => {
  const at = (lat, lng, day, h, off) => sunElevation(lat, lng, day, h, off);
  // Published: Tokyo 2026-12-15 sunrise 6:42, sunset 16:29; noon height about 31°.
  assert.ok(at(35.68, 139.77, '2026-12-15', 6.4, 9) < 0 && at(35.68, 139.77, '2026-12-15', 7, 9) > 0);
  assert.ok(at(35.68, 139.77, '2026-12-15', 16.2, 9) > 0 && at(35.68, 139.77, '2026-12-15', 16.8, 9) < 0);
  assert.ok(Math.abs(at(35.68, 139.77, '2026-12-15', 11.6, 9) - 31) < 1);
  // London 2026-06-15: sunrise 4:43, sunset 21:19 (summer time).
  assert.ok(at(51.5, -0.12, '2026-06-15', 21, 1) > 0 && at(51.5, -0.12, '2026-06-15', 21.6, 1) < 0);
  assert.ok(at(-33.87, 151.2, '2026-12-15', 19.5, 11) > 0, 'Sydney is still light at half past seven in December');
});

test('zone offsets carry half hours and daylight saving', () => {
  assert.equal(zoneOffset('Asia/Kolkata', DEC), 5.5);
  assert.equal(zoneOffset('Europe/London', new Date('2026-06-15T12:00:00Z')), 1);
  assert.equal(zoneOffset('Europe/London', DEC), 0);
  assert.equal(zoneOffset('Australia/Adelaide', DEC), 10.5);
});

test('every number under the picture can be read, whatever the hour', () => {
  for (let e = -90; e <= 90; e += 0.05) {
    const ground = landAt(e);
    const ink = lightInk(ground) ? INK.light : INK.dark;
    assert.ok(contrast(ink, ground) >= 4.5, `${e}°: ${ink} on ${ground} is ${contrast(ink, ground).toFixed(2)}`);
  }
});

test('one axis for all rows, in the order of the venue\'s day', () => {
  assert.deepEqual(axisHours([open(10, 18), open(9, 20)]), [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  // A bar: 6pm to 2am reads left to right.
  assert.deepEqual(axisHours([row({ 18: 'mid', 19: 'mid', 20: 'busy', 21: 'busy', 22: 'busy', 23: 'mid', 0: 'mid', 1: 'mid' })]), [18, 19, 20, 21, 22, 23, 0, 1]);
  // Four hours of opening still make a picture, with the shut hours around them.
  const short = axisHours([open(10, 14)]);
  assert.equal(short.length, 8);
  assert.ok([10, 11, 12, 13].every((h) => short.includes(h)));
  // Never closes: 7am–10pm, plus the hours the forecast speaks of.
  const all = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, 'mid']));
  assert.deepEqual(axisHours([row(all)]), Array.from({ length: 16 }, (_, i) => i + 7));
  assert.equal(axisHours([row({ ...all, 6: 'quiet' })])[0], 6);
});

test('the people are the forecast: level by level, row by row, and nobody at a shut hour', () => {
  const weekday = row({ 9: 'quiet', 10: 'mid', 11: 'busy', 12: 'closed', 13: 'mid', 14: 'mid', 15: 'mid', 16: 'mid' });
  const weekend = row({ 9: 'mid', 10: 'busy', 11: 'busy', 12: 'busy', 13: 'busy', 14: 'mid', 15: 'mid', 16: 'quiet' });
  const s = dayScene({ rows: [weekday, weekend], ...NARA, today: DEC, seed: 'nara' });
  const standing = (r, i) => s.figures.filter((f) => f.i === i && f.j < s.people[s.levels[r][i]]).length;
  const want = peoplePer(8);
  weekday.cells.forEach((c, i) => assert.equal(standing(0, i), want[c.level], `weekday ${c.h}`));
  weekend.cells.forEach((c, i) => assert.equal(standing(1, i), want[c.level], `weekend ${c.h}`));
  assert.equal(standing(0, 3), 0);
  assert.ok(want.quiet < want.mid && want.mid < want.busy);
  for (const n of [8, 16, 20]) { const p = peoplePer(n); assert.ok(p.quiet < p.mid && p.mid < p.busy, `${n} columns`); }
});

test('the same place is drawn the same way every day of a month', () => {
  const o = { rows: [open(9, 18, 'busy')], ...NARA, seed: 'nara' };
  assert.deepEqual(dayScene({ ...o, today: new Date('2026-12-01T00:00:00Z') }), dayScene({ ...o, today: new Date('2026-12-31T00:00:00Z') }));
  assert.notDeepEqual(dayScene({ ...o, today: DEC }).sky, dayScene({ ...o, today: new Date('2026-06-10T00:00:00Z') }).sky);
});

test('clothes follow the city\'s month; without one nobody is dressed for a season', () => {
  assert.deepEqual(dressFor({ hi: 8, lo: 0, days: 3 }), { feel: 'cold', wet: false });
  assert.deepEqual(dressFor({ hi: 32, lo: 24, days: 20 }), { feel: 'hot', wet: true });
  assert.deepEqual(dressFor(null), { feel: 'mild', wet: false });
  assert.deepEqual(dressFor({ hi: null, lo: 3 }), { feel: 'mild', wet: false });
  const ids = (o) => new Set(dayScene({ rows: [open(9, 18, 'busy')], ...NARA, today: DEC, seed: 'x', ...o }).figures.map((f) => f.id));
  const some = (set, list) => list.some((k) => set.has(k));
  assert.ok(!some(ids({ climate: { hi: 32, lo: 24, days: 2 } }), [...WEAR.cold.umbrella, 'p', 'y', 't', 'u']), 'no woolly hats in the heat');
  assert.ok(some(ids({ climate: { hi: 32, lo: 24, days: 20 } }), WEAR.hot.umbrella));
  assert.ok(!some(ids({}), WEAR.mild.umbrella), 'no umbrella without a rain figure');
});

test('no coordinates or zone: a plain day, no sun, no night, and the picture says so', () => {
  const s = dayScene({ rows: [open(9, 24)], today: DEC, seed: 'x' });
  assert.equal(s.sun, false);
  assert.equal(new Set(s.sky).size, 1);
  assert.ok(!s.night.some(Boolean) && !s.stars.length && !s.lamps.length);
  assert.equal(dayScene({ rows: [open(9, 24)], today: DEC, seed: 'x', lat: 1, lng: 2, timeZone: null }).sun, false);
});

test('a setting is drawn only for places we know are there', () => {
  assert.equal(backdropFor({ category: 'attraction', tags: ['nara', 'park'] }), 'green');
  assert.equal(backdropFor({ category: 'hidden-gem', tags: ['bali', 'hidden gem'], name: 'Tibumana Waterfall' }), 'green');
  assert.equal(backdropFor({ category: 'attraction', tags: ['paris', 'museum'], name: 'Musée du Parc' }), 'town');
  assert.equal(backdropFor({ category: 'restaurant', tags: [], name: 'Garden Café' }), 'town');
  assert.equal(backdropFor({ category: 'attraction', tags: ['giza', 'Great Pyramid of Giza'], name: 'Great Pyramid of Giza' }), 'plain');
  assert.equal(backdropFor({ category: 'attraction' }), 'plain');
});

test('the first hour shown: best quiet, else busiest, else the first open one', () => {
  const hours = [9, 10, 11, 12];
  assert.equal(firstHour({ come: [10], quiet: [10], busy: [12] }, hours, ['mid', 'quiet', 'mid', 'busy']), 1);
  assert.equal(firstHour({ come: [], quiet: [], busy: [12] }, hours, ['mid', 'mid', 'mid', 'busy']), 3);
  assert.equal(firstHour({ come: [], quiet: [], busy: [] }, hours, ['closed', 'mid', 'mid', 'mid']), 1);
});

test('every figure that may stand there is drawn, and the file is what the script draws', () => {
  const file = readFileSync(new URL('../assets/folk.svg', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(file, folkSvg(), 'run node scripts/build-folk.mjs');
  for (const [feel, w] of Object.entries(WEAR)) {
    for (const id of [...w.grown, ...w.kids, ...w.umbrella]) assert.ok(file.includes(`<symbol id="${id}" `), `${feel}: no figure "${id}"`);
  }
});
