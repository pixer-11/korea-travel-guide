// A place the UK warns against as a whole says so at the top of every page (2027-01-02,
// the night the UAE was hit). Read straight off data/travel-alerts.json, so the check
// follows the nightly list: nothing to edit when a warning starts or ends.
//
// Pages: the country's own four, a city, its itinerary when there is one, a guide still
// worth a trip (strip) and an event already over (no strip). Never on another place's
// page, and never a "good this month" pill on the home page. On the country's own page
// the safety paragraph stands open, and the when-to-go table gives the place no verdict.
// Run: node scripts/live/travel-alert.mjs [base]
import fs from 'node:fs';
import path from 'node:path';
import { BASE, ROOT, verdict } from './lib.mjs';
import { travelAlertTag, travelAlertText, warnedCountries } from '../../src/lib/travel-alert.mjs';
import { slugify } from '../lib/slugify.mjs';

const json = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const data = json('data/travel-alerts.json');
const places = json('src/i18n/places.json');
const countries = json('data/countries.json').countries;
const LANGS = ['en', 'ko', 'ja', 'es', 'zh'];
const url = (lang, p) => `${BASE}/${lang === 'en' ? '' : `${lang}/`}${p}${p ? '/' : ''}`;
const has = (html) => /<aside[^>]*class="[^"]*\btravel-alert\b/.test(html);

const head = (dir, f) => fs.readFileSync(path.join(ROOT, dir, f), 'utf8').split(/\r?\n---/)[0];
const val = (h, k) => new RegExp(`^${k}:\\s*["']?([^"'\\r\\n]+)`, 'm').exec(h)?.[1].trim() ?? '';
const day = Math.floor(Date.now() / 86_400_000);
const dateOf = (n) => new Date((day + n) * 86_400_000).toISOString().slice(0, 10);
// A week clear of both ends, so a page built yesterday agrees.
const weekAgo = dateOf(-7);
const inAWeek = dateOf(7);

const fails = [];
let read = 0;
async function look(lang, p, want, place) {
  const u = url(lang, p);
  const res = await fetch(u).catch((e) => ({ ok: false, status: e.message }));
  if (!res.ok) { fails.push(`${u} → ${res.status}`); return ''; }
  const html = await res.text();
  read += 1;
  if (has(html) !== want) fails.push(`${u} — 경보 줄이 ${want ? '없다' : '있으면 안 되는데 있다'}`);
  else if (want) {
    const label = travelAlertText({ level: data.alerts[place].level, place: lang === 'en' ? place : places[place]?.[lang] ?? place, date: '', lang }).label;
    if (!html.includes(label)) fails.push(`${u} — 경보 줄이 「${label}」로 시작하지 않는다`);
  }
  return html;
}

const warned = [...warnedCountries(data)];
const jobs = [];
const ids = []; // every guide of a warned place, for the home page's picks
for (const name of warned) {
  const c = countries.find((x) => x.name === name);
  const mine = fs.readdirSync(path.join(ROOT, 'src/content/posts')).filter((f) => f.endsWith('.md'))
    .map((f) => ({ id: f.slice(0, -3), h: head('src/content/posts', f) }))
    .filter((p) => val(p.h, 'country') === name && val(p.h, 'draft') !== 'true' && val(p.h, 'pubDate').slice(0, 10) < weekAgo);
  ids.push(...mine.map((p) => p.id));
  const isEvent = (p) => val(p.h, 'category') === 'event';
  const endOf = (p) => (val(p.h, 'eventEndDate') || val(p.h, 'eventStartDate')).slice(0, 10);
  const guide = mine.filter((p) => !isEvent(p));
  const over = mine.filter((p) => isEvent(p) && endOf(p) && endOf(p) < weekAgo);
  const ahead = mine.filter((p) => isEvent(p) && endOf(p) > inAWeek);
  const trip = fs.readdirSync(path.join(ROOT, 'src/content/itineraries')).filter((f) => val(head('src/content/itineraries', f), 'country') === name)[0];
  const pages = [`essentials/${c.slug}`, `destinations/${c.slug}`, `tools/when-to-go/${c.slug}`, `tools/esim/${c.slug}`, `regions/${slugify(val(guide[0]?.h ?? '', 'region') || c.regions[0])}`,
    ...(trip ? [`itinerary/${trip.slice(0, -3)}`] : []), ...(guide.length ? [`posts/${guide[day % guide.length].id}`] : []), ...(ahead.length ? [`posts/${ahead[day % ahead.length].id}`] : [])];
  for (const lang of LANGS) {
    for (const p of pages) jobs.push([lang, p, true, name]);
    if (over.length) jobs.push([lang, `posts/${over[day % over.length].id}`, false, name]);
  }
}
// Somewhere else: no strip.
const calm = countries.find((c) => c.active !== false && !warned.includes(c.name));
for (const lang of LANGS) for (const p of [`essentials/${calm.slug}`, `destinations/${calm.slug}`]) jobs.push([lang, p, false, calm.name]);
for (const lang of LANGS) jobs.push([lang, '', false, 'home'], [lang, 'tools/when-to-go', false, 'table']);

let i = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (i < jobs.length) {
    const [lang, p, want, place] = jobs[i++];
    const html = await look(lang, p, want, place);
    if (!html) continue;
    if (p.startsWith('essentials/') && /<details class="ess-more"[^>]*\sopen\b/.test(html) !== want) fails.push(`${url(lang, p)} — 안전 문단이 ${want ? '접혀 있다' : '경보도 없는데 펼쳐져 있다'}`);
    if (p === 'tools/when-to-go') {
      for (const name of warned) {
        const c = countries.find((x) => x.name === name);
        const row = html.split('<section class="wtgi-row').find((r) => new RegExp(`/tools/when-to-go/${c.slug}/?"`).test(r));
        if (!row?.includes(travelAlertTag(lang))) fails.push(`${url(lang, p)} — ${name} 줄에 경보 표시가 없다`);
        else if (/\bb-(good|fine|fair|harsh)\b/.test(row)) fails.push(`${url(lang, p)} — ${name} 에 아직 "가기 좋음" 판정이 있다`);
      }
      continue;
    }
    if (p !== '') continue;
    const picks = html.slice(html.indexOf('sec-monthly')).split('</section>')[0];
    const sent = ids.filter((id) => picks.includes(`/posts/${id}/`));
    if (sent.length) fails.push(`${url(lang, '')} — 홈의 이달 행사가 경보가 걸린 곳을 권한다: ${sent.join(', ')}`);
    const pills = html.slice(html.indexOf('data-month-pills'), html.indexOf('hv3-foot'));
    for (const name of warned) if (pills.includes(`data-slug="${countries.find((x) => x.name === name).slug}"`)) fails.push(`${url(lang, '')} — 홈이 ${name} 을 이달의 여행지로 권한다`);
  }
}));
if (!read) fails.push('한 쪽도 못 읽었다');
for (const f of fails) console.log(`✗ ${f}`);
verdict(`여행 경보 줄: 경보가 걸린 곳 ${warned.length} · 읽은 쪽 ${read}/${jobs.length} · ${fails.length ? `문제 ${fails.length}건` : '정상'}`, fails.length > 0);
