// Draws the street map behind each itinerary day's route (2026-12-24). Same
// source, same rules and same drawing as the city maps (build-city-maps.mjs);
// only the sheet is wider (1000 × 700) and the frame follows the day's stops.
//
//   node scripts/build-route-maps.mjs [--limit N] [--only seoul-3-days] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { drawToFit, fetchCity, levelFor, openPlanet, MAX_BYTES, MIN_ROADS } from './build-city-maps.mjs';
import { mapPoint } from '../src/lib/china-maps.mjs';
import { routeFrame, routeHolds } from '../src/lib/route-map.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const META = path.join(ROOT, 'data', 'route-maps.json');
const OUT = path.join(ROOT, 'public', 'route-maps');
const read = (p) => matter(fs.readFileSync(p, 'utf8')).data;
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const limit = Number(arg('--limit', Infinity));
const only = arg('--only', '');
const meta = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : {};
const dry = process.argv.includes('--dry');
const save = () => dry || fs.writeFileSync(META, `${JSON.stringify(Object.fromEntries(Object.entries(meta).sort(([a], [b]) => a.localeCompare(b)))).replace(/},/g, '},\n')}\n`);

const jobs = [];
const live = new Set();
const dir = path.join(ROOT, 'src', 'content', 'itineraries');
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
  const d = read(path.join(dir, f));
  const id = f.slice(0, -3);
  (d.itinerary ?? []).forEach((day, i) => {
    const pts = day.stops.flatMap((s) => {
      const file = path.join(ROOT, 'src', 'content', 'posts', `${s.slug}.md`);
      const p = fs.existsSync(file) ? read(file) : null;
      return p && !p.draft && Number.isFinite(p.place?.lat) && Number.isFinite(p.place?.lng) ? [mapPoint(p.country, p.place.lat, p.place.lng)] : [];
    });
    const key = `${id}-${i + 1}`;
    live.add(key);
    if (only && id !== only) return;
    if (meta[key] && routeHolds(meta[key], pts) && (meta[key].v === null || fs.existsSync(path.join(OUT, `${key}.svg`)))) return;
    const frame = routeFrame(pts);
    if (frame) jobs.push({ key, frame });
  });
}
if (!dry && !only) for (const key of Object.keys(meta)) if (!live.has(key)) { delete meta[key]; fs.rmSync(path.join(OUT, `${key}.svg`), { force: true }); }
console.log(`route maps: ${jobs.length} to draw, ${Object.keys(meta).length} on file`);
if (!dry && jobs.length) {
  fs.mkdirSync(OUT, { recursive: true });
  const planet = await openPlanet();
  let refused = 0, missed = 0;
  for (const j of jobs.slice(0, limit)) {
    const level = levelFor(j.frame.km);
    const tiles = await fetchCity(planet, j.frame, 0.3, level);
    if (!tiles) { console.log(`✗ ${j.key}: a tile was refused`); missed++; if (++refused >= 3) break; continue; }
    refused = 0;
    const d = drawToFit(tiles, j.frame, level);
    const bytes = Buffer.byteLength(d.svg);
    // Too heavy or too empty: written down as refused (v: null), so it is not
    // fetched again every night until its stops move. The page works without it.
    const keep = bytes <= MAX_BYTES && d.roads >= MIN_ROADS;
    if (keep) fs.writeFileSync(path.join(OUT, `${j.key}.svg`), d.svg);
    else console.log(`✗ ${j.key}: not kept (${Math.round(bytes / 1024)} KB, roads ${d.roads})`);
    meta[j.key] = { ...j.frame, v: keep ? createHash('sha1').update(d.svg).digest('hex').slice(0, 8) : null };
    save();
    if (keep) console.log(`✓ ${j.key} ${j.frame.km} km, ${tiles.length} tiles, ${Math.round(bytes / 1024)} KB, roads ${d.roads}`);
  }
  if (missed) process.exitCode = 1; // the workflow says so; the days left out come first tomorrow
}
save();
