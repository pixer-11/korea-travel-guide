// Draws the street map behind each city page's pins and keeps it in the repo
// (2026-12-23, owner approved the Hanoi sample).
//
//   node scripts/build-city-maps.mjs [--limit N] [--only slug,slug] [--gap SEC] [--dry] [--redraw]
//
// The streets come out of the Protomaps daily build, an OpenStreetMap planet
// file published for exactly this (docs.protomaps.com/basemaps/downloads:
// partial downloads of a region, ODbL, OpenStreetMap credit required): about a
// dozen small tiles per city, one request at a time, and only for a city that
// has no drawing yet or whose guides have moved out of it (city-map.mjs
// frameHolds). Tiles are cached outside the repo so a re-draw never asks twice.
// Not overpass-api.de: its terms allow a site with ads only non-substantial use
// (read 2026-12-23; the first version of this script asked it). The site build
// never calls anything: it reads public/city-maps/<slug>.svg and
// data/city-maps.json.
//
// Free: no key, no AI. Data © OpenStreetMap contributors (ODbL), credited on
// the map itself. The tiles carry a layer of administrative borders; it is not
// read, so no border is ever drawn.
//
// Exit 0 when the run did what it could; exit 1 when the server refused three
// cities in a row, so the caller can say so.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import matter from 'gray-matter';
import { slugify } from './lib/slugify.mjs';
import { openArchive, readTile } from './lib/pmtiles.mjs';
import { chooseFrame, frameHolds, mapPlaces, MIN_PINS, project, VIEW_W, VIEW_H } from '../src/lib/city-map.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const META = path.join(ROOT, 'data', 'city-maps.json');
export const OUT = path.join(ROOT, 'public', 'city-maps');
const CACHE = process.env.CITY_MAP_CACHE || path.join(os.tmpdir(), 'wa-city-maps');
const BUILDS = 'https://build.protomaps.com';
const HEADERS = { 'User-Agent': 'city-map-builder/1.0' };
export const MAX_BYTES = 60 * 1024;
/**
 * Least street length for a map worth showing (see draw): five widths of the
 * sheet. Looked at on 2026-12-23: Ushuaia, Lake Louise, Mount Bromo and
 * Akhaltsikhe fall below it and are blank paper with dots; Ibiza, just above,
 * reads as an island.
 */
export const MIN_ROADS = 5000;
/** Below this a wide map looks bare, and closer detail is fetched. */
const BARE = 17_000;
const MAX_TILES = 64;

const KM_LAT = 110.574;
const kmLng = (lat) => 111.32 * Math.cos((lat * Math.PI) / 180);

const ROADS = [
  ['motorway', 'trunk', 'primary'],
  ['secondary', 'tertiary'],
  ['residential', 'unclassified', 'living_street', 'pedestrian'],
];
/** How much street detail suits a frame this wide: 0 every lane … 3 main roads only. */
export const levelFor = (km) => (km <= 4.6 ? 0 : km <= 10 ? 1 : km <= 26 ? 2 : 3);
/** The streets of each level, and the tile level that has just those in it. */
export const roadClasses = (level) => [ROADS.flat(), [...ROADS[0], 'secondary', 'tertiary'], [...ROADS[0], 'secondary'], ROADS[0]][level];
export const zoomFor = (level) => 14 - level;

export function bboxOf(f) {
  const dLat = (f.km * ((f.h ?? VIEW_H) / VIEW_W)) / 2 / KM_LAT;
  const dLng = f.km / 2 / kmLng(f.lat);
  return [f.lat - dLat, f.lng - dLng, f.lat + dLat, f.lng + dLng].map((v) => +v.toFixed(5));
}

const lngX = (lng, n) => ((lng + 180) / 360) * n;
const latY = (lat, n) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
/** The tiles under a frame. */
export function tilesOf(f, level = levelFor(f.km)) {
  const z = zoomFor(level);
  const n = 2 ** z;
  const [s, w, north, e] = bboxOf(f);
  const list = [];
  for (let y = Math.floor(latY(north, n)); y <= Math.floor(latY(s, n)); y++) for (let x = Math.floor(lngX(w, n)); x <= Math.floor(lngX(e, n)); x++) list.push({ z, x, y });
  return list;
}

// ── geometry on the 1000 × 1100 sheet (y down) ────────────────────────────
const B = 6; // draw a little past the edge so no stroke end shows
const X0 = -B, Y0 = -B, X1 = VIEW_W + B, Y1 = VIEW_H + B;
const SHEET = [X0, Y0, X1, Y1];
const sheetOf = (f) => (f.h ? [X0, Y0, X1, f.h + B] : SHEET);

/** Closed ring cut to the sheet (Sutherland–Hodgman; fine for flat fills). */
export function clipRing(ring, [X0, Y0, X1, Y1] = SHEET) {
  let pts = ring;
  const cut = (inside, cross) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      if (inside(b)) { if (!inside(a)) out.push(cross(a, b)); out.push(b); } else if (inside(a)) out.push(cross(a, b));
    }
    pts = out;
  };
  const atX = (x) => (a, b) => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
  const atY = (y) => (a, b) => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  cut((p) => p[0] >= X0, atX(X0)); if (pts.length) cut((p) => p[0] <= X1, atX(X1));
  if (pts.length) cut((p) => p[1] >= Y0, atY(Y0)); if (pts.length) cut((p) => p[1] <= Y1, atY(Y1));
  return pts;
}

/** Open line cut to the sheet: the runs that are inside it. */
export function clipLine(line, [X0, Y0, X1, Y1] = SHEET) {
  const runs = [];
  let run = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    const dx = bx - ax, dy = by - ay;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, ax - X0], [dx, X1 - ax], [-dy, ay - Y0], [dy, Y1 - ay]]) {
      if (p === 0) { if (q < 0) ok = false; } else { const r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); }
    }
    if (!ok || t0 > t1) { run = null; continue; }
    const a = [ax + t0 * dx, ay + t0 * dy];
    const b = [ax + t1 * dx, ay + t1 * dy];
    if (!run || t0 > 0) { run = [a]; runs.push(run); }
    run.push(b);
    if (t1 < 1) run = null;
  }
  return runs;
}

const key = (p) => `${Math.round(p[0])},${Math.round(p[1])}`;
/** Join lines that share an end (streets come cut at every tile edge). */
export function join(lines) {
  const left = new Set(lines.filter((l) => l.length > 1));
  const ends = new Map();
  for (const l of left) for (const p of [l[0], l[l.length - 1]]) { const s = ends.get(key(p)); if (s) s.push(l); else ends.set(key(p), [l]); }
  const out = [];
  for (const start of lines) {
    if (!left.delete(start)) continue;
    let line = [...start];
    for (let turn = 0; turn < 2; turn++) { // on from the tail, then from the head
      for (;;) {
        const k = key(line[line.length - 1]);
        if (k === key(line[0])) break;
        const next = ends.get(k).find((l) => left.has(l));
        if (!next) break;
        left.delete(next);
        line = line.concat((key(next[0]) === k ? next : [...next].reverse()).slice(1));
      }
      line.reverse();
    }
    out.push(line);
  }
  return out;
}

const area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const [x, y] = r[i], [u, v] = r[(i + 1) % r.length]; a += x * v - u * y; } return a / 2; };

function simplify(line, tol) { // Douglas–Peucker
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = line[a];
    const dx = line[b][0] - ax, dy = line[b][1] - ay;
    const L = Math.hypot(dx, dy);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = L < 1e-9 ? Math.hypot(line[i][0] - ax, line[i][1] - ay) : Math.abs((line[i][0] - ax) * dy - (line[i][1] - ay) * dx) / L;
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return line.filter((_, i) => keep[i]);
}

/** Whole-number relative path: the shortest way to write a line in SVG. */
export function pathOf(line, close) {
  let [px, py] = line[0].map(Math.round);
  let s = `M${px} ${py}`;
  let first = true;
  for (const p of line.slice(1)) {
    const x = Math.round(p[0]), y = Math.round(p[1]);
    if (x === px && y === py) continue;
    const a = `${x - px}`, b = `${y - py}`;
    s += `${first ? 'l' : a[0] === '-' ? '' : ' '}${a}${b[0] === '-' ? '' : ' '}${b}`;
    first = false; px = x; py = y;
  }
  return first ? '' : s + (close ? 'z' : '');
}
const ringPath = (r, tol) => { const s = simplify(r, tol); return s.length > 2 ? pathOf(s, true) : ''; };
const length = (l) => { let n = 0; for (let i = 1; i < l.length; i++) n += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return n; };

export const COLORS = { land: '#ece0ca', park: '#c3d0a6', water: '#8fbcbf', rail: '#b3a689', small: '#f8f2e4', edge2: '#cdb98f', edge1: '#b79a63', mid: '#fffdf6', main: '#fff6dc' };

/** @param tiles [{ x, y, z, layers|null }] — null is a tile the planet file leaves out: open water. */
export function draw(tiles, f, { tol = 1, minSmall = 14, classes = roadClasses(levelFor(f.km)) } = {}) {
  const sheet = sheetOf(f);
  const H = f.h ?? VIEW_H;
  const lines = { r1: [], r2: [], r3: [], rail: [], river: [], under: [] };
  const fills = { water: [], park: [] };
  for (const t of tiles) {
    const n = 2 ** t.z;
    const P = ([u, v]) => {
      const lng = ((t.x + u) / n) * 360 - 180;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (t.y + v)) / n))) * 180) / Math.PI;
      const q = project(f, lat, lng);
      return [q.x, q.y];
    };
    if (!t.layers) { fills.water.push([[[0, 0], [1, 0], [1, 1], [0, 1]].map(P)]); continue; }
    // a street is cut at the tile's own edge, so neighbours meet end to end
    const cutLines = (e) => e.lines.flatMap((l) => clipLine(l, [0, 0, 1, 1])).map((l) => l.map(P));
    for (const e of t.layers.roads ?? []) {
      if (e.type !== 2) continue;
      const kind = (e.tags.kind_detail ?? '').replace(/_link$/, '');
      if (e.tags.kind === 'rail') { if (kind === 'rail' && !e.tags.service && !e.tags.is_tunnel && f.km <= 15) lines.rail.push(...cutLines(e)); continue; }
      if (!classes.includes(kind)) continue;
      const main = ROADS[0].includes(kind);
      if (e.tags.is_tunnel) { if (main) lines.under.push(...cutLines(e)); } else lines[main ? 'r1' : ROADS[1].includes(kind) ? 'r2' : 'r3'].push(...cutLines(e));
    }
    for (const e of t.layers.water ?? []) {
      if (e.type === 3) fills.water.push(e.lines.map((l) => l.map(P)));
      else if (e.type === 2 && /^(river|canal)$/.test(e.tags.kind) && !e.tags.is_tunnel) lines.river.push(...cutLines(e));
    }
    for (const e of t.layers.landuse ?? []) if (e.type === 3 && e.tags.kind === 'park') fills.park.push(e.lines.map((l) => l.map(P)));
  }
  // one path per shape: two that overlap at a tile edge must not cancel out
  const el = (d, c) => (d ? `<path d="${d}" fill="${c}" fill-rule="evenodd"/>` : '');
  const fill = (list, min, c) => list.map((rings) => {
    const cut = rings.map((r) => clipRing(r, sheet)).filter((r) => r.length > 2);
    if (!cut.length || cut.reduce((m, r) => Math.max(m, Math.abs(area(r))), 0) < min) return '';
    return el(cut.filter((r) => Math.abs(area(r)) > 12).map((r) => ringPath(r, tol)).join(''), c);
  }).join('');
  let drawn = 0;
  const strokes = (list, min = 0) => join(list).flatMap((l) => clipLine(l, sheet)).filter((l) => length(l) >= min).map((l) => { drawn += length(l); return pathOf(simplify(l, tol)); }).join('');
  const S = (d, c, w, o = '') => (d ? `<path d="${d}" stroke="${c}" stroke-width="${w}"${o}/>` : '');
  const wide = f.km > 15 ? 0.72 : f.km > 7 ? 0.85 : 1;
  const w = (n) => +(n * wide).toFixed(1);
  const r1 = strokes(lines.r1, 6), r2 = strokes(lines.r2, 10), r3 = strokes(lines.r3, minSmall);
  const roads = Math.round(drawn); // street length on the sheet, in thousandths of the map's width
  const minFill = f.km > 7 ? 160 : 70;
  const C = COLORS;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${H}" width="${VIEW_W}" height="${H}"><path d="M0 0h${VIEW_W}v${H}H0z" fill="${C.land}"/>`
    + fill(fills.park, minFill, C.park) + fill(fills.water, minFill, C.water)
    + `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${S(strokes(lines.river, 40), C.water, w(5))}${S(strokes(lines.rail, 30), C.rail, 3, ' stroke-dasharray="9 7"')}${S(strokes(lines.under, 20), C.edge1, 3, ' stroke-dasharray="7 9"')}`
    + `${S(r3, C.small, 3.4)}${S(r2, C.edge2, w(8.5))}${S(r1, C.edge1, w(13))}${S(r2, C.mid, w(5.6))}${S(r1, C.main, w(9.4))}</g></svg>`;
  return { svg, roads };
}

/** The most detail that fits: thin out the lanes first, never the main roads. */
export function drawToFit(tiles, f, level = levelFor(f.km)) {
  const all = roadClasses(level);
  const noLanes = all.filter((c) => !ROADS[2].includes(c));
  const noTertiary = noLanes.filter((c) => c !== 'tertiary');
  let last;
  for (const o of [{ classes: all }, { classes: all, tol: 1.5, minSmall: 30 }, { classes: all, tol: 2, minSmall: 60 }, { classes: all, tol: 2.2, minSmall: 110 }, { tol: 1.5, classes: noLanes }, { tol: 2.2, classes: noLanes }, { tol: 2.5, classes: noTertiary }, { tol: 4, classes: noTertiary }, { tol: 6, classes: ROADS[0] }]) {
    last = { ...draw(tiles, f, o), step: o };
    if (Buffer.byteLength(last.svg) <= MAX_BYTES) return last;
  }
  return last;
}

// ── the cities ────────────────────────────────────────────────────────────
export function citiesFromDisk(dir = path.join(ROOT, 'src', 'content', 'posts')) {
  const by = new Map();
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.md')) continue;
    const data = matter(fs.readFileSync(path.join(dir, file), 'utf8')).data;
    if (data.draft || !data.region) continue;
    const list = by.get(data.region) ?? [];
    list.push({ id: file.slice(0, -3), data });
    by.set(data.region, list);
  }
  return by;
}
export const readMeta = () => (fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : {});

const saveMeta = (meta) => fs.writeFileSync(META, `${JSON.stringify(Object.fromEntries(Object.entries(meta).sort(([a], [b]) => a.localeCompare(b)))).replace(/},/g, '},\n')}\n`);

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
/** The newest daily build; the server keeps about a week of them. */
export async function openPlanet() {
  for (let back = 0; back < 8; back++) {
    const day = process.env.CITY_MAP_BUILD || new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
    try { return { day, tile: await openArchive(`${BUILDS}/${day}.pmtiles`, HEADERS) }; } catch (e) { if (e.status !== 404 && e.status !== 403) throw e; }
    await sleep(1);
  }
  throw new Error('no daily build found in the last week');
}
const LAYERS = ['roads', 'water', 'landuse'];
export async function fetchCity(planet, f, gap, level) {
  fs.mkdirSync(CACHE, { recursive: true });
  const out = [];
  for (const t of tilesOf(f, level)) {
    const file = path.join(CACHE, `${planet.day}-${t.z}-${t.x}-${t.y}.mvt`);
    let buf;
    if (fs.existsSync(file)) buf = fs.readFileSync(file);
    else {
      for (const wait of [0, 20, 90]) {
        if (wait) await sleep(wait);
        try { buf = (await planet.tile(t.z, t.x, t.y)) ?? Buffer.alloc(0); break; } catch (e) { console.log(`  tile ${t.z}/${t.x}/${t.y}: ${String(e.message ?? e).slice(0, 100)}`); }
      }
      if (!buf) return null;
      fs.writeFileSync(file, buf);
      await sleep(gap);
    }
    out.push({ ...t, layers: buf.length ? readTile(buf, LAYERS) : null });
  }
  return out;
}

async function main() {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const limit = Number(arg('--limit', Infinity));
  const gap = Number(arg('--gap', 0.3));
  const only = arg('--only', '')?.split(',').filter(Boolean);
  const dry = process.argv.includes('--dry');
  const redraw = process.argv.includes('--redraw');
  const meta = readMeta();
  const jobs = [];
  const none = [];
  const gone = []; // had a map, no longer earns one
  // "Merida" and "Mérida" share one address; the spelling with more places on
  // the ground speaks for it, or each night the other would undo its map.
  const bySlug = new Map();
  for (const [region, posts] of citiesFromDisk()) {
    const slug = slugify(region);
    const places = mapPlaces(posts);
    if (!bySlug.has(slug) || places.length > bySlug.get(slug).places.length) bySlug.set(slug, { region, places });
  }
  for (const [slug, { region, places }] of bySlug) {
    if (only?.length && !only.includes(slug)) continue;
    const have = meta[slug];
    if (have && frameHolds(have, places) && !redraw) continue;
    const frame = chooseFrame(places);
    if (!frame) { if (places.length >= MIN_PINS) none.push(region); if (have) gone.push(slug); continue; }
    jobs.push({ slug, region, frame, n: places.length });
  }
  jobs.sort((a, b) => b.n - a.n || a.slug.localeCompare(b.slug));
  console.log(`city maps: ${jobs.length} to draw, ${Object.keys(meta).length} on file, ${none.length} too scattered or in one knot (${none.join(', ')})`);
  if (dry) return;
  for (const slug of gone) { delete meta[slug]; fs.rmSync(path.join(OUT, `${slug}.svg`), { force: true }); console.log(`- ${slug}: map taken down`); }
  if (gone.length) saveMeta(meta);
  if (!jobs.length) return;
  fs.mkdirSync(OUT, { recursive: true });
  const planet = await openPlanet();
  console.log(`planet build ${planet.day}`);
  let done = 0, tried = 0, refused = 0;
  for (const j of jobs) {
    if (tried >= limit) break;
    // Angkor or an island has few big roads: when the usual detail leaves the
    // sheet bare, look one level closer (more streets), twice at most.
    let level = levelFor(j.frame.km);
    let tiles = await fetchCity(planet, j.frame, gap, level);
    let d = tiles && drawToFit(tiles, j.frame, level);
    for (let more = 0; more < 2 && d && d.roads < BARE && level > 0 && tilesOf(j.frame, level - 1).length <= MAX_TILES; more++) {
      const closer = await fetchCity(planet, j.frame, gap, level - 1);
      if (!closer) { d = null; break; } // no verdict on half the evidence
      level--; tiles = closer; d = drawToFit(tiles, j.frame, level);
    }
    if (!d) {
      console.log(`✗ ${j.slug}: a tile was refused three times`);
      if (++refused >= 3) { console.log('✗ the map server refused three cities in a row; the rest wait for the next run'); process.exitCode = 1; break; }
      continue;
    }
    refused = 0;
    const bytes = Buffer.byteLength(d.svg);
    // Birth gate: a map with hardly a street on it, or too heavy, is not kept —
    // the page works without it. The refusal is written down (v: null), so the
    // same city is not fetched again every night until its guides move.
    const keep = d.roads >= MIN_ROADS && bytes <= MAX_BYTES;
    if (keep) fs.writeFileSync(path.join(OUT, `${j.slug}.svg`), d.svg);
    else {
      fs.rmSync(path.join(OUT, `${j.slug}.svg`), { force: true });
      console.log(`✗ ${j.slug}: not kept (${j.frame.km} km, roads ${d.roads}, ${Math.round(bytes / 1024)} KB)`);
    }
    meta[j.slug] = { ...j.frame, v: keep ? createHash('sha1').update(d.svg).digest('hex').slice(0, 8) : null };
    saveMeta(meta);
    tried++;
    if (!keep) continue;
    done++;
    console.log(`✓ ${j.slug} ${j.frame.km} km, level ${level}, ${tiles.length} tiles, ${Math.round(bytes / 1024)} KB, roads ${d.roads}, tol ${d.step.tol ?? 1}`);
  }
  console.log(`city maps: ${done} drawn`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
