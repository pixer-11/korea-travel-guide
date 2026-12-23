#!/usr/bin/env node
// Station climate averages for every country we publish → data/climate-stations.json.
//
//   node scripts/refresh-climate-stations.mjs         what is missing: a new country's stations, new cities' heights
//   node scripts/refresh-climate-stations.mjs --all   everything again (the averages change once in ten years)
//
// All four sources are official averages of real stations, free to reuse with the
// source named and the figures unchanged, so they are stored as served:
//   wmo   WMO Climatological Normals 1991-2020, archived by NOAA (accession 0253808)
//   wwis  the WMO's World Weather Information Service, where the first has no station near
//   cwa   Taiwan's Central Weather Administration (Taiwan is in neither)
//   jma   the Japan Meteorological Agency, for cities Japan left out of the first
// The first two agree to within 2.5C at 516 of the 522 places both cover (2026-12-24).
//
// `cities` holds the height of each of our cities, the middle one of its guides', so a
// hill town is never given the valley's figures (lib/climate-stations.mjs). The
// stations' own heights are held against the ground they are said to stand on: the
// first set writes -876 for unknown and puts Auckland's airport in the Tasman Sea.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import matter from 'gray-matter';
import { climateIssues } from './check-climate-plausible.mjs';
import { NEAR_KM, RISE_M, cityPoint, km, placeKey, stationFor, stationMonths } from '../src/lib/climate-stations.mjs';

const OUT = 'data/climate-stations.json';
const UA = 'climate-averages/1.0';
const NOAA = 'https://www.nodc.noaa.gov/archive/arc0216/0253808/6.6/data/0-data/data-composite-primary-parameters/wmo_normals_9120_';
const WWIS = 'https://worldweather.wmo.int/en/json/';
const CWA = 'https://www.cwa.gov.tw/V8/E/C/Statistics/MonthlyMean/MOD/Taiwan_';
const JMA = 'https://www.data.jma.go.jp/stats/etrn/view/nml_sfc_ym.php?year=&month=&day=&view=';

// Our name → [NOAA's, the WMO service's] where they differ.
const NAMES = {
  'South Korea': ['Rep._Korea', 'Republic of Korea'], 'United States': ['United_States', 'United States of America'], Vietnam: ['Viet_Nam', 'Viet Nam'], Turkey: ['Turkiye', 'Türkiye'],
  'United Kingdom': ['United_Kingdom', 'United Kingdom of Great Britain and Northern Ireland'], 'Hong Kong': ['Hong_Kong_China', 'Hong Kong, China'], Macau: ['Macau_China', 'Macao, China'],
};
const noaaName = (c) => NAMES[c]?.[0] ?? c.replaceAll(' ', '_');
const wwisName = (c) => NAMES[c]?.[1] ?? c;
// Station: latitude, longitude, height, from the two agencies' station lists.
const TAIWAN = {
  Taipei: [25.0377, 121.5149, 6], Taichung: [24.1457, 120.6841, 84], Kaohsiung: [22.566, 120.3157, 2], Tainan: [22.9932, 120.2047, 41], Hsinchu: [24.8279, 121.0142, 27], Chiayi: [23.4959, 120.4329, 27], Hualien: [23.9751, 121.6133, 16],
  Taitung: [22.7522, 121.1546, 9], Keelung: [25.1333, 121.7405, 27], Yilan: [24.764, 121.7565, 7], Hengchun: [22.0039, 120.7463, 22], Alishan: [23.5082, 120.8132, 2413], 'Sun Moon Lake': [23.8813, 120.9081, 1018], Penghu: [23.5655, 119.5631, 11], Tamsui: [25.1649, 121.4489, 19],
};
const JAPAN = {
  Kyoto: ['61', '47759', 35.0142, 135.7317, 41], Kobe: ['63', '47770', 34.6967, 135.2117, 5], Nara: ['64', '47780', 34.6742, 135.8367, 102], Yokohama: ['46', '47670', 35.4383, 139.6517, 39], Chiba: ['45', '47682', 35.6017, 140.1033, 4],
  Okayama: ['66', '47768', 34.6617, 133.9167, 3], Kumamoto: ['86', '47819', 32.8133, 130.7067, 38], 'Oku-Nikko': ['41', '47690', 36.7383, 139.5, 1292],
};

const wait = (ms) => new Promise((z) => setTimeout(z, ms));
async function get(url, opt = {}) {
  for (let i = 0; ; i++) {
    let r = null;
    try { r = await fetch(url, { ...opt, headers: { 'user-agent': UA, ...opt.headers }, signal: AbortSignal.timeout(90000) }); } catch (e) { if (i >= 2) throw e; }
    if (r?.ok) return r;
    if (r && (i >= 2 || (r.status < 500 && r.status !== 429))) throw new Error(`${r.status} ${url}`);
    await wait(4000 * (i + 1));
  }
}
const num = (x) => { const v = String(x ?? '').trim(); return v === '' || !Number.isFinite(+v) ? null : +v; };
const r1 = (x) => Math.round(x * 10) / 10;
const OFF_GROUND_M = 300;

/** A month that breaks out of its own year is a typing error: Liuzhou's December low of -0.5C between 13.9 and 7.7. */
export function strayMonth(m) {
  for (const k of [0, 1]) {
    const v = m.map((x) => x[k]);
    const limit = Math.max(5.5, (Math.max(...v) - Math.min(...v)) / 5); // a dry winter or a May before the monsoon bends by 4.5
    const off = v.map((x, n) => Math.abs(x - (v[(n + 11) % 12] + v[(n + 1) % 12]) / 2));
    const i = off.indexOf(Math.max(...off));
    if (off[i] > limit) return `${['high', 'low'][k]} of month ${i + 1} is ${v[i]}C between ${v[(i + 11) % 12]} and ${v[(i + 1) % 12]}`;
  }
  return '';
}

/** A station record, or a reason not to publish it. */
export function toStation({ n, src, lat, lng, el, p, m }) {
  if (![lat, lng].every(Number.isFinite)) return 'no coordinates';
  if (m.length !== 12 || m.some((x) => x.slice(0, 3).some((v) => v == null || v < -90 || v > 9000))) return 'not twelve months';
  const stray = strayMonth(m);
  if (stray) return stray;
  const s = { n, src, lat: +lat.toFixed(4), lng: +lng.toFixed(4), el: Math.round(el ?? 0), ...(p ? { p } : {}), m: m.map(([a, b, c, d]) => [r1(a), r1(b), r1(c), d == null || d < 0 || d > 31 ? null : r1(d)]) };
  return climateIssues(n, stationMonths(s), null)[0] ?? s;
}

/** The station with the height of its ground, or null where the two disagree: then its place on the map is wrong too. */
export function onGround(s, ground) {
  if (s.el < -430) return { ...s, el: ground }; // nothing on land is lower than the Dead Sea shore
  return Math.abs(s.el - ground) > OFF_GROUND_M ? null : s;
}

async function noaa(countries) {
  const [hi, lo, rain, days] = await Promise.all(['TMAX', 'TMIN', 'PRCP', 'DP01'].map(async (f) => {
    const rows = new Map();
    for (const line of (await (await get(`${NOAA}${f}.csv`)).text()).split(/\r?\n/).slice(1)) { const c = line.split(',').map((x) => x.trim()); if (c.length > 20) rows.set(`${c[2]}|${c[3]}`, c); }
    if (rows.size < 5000) throw new Error(`NOAA ${f}: only ${rows.size} rows`);
    return rows;
  }));
  const ours = new Map(countries.map((c) => [noaaName(c), c]));
  const out = [];
  for (const [id, c] of hi) {
    const country = ours.get(c[7]);
    if (!country || !lo.has(id) || !rain.has(id)) continue;
    const m = Array.from({ length: 12 }, (_, i) => [hi, lo, rain, days].map((t) => num(t.get(id)?.[9 + i])));
    out.push([country, toStation({ n: c[8].replaceAll('_', ' '), src: 'wmo', lat: +c[4], lng: +c[5], el: +c[6], p: [1991, 2020], m })]);
  }
  return out;
}

async function wwis(countries) {
  const ours = new Map(countries.map((c) => [wwisName(c), c]));
  const list = (await (await get(`${WWIS}full_city_list.txt`)).text()).split(/\r?\n/)
    .map((l) => /^"(.*?)";"(.*?)";"(\d+)"/.exec(l)).filter(Boolean).map(([, c, , id]) => ({ country: ours.get(c), id })).filter((x) => x.country);
  const out = []; let i = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (i < list.length) {
      const { country, id } = list[i++];
      const j = (await (await get(`${WWIS}${id}_en.json`)).json()).city;
      const c = j.climate ?? {};
      const m = (c.climateMonth ?? []).slice().sort((a, b) => a.month - b.month).map((x) => [num(x.maxTemp), num(x.minTemp), num(x.rainfall), num(x.raindays)]);
      const p = [num(c.datab), num(c.datae)];
      out.push([country, toStation({ n: j.cityName, src: 'wwis', lat: +j.cityLatitude, lng: +j.cityLongitude, p: p[0] && p[1] ? p : null, m })]);
    }
  }));
  const kept = out.filter(([, s]) => typeof s === 'object');
  (await heights(kept.map(([, s]) => s))).forEach((h, n) => { kept[n][1].el = h; });
  return out.filter(([, s]) => typeof s === 'string' || Number.isFinite(s.el));
}

const cells = (row) => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((x) => x[1].replace(/<[^>]*>|&nbsp;/g, '').trim());
async function cwa() {
  const [hi, lo, rain, days] = await Promise.all(['meantxmax', 'meantxmin', 'precp', 'precpday'].map(async (f) => new Map(
    (await (await get(`${CWA}${f}.html`)).text()).split('</tr>').map(cells).filter((c) => c.length >= 14).map((c) => [c[0], c]))));
  return Object.entries(TAIWAN).map(([n, [lat, lng, el]]) => ['Taiwan', toStation({ n, src: 'cwa', lat, lng, el, p: (hi.get(n)?.at(-1).match(/\d{4}/g) ?? [1991, 2020]).map(Number), m: Array.from({ length: 12 }, (_, i) => [hi, lo, rain, days].map((t) => num(t.get(n)?.[i + 1]))) })]);
}
async function jma() {
  return Promise.all(Object.entries(JAPAN).map(async ([n, [prec, block, lat, lng, el]]) => {
    const html = await (await get(`${JMA}&prec_no=${prec}&block_no=${block}`)).text();
    // Month, pressure ×2, rain, mean, high, low …
    const m = html.split('</tr>').map(cells).filter((c) => /^\d{1,2}月$/.test(c[0] ?? '')).map((c) => [num(c[5]), num(c[6]), num(c[3]), null]);
    return ['Japan', toStation({ n, src: 'jma', lat, lng, el, p: [1991, 2020], m })];
  }));
}

/** Heights in metres, a hundred points a call, one call a second (opentopodata.org). */
async function heights(points) {
  const out = [];
  for (let n = 0; n < points.length; n += 100) {
    const locations = points.slice(n, n + 100).map((p) => `${p.lat},${p.lng}`).join('|');
    const r = await get('https://api.opentopodata.org/v1/srtm30m,mapzen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locations }) });
    out.push(...(await r.json()).results.map((x) => (x.elevation == null ? 0 : Math.round(x.elevation))));
    await wait(1100);
  }
  return out;
}

async function main() {
  const all = process.argv.includes('--all');
  const active = JSON.parse(readFileSync('data/countries.json', 'utf8')).countries.filter((c) => c.active).map((c) => c.name);
  let prev = { stations: {}, cities: {} };
  try { prev = JSON.parse(readFileSync(OUT, 'utf8')); } catch {}
  // A country that came back empty is asked for again: it may have been a bad day at the source.
  const wanted = active.filter((c) => all || !prev.stations?.[c]?.length);
  const stations = Object.fromEntries(active.map((c) => [c, wanted.includes(c) ? [] : prev.stations[c]]));
  if (wanted.length) {
    const left = [];
    const sources = await Promise.all([noaa(wanted), wwis(wanted), wanted.includes('Taiwan') ? cwa() : [], wanted.includes('Japan') ? jma() : []]);
    // In this order: a city's own station first, then the 1991-2020 set, and the
    // older city service only where neither stands within ten kilometres.
    for (const rows of [sources[2], sources[3], sources[0], sources[1]]) {
      for (const [country, s] of rows) {
        if (typeof s === 'string') { if (s !== 'not twelve months') left.push(`${country}: ${s}`); continue; }
        if (s.src === 'wwis' && stations[country].some((x) => km(x, s) <= 10)) continue;
        stations[country].push(s);
      }
    }
    const found = wanted.flatMap((c) => stations[c].map((s) => [c, s]));
    const ground = await heights(found.map(([, s]) => s));
    for (const c of wanted) stations[c] = [];
    found.forEach(([c, s], n) => { const g = onGround(s, ground[n]); if (g) stations[c].push(g); else left.push(`${c}: ${s.n} says ${s.el} m on ground at ${ground[n]} m`); });
    for (const c of wanted) {
      stations[c].sort((a, b) => a.n.localeCompare(b.n, 'en') || a.lat - b.lat);
      const before = prev.stations?.[c]?.length ?? 0;
      if (stations[c].length < before * 0.9) throw new Error(`${c}: ${stations[c].length} stations against ${before} last time, the file is left as it was`);
    }
    console.log(`stations: ${wanted.length} countries, ${wanted.reduce((n, c) => n + stations[c].length, 0)} (none in: ${wanted.filter((c) => !stations[c].length).join(', ') || '-'})`);
    if (left.length) console.log(`left out ${left.length}:\n  ${left.slice(0, 40).join('\n  ')}`);
  }

  const places = new Map();
  for (const f of readdirSync('src/content/posts')) {
    if (!f.endsWith('.md')) continue;
    const { data: d } = matter(readFileSync(`src/content/posts/${f}`, 'utf8'));
    if (d.draft || !d.region || !Number.isFinite(d.place?.lat)) continue;
    const k = placeKey(d.country ?? 'South Korea', d.region);
    (places.get(k) ?? places.set(k, []).get(k)).push({ id: f.slice(0, -3), lat: d.place.lat, lng: d.place.lng });
  }
  const cities = Object.fromEntries(Object.entries(prev.cities ?? {}).filter(([k]) => !all && places.has(k)));
  const fresh = [...places.keys()].filter((k) => !(k in cities));
  // One guide on a hilltop is not the city: Goyang read 462 m off its mountain temple.
  const spots = [...places].flatMap(([k, l]) => l.map((p) => [k, p]));
  const high = await heights(spots.map(([, p]) => p));
  for (const k of fresh) { const own = high.filter((_, n) => spots[n][0] === k).sort((a, b) => a - b); cities[k] = own[own.length >> 1]; }
  // Guides whose place does not share its city's weather: Rainbow Mountain is 81 km
  // from Cusco's station, Shymbulak 1,400 m above Almaty's. They print no figures.
  const apart = spots.filter(([k, p], n) => {
    const [country, region] = k.split('|');
    const hit = stationFor({ stations, cities }, { country, region, point: cityPoint(places.get(k)) });
    return hit && (km(hit.station, p) > NEAR_KM || Math.abs(high[n] - hit.station.el) > RISE_M);
  }).map(([, p]) => p.id).sort();
  console.log(`cities: ${places.size}, ${fresh.length} new heights; ${apart.length} guides away from their city's weather`);

  const rows = active.map((c) => `    ${JSON.stringify(c)}: [${stations[c].map((s) => `\n      ${JSON.stringify(s)}`).join(',')}${stations[c].length ? '\n    ' : ''}]`);
  const sorted = Object.keys(cities).sort().map((k) => `    ${JSON.stringify(k)}: ${cities[k]}`);
  writeFileSync(OUT, `{\n  "months": ["high C", "low C", "rain mm", "rain days"],\n  "cities": {\n${sorted.join(',\n')}\n  },\n  "apart": ${JSON.stringify(apart, null, 1).replace(/\n ?/g, '\n    ').replace(/\s+\]$/, '\n  ]')},\n  "stations": {\n${rows.join(',\n')}\n  }\n}\n`);
}

if (process.argv[1]?.endsWith('refresh-climate-stations.mjs')) main().catch((e) => { console.error(e.message); process.exit(1); });
