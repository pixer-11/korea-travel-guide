// City page maps (2026-12-23): the frame, the pins, the drawing, and the files in the repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chooseFrame, frameHolds, mapPlaces, placePins, project, scaleBar, MAX_KM, MIN_PINS, VIEW_W, VIEW_H } from '../src/lib/city-map.mjs';
import { clipLine, clipRing, draw, drawToFit, join, levelFor, readMeta, roadClasses, tilesOf, MAX_BYTES, OUT, COLORS } from './build-city-maps.mjs';
import { findEntry, readDirectory, readTile, tileId } from './lib/pmtiles.mjs';

const post = (id, lat, lng, o = {}) => ({ id, data: { country: 'Vietnam', category: 'attraction', draft: false, place: { lat, lng }, ...o } });
const near = (n, step = 0.004) => Array.from({ length: n }, (_, i) => post(`p${i}`, 21.03 + (i % 3) * step, 105.85 + Math.floor(i / 3) * step));

test('events, drafts and guides without a position are not places on the map', () => {
  const posts = [post('a', 21, 105), post('b', 21, 105, { category: 'event' }), post('c', 21, 105, { draft: true }), post('d', 21, 105, { place: { name: 'x' } }), post('e', 21, 105, { place: undefined })];
  assert.deepEqual(mapPlaces(posts).map((p) => p.id), ['a']);
});

test('mainland China moves off GCJ-02, Hong Kong stays put', () => {
  const [cn] = mapPlaces([post('x', 39.9, 116.39, { country: 'China' })]);
  assert.ok(Math.abs(cn.lng - 116.39) > 0.004);
  const [hk] = mapPlaces([post('y', 22.3, 114.17, { country: 'Hong Kong' })]);
  assert.equal(hk.lng, 114.17);
});

test('four places or a region of day trips get no map; five close ones do', () => {
  assert.equal(chooseFrame(mapPlaces(near(MIN_PINS - 1))), null);
  assert.ok(chooseFrame(mapPlaces(near(MIN_PINS))));
  assert.equal(chooseFrame(mapPlaces(near(6, 0.4))), null);
});

test('one knot of places and a dot far off is not a map', () => {
  const knot = [0, 1, 2, 3].map((i) => post(`k${i}`, 21.03 + i / 5000, 105.85));
  assert.equal(chooseFrame(mapPlaces([...knot, post('far', 21.2, 105.95)])), null);
  assert.ok(chooseFrame(mapPlaces([...knot, post('far', 21.2, 105.95), post('mid', 21.1, 105.86)])));
});

test('one faraway place does not stretch the frame, and is named by direction', () => {
  const places = mapPlaces([...near(8), post('far', 21.03, 105.55)]);
  const f = chooseFrame(places);
  assert.ok(f.km < 5 && f.km <= MAX_KM);
  assert.ok(frameHolds(f, places));
  const pins = placePins(f, places);
  const far = pins.find((p) => p.id === 'far');
  assert.equal(far.dir, 6); // west
  assert.ok(far.away > 25 && far.away < 40);
  assert.equal(pins.filter((p) => p.dir != null).length, 1);
  // a wrong coordinate in another country is not a direction
  assert.ok(!placePins(f, mapPlaces([...near(8), post('oops', 10, 106)])).some((p) => p.id === 'oops'));
});

test('a drawing is outgrown when most guides sit outside it', () => {
  const f = chooseFrame(mapPlaces(near(6)));
  assert.equal(frameHolds(f, mapPlaces([...near(6), ...Array.from({ length: 6 }, (_, i) => post(`n${i}`, 21.3, 105.6 + i / 100))])), false);
});

test('pins never cover each other and stay on the sheet, even five on one spot', () => {
  const pins = placePins(chooseFrame(mapPlaces(near(9))), mapPlaces([...near(9), ...Array.from({ length: 5 }, (_, i) => post(`s${i}`, 21.034, 105.854))]));
  for (const a of pins) {
    assert.ok(a.x > 0 && a.x < VIEW_W && a.y > 0 && a.y < VIEW_H);
    for (const b of pins) if (a.n < b.n) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 74, `${a.id}/${b.id}`);
  }
  assert.deepEqual(pins.map((p) => p.n), pins.map((_, i) => i + 1));
});

test('a pin pushed back from the edge makes room for its neighbour, clear of the credit line', () => {
  const f = { lat: 21, lng: 105, km: 10 };
  const at = (id, x, y) => post(id, 21 - (y - VIEW_H / 2) / 100 / 110.574, 105 + (x - VIEW_W / 2) / 100 / (111.32 * Math.cos((21 * Math.PI) / 180)));
  const [a, b] = placePins(f, mapPlaces([at('a', 1, 500), at('b', 82, 500)]));
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 74);
  const [c] = placePins(f, mapPlaces([at('c', 950, 1080)]));
  assert.ok(c.y <= VIEW_H - 120 && c.moved);
});

test('a sixth place just too far does not cost five their map', () => {
  const row = (kms) => mapPlaces(kms.map((km, i) => post(`r${i}`, 0, 100 + km / 111.32)));
  assert.ok(chooseFrame(row([0, 6, 12, 18, 24])));
  assert.ok(chooseFrame(row([0, 6, 12, 18, 24, 34])));
});

test('north is up, east is right, and the scale bar measures the same map', () => {
  const f = { lat: 60, lng: 10, km: 10 };
  const c = project(f, 60, 10);
  assert.ok(project(f, 60.01, 10).y < c.y && project(f, 60, 10.01).x > c.x);
  assert.ok(Math.abs(project(f, 60 + 1 / 110.574, 10).y - (c.y - 100)) < 0.01); // 1 km = a tenth of 10 km
  assert.deepEqual(scaleBar(f), { km: 3, pct: 30 });
});

// ── reading the planet file ───────────────────────────────────────────────
test('tile numbers follow the PMTiles curve', () => {
  // the examples in the PMTiles v3 specification
  assert.deepEqual([[0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0], [2, 0, 0]].map((t) => tileId(...t)), [0, 1, 2, 3, 4, 5]);
  assert.equal(tileId(12, 3423, 1763), 19078479);
});

test('a directory finds its tile, a repeated one, a leaf, and says none for a gap', () => {
  // three entries: ids 5, 7 (run 2), 20 (leaf); offsets 0, following, 9
  const dir = readDirectory(Uint8Array.from([3, 5, 2, 13, 1, 2, 0, 10, 20, 30, 1, 0, 10]));
  assert.deepEqual(dir, [{ id: 5, run: 1, len: 10, off: 0 }, { id: 7, run: 2, len: 20, off: 10 }, { id: 20, run: 0, len: 30, off: 9 }]);
  assert.equal(findEntry(dir, 8).id, 7);
  assert.equal(findEntry(dir, 9), null);
  assert.equal(findEntry(dir, 6), null);
  assert.equal(findEntry(dir, 4), null);
  assert.equal(findEntry(dir, 900).id, 20);
});

test('a tile gives back its layer, tags and line', () => {
  const field = (n, bytes) => [(n << 3) | 2, bytes.length, ...bytes];
  const text = (t) => [...Buffer.from(t)];
  const layer = [
    ...field(1, text('roads')),
    ...field(2, [...field(2, [0, 0, 1, 1]), 0x18, 2, ...field(4, [9, 50, 34, 18, 0, 16, 16, 0])]),
    ...field(3, text('kind')), ...field(3, text('is_tunnel')),
    ...field(4, field(1, text('rail'))), ...field(4, [0x38, 1]),
    0x28, 0x80, 0x20,
  ];
  const got = readTile(Buffer.from(field(3, layer)), ['roads']).roads[0];
  assert.equal(got.type, 2);
  assert.deepEqual(got.tags, { kind: 'rail', is_tunnel: true });
  assert.deepEqual(got.lines[0].map(([x, y]) => [x * 4096, y * 4096]), [[25, 17], [25, 25], [33, 25]]);
  assert.deepEqual(readTile(Buffer.from(field(3, layer)), ['water']), {});
});

test('a street cut at a tile edge is one line again', () => {
  assert.equal(join([[[0, 0], [10, 0]], [[20, 0], [10.2, 0.1]], [[20, 0], [30, 5]]]).length, 1);
  assert.equal(join([[[0, 0], [10, 0]], [[50, 0], [60, 0]]]).length, 2);
});

test('clipping keeps what is on the sheet and drops the rest', () => {
  assert.equal(clipLine([[-500, 500], [1500, 500]]).length, 1);
  assert.equal(clipLine([[-500, 500], [-100, 500]]).length, 0);
  assert.equal(clipLine([[100, 100], [100, -900], [300, -900], [300, 100]]).length, 2);
  assert.equal(clipRing([[-500, -500], [-400, -500], [-400, -400]]).length, 0);
});

const TILE = { z: 14, x: 8192, y: 8192 }; // its top-left corner is 0°, 0°
const F = { lat: -0.011, lng: 0.011, km: 2.4 };
const road = (kind_detail, line, tags = {}) => ({ type: 2, tags: { kind: 'road', kind_detail, ...tags }, lines: [line] });

test('a drawing that is too heavy loses its lanes before its main roads', () => {
  const zig = (i) => Array.from({ length: 90 }, (_, k) => [k / 90, 0.02 + i / 420 + (k % 2) * 0.012]);
  const heavy = [{ ...TILE, layers: { roads: [road('primary', zig(5)), ...Array.from({ length: 400 }, (_, i) => road('residential', zig(i)))] } }];
  assert.ok(Buffer.byteLength(draw(heavy, F).svg) > MAX_BYTES);
  const fit = drawToFit(heavy, F);
  assert.ok(Buffer.byteLength(fit.svg) <= MAX_BYTES);
  assert.ok(fit.svg.includes(COLORS.main));
});

test('water and parks are filled, a tunnel is not a street, a missing tile is open water', () => {
  const box = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8], [0.2, 0.2]];
  const layers = { roads: [road('primary', [[0.1, 0.1], [0.9, 0.9]], { is_tunnel: true })], water: [{ type: 3, tags: { kind: 'ocean' }, lines: [box] }], landuse: [{ type: 3, tags: { kind: 'park' }, lines: [box] }, { type: 3, tags: { kind: 'military' }, lines: [box] }] };
  const d = draw([{ ...TILE, layers }], F);
  assert.equal(d.roads, 0);
  assert.ok(!d.svg.includes(COLORS.main) && d.svg.includes(`stroke="${COLORS.edge1}"`));
  assert.equal(d.svg.split(COLORS.water).length, 2);
  assert.equal(d.svg.split(COLORS.park).length, 2);
  assert.ok(draw([{ ...TILE, layers: null }], F).svg.includes(COLORS.water));
});

test('lanes only close up, and never a flood of tiles for one city', () => {
  const has = (km, c) => roadClasses(levelFor(km)).includes(c);
  assert.ok(has(2, 'residential') && !has(9, 'residential') && has(9, 'tertiary') && !has(30, 'secondary'));
  for (const lat of [0, 45, 64]) for (const km of [1.8, 4.6, 10, 26, MAX_KM]) assert.ok(tilesOf({ lat, lng: 10, km }).length <= 56, `${lat}° ${km} km: ${tilesOf({ lat, lng: 10, km }).length}`);
});

test('the border layer of the tiles is never read', () => {
  const src = fs.readFileSync(new URL('./build-city-maps.mjs', import.meta.url), 'utf8');
  assert.match(src, /const LAYERS = \['roads', 'water', 'landuse'\];/);
});

// ── what is actually in the repo ──────────────────────────────────────────
test('every map file is small, plain and matched by a frame', () => {
  const meta = readMeta();
  const files = fs.readdirSync(OUT).filter((f) => f.endsWith('.svg'));
  assert.ok(files.length > 0, 'no map files: this test saw nothing');
  assert.deepEqual(files.map((f) => f.slice(0, -4)).sort(), Object.keys(meta).filter((k) => meta[k].v).sort());
  for (const f of files) {
    const svg = fs.readFileSync(path.join(OUT, f), 'utf8');
    assert.ok(Buffer.byteLength(svg) <= MAX_BYTES, `${f} is over 60 KB`);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 1000 1100"/, f);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity|<script|<text|href/i, f);
    assert.ok(svg.includes(COLORS.mid) || svg.includes(COLORS.main), `${f} has no streets`);
  }
  for (const [slug, m] of Object.entries(meta)) assert.ok(m.km > 0 && m.km <= MAX_KM && Number.isFinite(m.lat) && Number.isFinite(m.lng) && (m.v === null || /^[0-9a-f]{8}$/.test(m.v)), slug);
});

test('the page credits OpenStreetMap on the map', () => {
  assert.match(fs.readFileSync(path.join(OUT, '..', '..', 'src', 'components', 'CityMap.astro'), 'utf8'), /©.*openstreetmap\.org\/copyright.*OpenStreetMap contributors/);
});
