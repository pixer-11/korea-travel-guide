// ─────────────────────────────────────────────────────────────
//  BING URL SUBMISSION — direct submission on top of IndexNow.
//
//  Bing's IndexNow Insights on 2026-10-10: 33.4K URLs submitted, 2.6K
//  crawled, 2K indexed. IndexNow tells Bing a URL exists; it does not make
//  Bing fetch it. The URL Submission API is the other door, with its own
//  adaptive per-site quota (100/day and 2,200/month for this site on
//  2026-10-10), and URLs that go through it are fetched with priority. Bing
//  is the one search engine sending clicks (257/week) and its AI Performance
//  report shows 6 of the 7 most-cited pages are Japanese, so the order of
//  worth is: events starting soon (en + ja), then every Japanese post, then
//  English, then zh/es/ko. A day index rotates a window of the day's quota
//  through that pool, like the Search Console list; nothing is written to
//  disk and nothing is submitted twice until the pool has cycled.
//
//  Never throws out of the script: a refused batch is a warning line, the
//  IndexNow job that hosts it stays green.
// ─────────────────────────────────────────────────────────────
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// No gray-matter here on purpose: indexnow.yml runs without npm ci
// (scripts/workflow-deps.test.mjs guards that), so the front matter is cut
// out with the fence regex alone. Only four scalar keys are read.
const frontmatterOf = (raw) => {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  return m ? m[1] : null;
};

export const SITE = 'https://wanderatlasguides.com/';
const API = 'https://ssl.bing.com/webmaster/api.svc/json';
export const ROTATION_ANCHOR = '2026-10-10';
export const MAX_PER_RUN = 100;
export const EVENT_HORIZON_DAYS = 60;
const LANGS = ['ja', 'en', 'zh', 'es', 'ko'];

const field = (fm, key) => {
  const m = new RegExp(`^${key}:[ \\t]*(?:'((?:[^']|'')*)'|"([^"]*)"|([^\\n]+))`, 'm').exec(fm);
  return m ? (m[1]?.replace(/''/g, "'") ?? m[2] ?? m[3] ?? '').trim() : '';
};
const day = (s) => (s ? String(s).slice(0, 10) : '');

/** Live posts with the languages that have a translation file. */
export function loadPostsForBing(contentDir) {
  const postsDir = join(contentDir, 'posts');
  const out = [];
  for (const f of readdirSync(postsDir)) {
    if (!f.endsWith('.md')) continue;
    let fm;
    try { fm = frontmatterOf(readFileSync(join(postsDir, f), 'utf8')); } catch { continue; }
    if (!fm || /^draft:\s*true\s*$/m.test(fm)) continue;
    const slug = f.replace(/\.md$/, '');
    const langs = ['en', ...['ja', 'zh', 'es', 'ko'].filter((l) => existsSync(join(contentDir, 'i18n', l, `${slug}.md`)))];
    out.push({ slug, category: field(fm, 'category'), pubDate: day(field(fm, 'pubDate')), eventStartDate: day(field(fm, 'eventStartDate')), langs });
  }
  return out;
}

export const postUrl = (slug, lang) => `${SITE}${lang === 'en' ? '' : lang + '/'}posts/${slug}/`;

/** Ordered pool of URLs for a given day. Pure. */
export function bingSubmitPool(posts, today) {
  const horizon = addDays(today, EVENT_HORIZON_DAYS);
  const isSoonEvent = (p) => p.category === 'event' && p.eventStartDate && p.eventStartDate >= today && p.eventStartDate <= horizon;
  const isOverEvent = (p) => p.category === 'event' && p.eventStartDate && p.eventStartDate < today;
  const byNewest = (a, b) => b.pubDate.localeCompare(a.pubDate) || a.slug.localeCompare(b.slug);
  const live = posts.filter((p) => !isOverEvent(p));
  const tiers = [], seen = new Set();
  const add = (u) => { if (!seen.has(u)) { seen.add(u); tiers.push(u); } };
  const soon = live.filter(isSoonEvent).sort((a, b) => a.eventStartDate.localeCompare(b.eventStartDate) || a.slug.localeCompare(b.slug));
  for (const lang of ['en', 'ja']) for (const p of soon) if (p.langs.includes(lang)) add(postUrl(p.slug, lang));
  const newest = [...live].sort(byNewest);
  for (const lang of LANGS) for (const p of newest) if (p.langs.includes(lang)) add(postUrl(p.slug, lang));
  return tiers;
}

// ── Lanes (12-01) ─────────────────────────────────────────────
// One rotation over the whole pool made the order above decorative: 100 a
// day through 16,720 URLs reaches the front — the events starting soon —
// once every 167 days. On 12-01 the day's 100 were place guides published in
// August, while 463 events starting within 60 days waited. So the day is cut
// into lanes, each rotating on its own:
//   1. guides published in the last FRESH_DAYS days, every language, Chinese
//      first — a guide is fetched the week it appears, not by luck;
//   2. events starting within EVENT_HORIZON_DAYS, in Chinese, Japanese,
//      English and Spanish — the languages that click on Bing (08-28..11-27,
//      event guides: zh 1,097 clicks, ja 648, en 327; China-hosted tournament
//      guides earned 270 of their 375 in Chinese);
//   3. the rest of the pool, as before.
// A lane that has fewer URLs than its share passes the rest down.
// Each post's languages stay together (zh, ja, … for one guide, then the
// next): ordered language by language, a day's window landed wholly inside
// Spanish and Korean and sent no Chinese at all (simulated 12-01). Korean is
// left to the general lane — 47 of ~2,800 Bing clicks.
export const FRESH_DAYS = 4;
export const FRESH_SHARE = 50;
export const GENERAL_SHARE = 10;
export const FRESH_LANGS = ['zh', 'ja', 'en', 'es'];
// zh + ja are 63% of all Bing clicks and nearly all of the event clicks; at
// ~40 a day the lane cycles in about three weeks, two or three times inside
// an event's 60-day horizon. en/es of an event go out in the fresh lane.
export const EVENT_LANGS = ['zh', 'ja'];

const dayIndexOf = (today) => Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${ROTATION_ANCHOR}T00:00:00Z`)) / 86400e3);

/** `n` items of `list`, a window that moves by `n` each day. */
function rotate(list, n, dayIndex) {
  if (!list.length || n <= 0) return [];
  const k = Math.min(n, list.length);
  const start = ((dayIndex * k) % list.length + list.length) % list.length;
  return Array.from({ length: k }, (_, i) => list[(start + i) % list.length]);
}

/** The three lanes for a day, each an ordered list of URLs. Pure. */
export function bingSubmitLanes(posts, today) {
  const horizon = addDays(today, EVENT_HORIZON_DAYS);
  const freshFrom = addDays(today, -FRESH_DAYS);
  const isOverEvent = (p) => p.category === 'event' && p.eventStartDate && p.eventStartDate < today;
  const live = posts.filter((p) => !isOverEvent(p));
  const fresh = live.filter((p) => p.pubDate && p.pubDate >= freshFrom && p.pubDate <= today)
    .sort((a, b) => b.pubDate.localeCompare(a.pubDate) || a.slug.localeCompare(b.slug));
  const soon = live.filter((p) => p.category === 'event' && p.eventStartDate && p.eventStartDate >= today && p.eventStartDate <= horizon)
    .sort((a, b) => a.eventStartDate.localeCompare(b.eventStartDate) || a.slug.localeCompare(b.slug));
  const byLang = (list, langs) => list.flatMap((p) => langs.filter((l) => p.langs.includes(l)).map((l) => postUrl(p.slug, l)));
  return {
    fresh: byLang(fresh, FRESH_LANGS),
    events: byLang(soon, EVENT_LANGS),
    general: bingSubmitPool(posts, today),
  };
}

/** Today's `quota` URLs: fresh guides, then soon events, then the rest, each lane rotating by day. */
export function pickBingSubmissions(posts, today, quota) {
  const total = Math.min(Math.max(0, quota | 0), MAX_PER_RUN);
  if (!total) return [];
  const lanes = bingSubmitLanes(posts, today);
  const dayIndex = dayIndexOf(today);
  const out = [], seen = new Set();
  const takeFrom = (list, n) => {
    const fresh = list.filter((u) => !seen.has(u));
    for (const u of rotate(fresh, n, dayIndex)) { seen.add(u); out.push(u); }
  };
  takeFrom(lanes.fresh, Math.min(FRESH_SHARE, total));
  takeFrom(lanes.events, total - out.length - Math.min(GENERAL_SHARE, total - out.length));
  takeFrom(lanes.general, total - out.length);
  // Small pools: whatever room is left goes back to the event lane.
  if (out.length < total) takeFrom(lanes.events, total - out.length);
  return out;
}

/** { daily, monthly } remaining, or null when the call fails. */
export async function getSubmissionQuota(key, fetchImpl = fetch) {
  const r = await fetchImpl(`${API}/GetUrlSubmissionQuota?siteUrl=${encodeURIComponent(SITE)}&apikey=${encodeURIComponent(key)}`);
  if (!r.ok) throw new Error(`GetUrlSubmissionQuota: HTTP ${r.status}`);
  const d = (await r.json())?.d;
  if (!d || typeof d !== 'object') throw new Error('GetUrlSubmissionQuota: no quota object');
  return { daily: Number(d.DailyQuota ?? d.dailyQuota ?? 0), monthly: Number(d.MonthlyQuota ?? d.monthlyQuota ?? 0) };
}

/** One batch. Bing answers 200 with {"d":null} on success. */
export async function submitUrlBatch(key, urls, fetchImpl = fetch) {
  const r = await fetchImpl(`${API}/SubmitUrlBatch?apikey=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ siteUrl: SITE, urlList: urls }),
  });
  const text = await r.text().catch(() => '');
  if (!r.ok) throw new Error(`SubmitUrlBatch: HTTP ${r.status} ${text.slice(0, 200)}`);
  return urls.length;
}

function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
