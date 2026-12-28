import test from 'node:test';
import assert from 'node:assert/strict';
import { HOURS, dayTurns, pickPlaces, showsWell } from './home-day.mjs';
import { weekRows } from './crowd-chart.mjs';
import { WEAR } from './day-scene.mjs';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const daily = (hours) => DAYS.map((d) => `${d}: ${hours}`);
const busy = { weekdayQuiet: [8, 9], weekdayBusy: [12, 13, 14, 15], weekendQuiet: [8, 9], weekendBusy: [11, 12, 13, 14, 15] };
const TODAY = new Date('2026-12-26T00:00:00Z');
const NARA = { rows: weekRows(busy, daily('8:00 AM – 9:00 PM')), lat: 34.685, lng: 135.843, timeZone: 'Asia/Tokyo', climate: { hi: 10, lo: 1, days: 6 }, backdrop: 'green' };
const VENICE = { rows: weekRows(busy, daily('8:00 AM – 7:00 PM')), lat: 45.434, lng: 12.34, timeZone: 'Europe/Rome', climate: { hi: 7, lo: 0, days: 14 }, backdrop: 'town' };
const BALI = { rows: weekRows(busy, daily('7:00 AM – 6:00 PM')), lat: -8.43, lng: 115.28, timeZone: 'Asia/Makassar', climate: { hi: 31, lo: 24, days: 18 }, backdrop: 'plain' };

test('only a place open every day with something to show takes a turn', () => {
  assert.ok(showsWell(NARA.rows));
  assert.ok(!showsWell([]));
  assert.ok(!showsWell(weekRows(busy, ['Monday: Closed', ...daily('8:00 AM – 9:00 PM').slice(1)])), 'shut on Mondays: no row for a reader on a Monday');
  assert.ok(!showsWell(weekRows({ ...busy, weekendBusy: [12] }, daily('8:00 AM – 9:00 PM'))), 'a weekend nearly without a crowd');
  assert.ok(!showsWell(weekRows({ ...busy, weekdayQuiet: [20, 21, 22], weekendQuiet: [20, 21, 22] }, daily('Open 24 hours'))), 'a park at ten at night is no hour to send anybody to');
});

test('without opening hours the forecast has to cover the whole picture, or its end would read as closing time', () => {
  const gate = { ...busy, weekdayQuiet: [7, 8], weekendBusy: [12, 13, 14, 20] };
  const rows = weekRows(gate, undefined);
  assert.deepEqual([rows[0].cells[0].h, rows[0].cells.at(-1).h], [7, 20]);
  assert.ok(showsWell(rows), 'enough hours, were they opening hours');
  assert.ok(!showsWell(rows, false));
  assert.ok(showsWell(weekRows({ ...gate, weekendBusy: [12, 13, 14, 22] }, undefined), false), 'Times Square: 7am to 10pm');
});

const POOL = ['JP', 'IT', 'US', 'EG', 'VN', 'ES', 'IN', 'TR'].flatMap((country, c) => [0, 1, 2, 3, 4, 5].map((i) => ({ id: `${country}-${i}`, country, reviews: 90000 - c * 1000 - i * 10 })));
test('five places in five countries, the reader\'s own neighbourhood first, others next week', () => {
  const weeks = [0, 1, 2, 3, 52].map((week) => pickPlaces(POOL, { week, near: ['KR', 'JP', 'VN'] }));
  for (const five of weeks) {
    assert.equal(five.length, 5);
    assert.equal(new Set(five.map((p) => p.country)).size, 5);
    assert.equal(five[0].country, 'JP', 'South Korea has none, Japan is next');
    assert.ok(five.every((p) => Number(p.id.split('-')[1]) < 4), 'never the fifth-best-known place');
  }
  assert.notEqual(weeks[0][0].id, weeks[1][0].id);
  assert.ok(weeks[1].filter((p) => weeks[0].some((q) => q.id === p.id)).length === 0, 'nothing from last week');
  assert.deepEqual(pickPlaces(POOL, { week: 3, near: ['JP'] }), pickPlaces([...POOL].reverse(), { week: 3, near: ['JP'] }), 'the order of the files does not matter');
});

test('a small pool still makes a list, without anybody twice', () => {
  const two = pickPlaces(POOL.slice(0, 7), { week: 9 });
  assert.deepEqual(two.map((p) => p.country), ['JP', 'IT']);
  assert.deepEqual(pickPlaces([], { week: 1 }), []);
});

test('all turns share one crowd of spots; each brings its own clothes, sky and forecast', () => {
  const { scene, turns } = dayTurns([NARA, VENICE, BALI], { today: TODAY });
  assert.equal(scene.hours, HOURS);
  assert.equal(turns.length, 3);
  for (const [k, t] of turns.entries()) {
    assert.equal(t.who.length, scene.figures.length);
    assert.equal(t.sky.length, 16);
    assert.ok(t.rows.every((r) => r.length === 16));
    // Everybody the forecast calls for is there, and dressed for the place.
    const wear = WEAR[['cold', 'cold', 'hot'][k]];
    const all = [...wear.grown, ...wear.kids, ...wear.umbrella];
    scene.figures.forEach((f, i) => {
      const needed = t.rows.some((r) => f.j < { c: 0, q: t.people[0], m: t.people[1], b: t.people[2] }[r[f.i]]);
      assert.equal(needed, t.who[i] !== '-', `place ${k}, hour ${HOURS[f.i]}, person ${f.j}`);
      if (needed) assert.ok(all.includes(t.who[i]), t.who[i]);
    });
  }
  assert.deepEqual(turns.map((t) => t.set), ['green', 'town', 'plain']);
  // Bali is still light at six in the evening, Venice has been dark for an hour.
  assert.equal(turns[2].night[11], '0');
  assert.equal(turns[1].night[11], '1');
  // The page starts as the first place: what only another place needs is off.
  assert.ok(scene.windows.length > 0 && scene.lamps.length > 0);
  for (const s of scene.stars) assert.equal(s.off, turns[0].dark[s.i] !== '1');
  for (const l of scene.lamps) assert.equal(l.off, turns[0].night[l.i] !== '1');
});

test('every photo in the editor\'s row is cut to size and belongs to the guide it opens', () => {
  const root = new URL('../../', import.meta.url);
  const row = JSON.parse(readFileSync(new URL('data/editor-row.json', root), 'utf8'));
  assert.ok(row.length >= 5);
  for (const { post, photo } of row) {
    assert.ok(photo.startsWith(`${post}-`), photo);
    assert.ok(existsSync(new URL(`src/content/posts/${post}.md`, root)), post);
    assert.ok(existsSync(new URL(`public/editor-photos/${photo}.jpg`, root)), photo);
    assert.ok(existsSync(new URL(`public/editor-photos/row/${photo}.webp`, root)), `node scripts/build-editor-row.mjs was not run for ${photo}`);
  }
  assert.equal(readdirSync(new URL('public/editor-photos/row/', root)).length, row.length, 'a copy nobody shows');
});
