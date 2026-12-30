// node --test src/lib/route-map.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { labelSpots, labelWide, legCurve, placeStops, routeFrame, routeHolds, ROUTE_H } from './route-map.mjs';

const day = [{ lat: 37.57, lng: 126.99 }, { lat: 37.574, lng: 126.98 }, { lat: 37.5742, lng: 126.9801 }, { lat: 37.561, lng: 127.0 }];

test('a frame holds its own day, and lets go of a stop across town', () => {
  const f = routeFrame(day);
  assert.ok(routeHolds(f, day));
  assert.equal(routeHolds(f, [...day, { lat: 37.7, lng: 127.2 }]), false);
  assert.equal(routeFrame(day.slice(0, 1)), null);
  assert.equal(routeHolds(f, []), false);
});

test('numbers never cover each other and stay on the sheet', () => {
  const at = placeStops(routeFrame(day), day);
  for (let i = 0; i < at.length; i++) {
    assert.ok(at[i].x > 30 && at[i].x < 970 && at[i].y > 30 && at[i].y <= ROUTE_H - 155);
    for (let j = i + 1; j < at.length; j++) assert.ok(Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) > 84, `${i} ${j}`);
  }
});

test('photo pins, bigger than a number, keep the wider gap they ask for', () => {
  const at = placeStops(routeFrame(day), day, { gap: 138, edge: 78 });
  for (let i = 0; i < at.length; i++) {
    assert.ok(at[i].x >= 78 && at[i].x <= 922 && at[i].y >= 78);
    for (let j = i + 1; j < at.length; j++) assert.ok(Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) > 130, `${i} ${j}`);
  }
});

test('a stop lifted off the credit line still leaves room for its neighbour', () => {
  const f = { lat: 50.83136, lng: -0.14175, km: 4.19, h: 700 }; // Brighton, day 3
  const at = placeStops(f, [{ lat: 50.8223, lng: -0.1377 }, { lat: 50.8263, lng: -0.1387 }]);
  assert.ok(Math.hypot(at[0].x - at[1].x, at[0].y - at[1].y) > 84);
});

test('walking times keep clear of the numbers and of each other, or stay away', () => {
  const pins = [{ x: 560, y: 350 }, { x: 130, y: 200 }, { x: 430, y: 500 }, { x: 870, y: 480 }]; // Seoul, day 1: two labels met
  const spots = labelSpots(pins.slice(1).map((b, i) => legCurve(pins[i], b)), pins, ['22분', '22분', '22분']).filter(Boolean);
  assert.ok(spots.length >= 2);
  for (const [i, s] of spots.entries()) for (const q of spots.slice(i + 1)) assert.ok(Math.abs(s.x - q.x) > 128 || Math.abs(s.y - q.y) > 78);
  const close = [{ x: 400, y: 300 }, { x: 495, y: 300 }];
  assert.deepEqual(labelSpots([legCurve(close[0], close[1])], close, ['22분']), [null]);
});

test('the longest walking time, "20 min" or "20分钟", has room beside the numbers too', () => {
  const px = 1000 / 310; // on a 360px phone; a number is 28px wide, a label 21.5px high
  const days = [[[419, 488], [806, 436], [899, 444], [130, 212]], [[317, 112], [633, 293], [683, 382], [781, 545], [560, 545]], [[302, 111], [580, 159], [639, 385], [698, 458], [549, 545]]]; // Brighton 1, Buenos Aires 1, Macau 3
  for (const text of ['20 min', '20분', '20分', '20分钟']) {
    let shown = 0;
    for (const day of days) {
      const pins = day.map(([x, y]) => ({ x, y }));
      const spots = labelSpots(pins.slice(1).map((b, i) => legCurve(pins[i], b)), pins, pins.slice(1).map(() => text)).filter(Boolean);
      shown += spots.length;
      const wide = labelWide(text);
      for (const s of spots) for (const q of pins) assert.ok(Math.abs(s.x - q.x) >= wide / 2 + 14 * px || Math.abs(s.y - q.y) >= (21.5 / 2 + 14) * px, `${text} on a number`);
      for (const [i, s] of spots.entries()) for (const q of spots.slice(i + 1)) assert.ok(Math.abs(s.x - q.x) >= wide || Math.abs(s.y - q.y) >= 21.5 * px, `${text} on another`);
    }
    assert.ok(shown >= 3, `${text}: only ${shown} shown`);
  }
});

test('every drawing on file has its picture, and every picture its entry', () => {
  const root = new URL('../../', import.meta.url);
  const meta = JSON.parse(readFileSync(new URL('data/route-maps.json', root), 'utf8'));
  assert.ok(Object.keys(meta).length >= 100);
  for (const k of Object.keys(meta)) if (meta[k].v) assert.ok(existsSync(new URL(`public/route-maps/${k}.svg`, root)), k);
  for (const f of readdirSync(new URL('public/route-maps/', root))) assert.ok(meta[f.slice(0, -4)], f);
});
