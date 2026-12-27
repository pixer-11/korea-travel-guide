// Live check: the weather a page quotes is its own city's (2026-12-24). Until then
// each country had one city's figures on every guide, so New York read New Orleans.
// Reads the pages as sent, no browser: the card is hidden on phones, not absent.
// Run: node scripts/live/station-climate.mjs [base]
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { BASE, ROOT, verdict } from './lib.mjs';
import { MONTHS, monthSlug } from '../../src/lib/when-to-go.mjs';
import { cityPoint, namesake, placeKey, stationFor, stationMonths } from '../../src/lib/climate-stations.mjs';
import { climatePeriod, climateSource } from '../../src/i18n/climateSource.ts';
import { slugify } from '../lib/slugify.mjs';

const data = JSON.parse(readFileSync(path.join(ROOT, 'data/climate-stations.json'), 'utf8'));
const facts = JSON.parse(readFileSync(path.join(ROOT, 'data/country-facts.json'), 'utf8')).countries;
const slugOf = Object.fromEntries(JSON.parse(readFileSync(path.join(ROOT, 'data/countries.json'), 'utf8')).countries.map((c) => [c.name, c.slug]));
const dir = path.join(ROOT, 'src/content/posts');
const old = Date.now() - 3 * 86_400_000; // a guide added today may not be built yet
const cities = new Map();
for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
  const d = matter(readFileSync(path.join(dir, f), 'utf8')).data;
  if (d.draft || !d.region) continue;
  const k = placeKey(d.country ?? 'South Korea', d.region);
  const c = cities.get(k) ?? cities.set(k, { k, country: d.country ?? 'South Korea', region: d.region, places: [], guide: null, apart: null }).get(k);
  c.places.push(d.place);
  if (d.category === 'event' || new Date(d.pubDate).getTime() >= old) continue;
  if (data.apart.includes(f.slice(0, -3))) c.apart ??= f.slice(0, -3); else c.guide ??= f.slice(0, -3);
}
for (const c of cities.values()) {
  const point = cityPoint(c.places);
  c.hit = point ? stationFor(data, { country: c.country, region: c.region, point }) : namesake(data, c);
  c.year = c.hit && stationMonths(c.hit.station);
}

const LANGS = ['en', 'ko', 'ja', 'es', 'zh'];
const at = (lang, p) => (lang === 'en' ? p : `/${lang}${p}`);
const fails = [];
const say = (ok, line) => { console.log(`${ok ? '✓' : '✗'} ${line}`); if (!ok) fails.push(line); };
const page = async (p) => { const r = await fetch(`${BASE}${p}?v=${Date.now()}`); return { status: r.status, html: await r.text() }; };
const CARD = /class="wtgc-now"[^>]*href="[^"]*\/([a-z]+)\/"[\s\S]*?<b[^>]*>(-?\d+)°<\/b>[\s\S]*?<b[^>]*>(-?\d+)°<\/b>[\s\S]*?<b[^>]*>(\d+)/g;

// Four that were far off, and four more spread over the list, others every day.
const day = Math.floor(Date.now() / 86_400_000);
const known = ['United States|New York', 'Thailand|Chiang Mai', 'Japan|Sapporo', 'Malaysia|Kuala Lumpur'];
const rest = [...cities.values()].filter((c) => c.guide && c.year && !known.includes(c.k) && c.places.length >= 5).map((c) => c.k).sort();
const pick = [...known, ...[0, 1, 2, 3].map((i) => rest[(day + i * Math.floor(rest.length / 4)) % rest.length])];
await Promise.all(pick.map(async (k, i) => {
  const c = cities.get(k);
  if (!c?.guide || !c.year) return say(false, `${k}: no guide or no station to compare`);
  const lang = LANGS[i % 5];
  const p = at(lang, `/posts/${c.guide}/`);
  const { status, html } = await page(p);
  const counted = c.year.every((x) => x.days != null);
  const wrong = [...html.matchAll(CARD)].map(([, m, hi, lo, wet]) => ({ m, got: [hi, lo, wet].join('/'), want: (({ hi, lo, rain, days }) => [hi, lo, counted ? days : rain].join('/'))(c.year[MONTHS.find((x) => monthSlug(x) === m) - 1]) }));
  // The line under them: the service, its years, and how far off the station is.
  const { source, period } = { source: climateSource(c.hit.station.src, lang), period: climatePeriod(c.hit.station.p, lang) };
  const credit = /class="wtgc-city"[^>]*>([^<]*)</.exec(html)?.[1] ?? '';
  const bad = wrong.filter((x) => x.got !== x.want);
  say(status === 200 && wrong.length === 3 && !bad.length && credit.includes(source) && credit.toLowerCase().includes(period.toLowerCase()), `${k}: ${p} ${wrong.length} months ${bad.map((x) => `${x.m} ${x.got}, the station says ${x.want}`).join('; ') || 'as measured'} · ${credit}`);
}));

// A sight far from that station or high above it prints no figures at all.
const high = [...cities.values()].filter((c) => c.apart).map((c) => c.apart).sort();
await Promise.all([0, 1, 2].map(async (i) => {
  const p = `/posts/${high[(day + i * Math.floor(high.length / 3)) % high.length]}/`;
  const { status, html } = await page(p);
  say(status === 200 && !html.includes('class="wtgc-now"'), `${p} ${status === 200 ? 'keeps quiet about the city below' : status}`);
}));

// The country page: each row is the twelve months of the city it links to.
const countries = Object.keys(facts).filter((c) => facts[c].climate?.length === 12 && slugOf[c]).sort();
await Promise.all(['Japan', 'United States', countries[day % countries.length]].map(async (country, i) => {
  const p = at(LANGS[(i + day) % 5], `/tools/when-to-go/${slugOf[country]}/`);
  const { status, html } = await page(p);
  const own = [...cities.values()].filter((c) => c.country === country && c.hit);
  const rows = [...html.matchAll(/<th scope="row"[^>]*>\s*<a href="[^"]*\/regions\/([^/"]+)\/"[\s\S]*?<\/tr>/g)]
    .map(([row, slug]) => ({ slug, got: [...row.matchAll(/<\/span><span class="cy-full"[^>]*>[^<]*<\/span>(-?\d+)/g)].map((x) => +x[1]).join() }));
  const wrong = rows.filter((r) => r.got !== own.find((c) => slugify(c.region) === r.slug)?.year.map((x) => x.hi).join());
  // Two are enough for a table; ten cities on one station are one row.
  const stations = new Set(own.map((c) => `${c.hit.station.n}|${c.hit.station.lat}`)).size;
  const need = stations > 1 ? Math.max(2, Math.min(10, stations) - 1) : 0; // one less: a city added today
  say(status === 200 && rows.length >= need && !wrong.length, `${p} ${rows.length} cities${rows.length < need ? ` of ${need}` : ''}${wrong.length ? `, ${wrong[0].slug} reads ${wrong[0].got}` : ', each its own station'}`);
}));

// Where people come for the very months the colours call best avoided, the city's
// page says so under its year: ski towns, ice festivals, Christmas markets (12-28).
const winter = Object.entries(JSON.parse(readFileSync(path.join(ROOT, 'data/winter-seasons.json'), 'utf8')).cities);
await Promise.all(LANGS.map(async (l, i) => {
  const [city, line] = winter[(day + i * 4) % winter.length];
  const p = at(l, `/regions/${slugify(city)}/`);
  const { status, html } = await page(p);
  say(status === 200 && html.includes(line[l]), `${p} ${status === 200 ? 'says what its winter is for' : status}`);
}));

// Nothing left unfilled, and nobody credited with figures that are not theirs.
const nasa = Object.values(facts).some((f) => f.climateSource === 'nasa');
await Promise.all(LANGS.flatMap((l) => ['/tools/when-to-go/', '/tools/when-to-go/taiwan/', '/tools/when-to-go/peru/july/', '/essentials/italy/', '/flights/', '/methodology/', '/regions/osaka/'].map(async (p) => {
  const { status, html } = await page(at(l, p));
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ');
  const blank = text.match(/\{[a-zA-Z]+\}/)?.[0];
  if (status !== 200 || blank || (!nasa && /NASA/.test(text))) say(false, `${at(l, p)} ${status !== 200 ? status : blank ? `prints ${blank}` : 'credits NASA'}`);
})));
say(true, 'sources and years read on 35 pages');
verdict(`\n${fails.length ? fails.length + ' failed' : 'all passed'}`, fails.length > 0);
