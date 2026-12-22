#!/usr/bin/env node
// Pulls yesterday's Cloudflare Web Analytics (RUM) for the account and sends a
// summary to Telegram. Runs in CI (env from GitHub secrets). A collector that
// comes back empty is reported, not fatal; a send Telegram refused IS fatal,
// or the job goes green on a report nobody received.
import { exitIfSlotServed } from './lib/slot-served.mjs';
import { headlineLines } from './lib/report-headline.mjs';
import { sendTelegram } from './lib/telegram.mjs';
import { breakdownLines, isBreakdownDay } from './lib/affiliate-breakdown.mjs';
import { searchEngineLines } from './lib/search-engine-lines.mjs';

// The report went out twice on 2026-08-29 (watchdog rescue 12:22, GitHub's
// 6.8h-late original 15:57) — a late-delivered cron must not re-send it.
await exitIfSlotServed('analytics-report.yml');

const { CF_API_TOKEN, CF_ACCOUNT_ID } = process.env;

function isoDay(offset) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString();
}
const start = isoDay(-1); // yesterday 00:00 UTC
const end = isoDay(0); // today 00:00 UTC
const dayLabel = start.slice(0, 10);

// Turn a raw URL path (e.g. "/regions/seoul/") into a readable Korean label so the
// Telegram report is skimmable instead of a wall of slugs.
const LANG = { ko: '한국어', ja: '일본어', es: '스페인어', zh: '중국어' };
const deslug = (s) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// Everything the user reads must be Korean, including place names. Reuse the
// site's own place table (src/i18n/places.json) for country/city names, and the
// Korean post translations for article titles, so the report never shows a raw
// English slug like "South Korea (국가)" or "Hanoi Hanoi Old Quarter".
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { splitFrontmatter } from './lib/frontmatter-edit.mjs';
import { fileURLToPath } from 'node:url';
import { bingLines } from './lib/bing-report.mjs';
import { audienceLines } from './lib/report-audience.mjs';
import { botSurge } from './lib/bot-surge.mjs';
import { detectBotClusters, excludeClusters } from './lib/plausible-bot-cluster.mjs';
const readJson = (rel) => {
  try { return JSON.parse(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')); }
  catch { return {}; }
};
const PLACES = readJson('../src/i18n/places.json');
const koPlace = (englishName) => PLACES[englishName]?.ko || englishName;
const I18N_KO = fileURLToPath(new URL('../src/content/i18n/ko/', import.meta.url));
function koPostTitle(slug) {
  try {
    const { fm } = splitFrontmatter(readFileSync(join(I18N_KO, `${slug}.md`), 'utf8'));
    const m = /(?:^|\n)title:[ \t]*(?:'((?:[^']|'')*)'|"([^"]*)"|([^\n]+))/.exec(fm);
    const v = m ? (m[1]?.replace(/''/g, "'") ?? m[2] ?? m[3] ?? '').trim() : '';
    return v || null;
  } catch { return null; }
}
// Cloudflare returns ISO-2 country codes; show the Korean name (fall back to the
// code for anywhere not listed).
const COUNTRY_KO = {
  KR: '대한민국', US: '미국', JP: '일본', CN: '중국', VN: '베트남', TH: '태국', GB: '영국',
  FR: '프랑스', DE: '독일', IN: '인도', SG: '싱가포르', PH: '필리핀', ID: '인도네시아',
  MY: '말레이시아', TW: '대만', HK: '홍콩', MO: '마카오', AU: '호주', NZ: '뉴질랜드',
  CA: '캐나다', ES: '스페인', IT: '이탈리아', TR: '튀르키예', AE: '아랍에미리트',
  SA: '사우디아라비아', QA: '카타르', RU: '러시아', BR: '브라질', MX: '멕시코',
  AR: '아르헨티나', CL: '칠레', CO: '콜롬비아', PE: '페루', NL: '네덜란드', BE: '벨기에',
  CH: '스위스', AT: '오스트리아', SE: '스웨덴', NO: '노르웨이', DK: '덴마크', FI: '핀란드',
  IE: '아일랜드', PT: '포르투갈', GR: '그리스', PL: '폴란드', CZ: '체코', HU: '헝가리',
  RO: '루마니아', UA: '우크라이나', IL: '이스라엘', EG: '이집트', ZA: '남아프리카공화국',
  NG: '나이지리아', KE: '케냐', PK: '파키스탄', BD: '방글라데시', LK: '스리랑카',
  NP: '네팔', MM: '미얀마', KH: '캄보디아', LA: '라오스', MN: '몽골', KZ: '카자흐스탄',
};
const koCountry = (code) => COUNTRY_KO[String(code || '').toUpperCase()] || code || '기타';
// Plausible's referrer buckets are English labels, not data we control.
const koSource = (s) => {
  const v = String(s || '').trim();
  if (!v || /^direct/i.test(v) || v === 'None') return '직접 유입';
  return v;
};
function pageLabel(path) {
  const p = (path || '/').replace(/\/+$/, '') || '/';
  if (p === '/') return '홈';
  let m;
  if ((m = p.match(/^\/(ko|ja|es|zh)$/))) return `홈 (${LANG[m[1]]})`;
  if ((m = p.match(/^\/(ko|ja|es|zh)\/(.+)/))) return `${pageLabel('/' + m[2])} · ${LANG[m[1]]}`;
  const FIXED = {
    '/flights': '항공권', '/contact': '문의', '/about': '소개·편집정책',
    '/privacy': '개인정보', '/terms': '이용약관', '/destinations': '여행지 전체',
    '/regions': '지역 전체', '/free/trip-checklist': '여행 체크리스트',
  };
  if (FIXED[p]) return FIXED[p];
  if ((m = p.match(/^\/destinations\/(.+)/))) return `${koPlace(deslug(m[1]))} (국가)`;
  if ((m = p.match(/^\/regions\/(.+)/))) return `${koPlace(deslug(m[1]))} (지역)`;
  if ((m = p.match(/^\/essentials\/(.+)/))) {
    const ESS_KO = {
      Visa: '비자·입국', Transport: '교통·이동', Money: '돈·비용',
      'Best Time To Visit': '가기 좋은 시기', Emergency: '응급·도움',
    };
    const label = deslug(m[1]);
    return `필수정보: ${ESS_KO[label] || koPlace(label)}`;
  }
  // Prefer the Korean translation's title; fall back to the slug if that post
  // hasn't been translated yet.
  if ((m = p.match(/^\/posts\/(.+)/))) return `글: ${koPostTitle(m[1]) || deslug(m[1])}`;
  return p;
}

async function report(text) {
  // DRY_RUN=1 (workflow_dispatch input `dry`): print only — for checking a
  // change to the report without a second message in the owner's Telegram.
  if (process.env.DRY_RUN === '1') { console.log('DRY_RUN — Telegram not sent.'); return; }
  if (await sendTelegram(text, { disable_web_page_preview: true })) console.log('Telegram sent.');
  else console.log('Telegram secrets missing — skipping send.');
}

// Both collectors RETURN data (or null); main() composes ONE Telegram message.
// Why two sources at all: Plausible is the real-visitor count (it skips bots and
// the owner's own visits) and the only one with behaviour — bounce, dwell time,
// affiliate clicks, referrer, and since 10-02 the readers' countries and pages;
// Cloudflare RUM sees all traffic, bots and automated browsers included, and
// its own country and page tables are shown only to explain a surge. Merging
// gives one honest picture instead of two messages the reader has to reconcile
// (headline order: lib/report-headline.mjs; lists: lib/report-audience.mjs).
async function cfReport() {
  if (!CF_API_TOKEN || !CF_ACCOUNT_ID) {
    console.error('CF_API_TOKEN / CF_ACCOUNT_ID missing.');
    return null;
  }

  const filter = `{ datetime_geq: "${start}", datetime_leq: "${end}" }`;
  const query = `{
    viewer {
      accounts(filter: { accountTag: "${CF_ACCOUNT_ID}" }) {
        totals: rumPageloadEventsAdaptiveGroups(filter: ${filter}, limit: 1) {
          count
          sum { visits }
        }
        pages: rumPageloadEventsAdaptiveGroups(filter: ${filter}, orderBy: [count_DESC], limit: 5) {
          count
          dimensions { requestPath }
        }
        countries: rumPageloadEventsAdaptiveGroups(filter: ${filter}, orderBy: [count_DESC], limit: 5) {
          count
          dimensions { countryName }
        }
      }
    }
  }`;

  let json;
  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${CF_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    json = await res.json();
  } catch (e) {
    console.error('Cloudflare fetch failed:', e.message);
    return { error: e.message };
  }

  if (json.errors || !json.data?.viewer?.accounts?.[0]) {
    const msg = JSON.stringify(json.errors || json).slice(0, 200);
    console.error('GraphQL error:', msg);
    return { error: msg };
  }

  const a = json.data.viewer.accounts[0];
  const t = a.totals?.[0] ?? { count: 0, sum: { visits: 0 } };
  const pageviews = t.count ?? 0;
  const visits = t.sum?.visits ?? 0;
  const countries = (a.countries ?? []).map((c) => `${koCountry(c.dimensions.countryName)} ${c.count}`).join(' · ') || '—';
  const pages = (a.pages ?? []).map((p) => `  • ${pageLabel(p.dimensions.requestPath)} — ${p.count}`).join('\n') || '  —';

  return { pageviews, visits, countries, pages };
}

// ── Plausible (cookieless) — detailed, event-level report incl. affiliate clicks ──
//
// Two doors into the same numbers:
//   1. Stats API v1 (Bearer key) — a BUSINESS-plan feature. The account is on
//      Starter (paid through 2027-08-17), so since the trial ended every call
//      returns 402 "does not have access". It is tried first only so that an
//      upgrade would be picked up without a code change.
//   2. The public dashboard's own query endpoint — the owner switched the
//      dashboard to public on 2026-08-17, and the browser reads it through
//      POST /api/stats/<site>/query/ with no auth. Verified 2026-08-18: same
//      visitors/bounce/duration/sources/goal counts as the dashboard shows.
//      This is what actually runs today. If the owner ever turns the public
//      toggle off, this door closes too and the report says so.
// Until 2026-08-18 the report tried door 1 alone and printed a "수집 실패 402"
// line every day for a lock that no one was going to open.
const { PLAUSIBLE_API_KEY, PLAUSIBLE_SITE_ID } = process.env;
async function pla(path) {
  const r = await fetch(`https://plausible.io/api/v1/stats/${path}`, {
    headers: { Authorization: `Bearer ${PLAUSIBLE_API_KEY}` },
  });
  if (!r.ok) throw new Error(`Plausible ${r.status}: ${(await r.text()).slice(0, 120)}`);
  return r.json();
}

// The dashboard's date_range wants explicit ISO instants; use the same UTC day
// as the Cloudflare figures so the two halves of the report describe one day.
async function plaPublic(body) {
  const site = PLAUSIBLE_SITE_ID;
  const r = await fetch(`https://plausible.io/api/stats/${encodeURIComponent(site)}/query/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (WanderAtlas daily report)' },
    body: JSON.stringify({
      site_id: site,
      date_range: [`${dayLabel}T00:00:00+00:00`, `${dayLabel}T23:59:59+00:00`],
      filters: [],
      dimensions: [],
      ...body,
    }),
  });
  if (!r.ok) throw new Error(`Plausible public ${r.status}: ${(await r.text()).slice(0, 120)}`);
  const j = await r.json();
  return j.results ?? [];
}

// Slugs of event posts, so the breakdown can tell event pages from places.
function eventSlugSet() {
  const dir = new URL('../src/content/posts/', import.meta.url);
  const set = new Set();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.md')) continue;
    const head = readFileSync(new URL(f, dir), 'utf8').slice(0, 1500);
    if (/^category:\s*["']?event["']?\s*$/m.test(head)) set.add(f.slice(0, -3));
  }
  return set;
}

async function plausibleViaPublicDashboard() {
  // Automated traffic that runs JavaScript lands in Plausible too: on 10-30, 367
  // of the 466 "real visitors" were one combination (CN · Chrome 151 · Windows ·
  // Desktop · Direct). Find such a cluster first and leave it out of every number
  // below — headline, countries, sources, pages, clicks — so the report describes
  // the people (lib/plausible-bot-cluster.mjs). A failed lookup removes nothing.
  const { clusters: botClusters, total: rawVisitors, error: clusterErr } = await detectBotClusters(plaPublic);
  if (clusterErr) console.log('bot-cluster check skipped:', clusterErr);
  const ex = excludeClusters(botClusters);
  const pq = (body) => plaPublic({ ...body, filters: [...ex, ...(body.filters || [])] });
  const [agg] = await pq({ metrics: ['visitors', 'pageviews', 'bounce_rate', 'visit_duration'] });
  const pages = await pq({ metrics: ['visitors'], dimensions: ['event:page'], pagination: { limit: 5 } });
  const sources = await pq({ metrics: ['visitors'], dimensions: ['visit:source'], pagination: { limit: 5 } });
  let clicks = 0;
  try {
    const [g] = await pq({ metrics: ['events'], filters: [['is', 'event:goal', ['Affiliate click']]] });
    clicks = g?.metrics?.[0] ?? 0;
  } catch (e) { console.log('affiliate-click metric skipped:', e.message); }
  // The readers' countries (ISO-2 codes, like Cloudflare's) — the report's
  // country line was Cloudflare's until 10-02, and on 10-01 it listed our own
  // live checks under "real visitors" (lib/report-audience.mjs).
  let countries = '';
  try {
    const rows = await pq({ metrics: ['visitors'], dimensions: ['visit:country'], pagination: { limit: 5 } });
    countries = rows.map((c) => `${koCountry(c.dimensions[0])} ${c.metrics[0]}`).join(' · ');
  } catch (e) { console.log('country breakdown skipped:', e.message); }
  // Google, every day, zero included: it left the top five sources on 09-04 and
  // nothing in the report showed it for 28 days.
  let google = null;
  try {
    const isGoogle = [['is', 'visit:source', ['Google']]];
    // A cluster is Direct-only by definition (lib/plausible-bot-cluster.mjs), so
    // excluding it never changes a Google-filtered count — the 28-day query below
    // can stay raw without mixing cleaned and raw figures (Codex 2nd pass, 10-31).
    const [gd] = await pq({ metrics: ['visitors'], filters: isGoogle });
    const [g28] = await plaPublic({
      metrics: ['visitors'], filters: isGoogle,
      date_range: [`${isoDay(-28).slice(0, 10)}T00:00:00+00:00`, `${dayLabel}T23:59:59+00:00`],
    });
    google = { day: gd?.metrics?.[0] ?? 0, d28: g28?.metrics?.[0] ?? 0 };
  } catch (e) { console.log('google-source metric skipped:', e.message); }
  // Monday: the week's affiliate clicks by page kind and top pages
  // (lib/affiliate-breakdown.mjs). A failed query costs only these lines.
  let affLines = null, searchLines = null;
  if (isBreakdownDay(new Date(), process.env.AFF_BREAKDOWN === '1')) {
    try {
      const week = [`${isoDay(-7).slice(0, 10)}T00:00:00+00:00`, `${dayLabel}T23:59:59+00:00`];
      const goal = [['is', 'event:goal', ['Affiliate click']]];
      // By page only: custom properties (placement, partner) are not in the
      // site's Plausible plan — "does not have access to the custom properties
      // feature" (dry run, 2026-12-13). The page a click came from is.
      const page = await pq({ metrics: ['events'], filters: goal, dimensions: ['event:page'], date_range: week, pagination: { limit: 200 } });
      affLines = breakdownLines({ page }, { eventSlugs: eventSlugSet(), pageLabel });
    } catch (e) { console.log('affiliate breakdown skipped:', e.message); }
    try {
      const bySource = (from, to) => pq({ metrics: ['visitors'], dimensions: ['visit:source'], date_range: [`${from}T00:00:00+00:00`, `${to}T23:59:59+00:00`], pagination: { limit: 200 } });
      searchLines = searchEngineLines(
        await bySource(isoDay(-7).slice(0, 10), dayLabel),
        await bySource(isoDay(-14).slice(0, 10), isoDay(-8).slice(0, 10)),
      );
    } catch (e) { console.log('search engine comparison skipped:', e.message); }
  }
  const [visitors = 0, pageviews = 0, bounce = 0, dur = 0] = agg?.metrics ?? [];
  // How many the exclusion actually took off the headline — before minus after,
  // not the clusters' own counts summed (one person can span combinations).
  const botRemoved = botClusters.length && typeof rawVisitors === 'number' ? Math.max(0, rawVisitors - visitors) : 0;
  return {
    visitors, pageviews, bounce, dur: Math.round(dur), clicks, affLines, searchLines, countries, google, botClusters, botRemoved,
    topSrc: sources.map((x) => `${koSource(x.dimensions[0])} ${x.metrics[0]}`).join(' · ') || '—',
    topPages: pages.map((p) => `  • ${pageLabel(p.dimensions[0])} — ${p.metrics[0]}`).join('\n') || '  —',
  };
}

async function plausibleViaStatsApi() {
  const s = encodeURIComponent(PLAUSIBLE_SITE_ID);
  const q = `site_id=${s}&period=day&date=${dayLabel}`;
  const agg = await pla(`aggregate?${q}&metrics=visitors,pageviews,bounce_rate,visit_duration`);
  const pages = await pla(`breakdown?${q}&property=event:page&metrics=visitors&limit=5`);
  const sources = await pla(`breakdown?${q}&property=visit:source&metrics=visitors&limit=5`);
  let clicks = 0;
  try {
    const g = await pla(`aggregate?${q}&metrics=events&filters=${encodeURIComponent('event:name==Affiliate click')}`);
    clicks = g.results?.events?.value ?? 0;
  } catch (e) { console.log('affiliate-click metric skipped:', e.message); }

  const R = agg.results ?? {};
  const topPages = (pages.results ?? []).map((p) => `  • ${pageLabel(p.page)} — ${p.visitors}`).join('\n') || '  —';
  const topSrc = (sources.results ?? []).map((x) => `${koSource(x.source)} ${x.visitors}`).join(' · ') || '—';
  return {
    visitors: R.visitors?.value ?? 0,
    pageviews: R.pageviews?.value ?? 0,
    bounce: R.bounce_rate?.value ?? 0,
    dur: Math.round(R.visit_duration?.value ?? 0),
    clicks,
    topSrc,
    topPages,
  };
}

async function plausibleReport() {
  if (!PLAUSIBLE_SITE_ID) {
    console.log('Plausible env missing — skipping Plausible report.');
    return null;
  }
  if (PLAUSIBLE_API_KEY) {
    try {
      const api = await plausibleViaStatsApi();
      // The readers' countries and the Google line are collected on the public
      // path only; without this, a plan where the Stats API works would drop
      // both from the report (Codex, 10-04). The public path needs no key.
      let extra = {};
      try {
        const pub = await plausibleViaPublicDashboard();
        // The Stats API path has no cluster exclusion; when the public path
        // found one, its cleaned figures are the ones that describe people.
        if (pub.botClusters?.length) return pub;
        extra = { countries: pub.countries, google: pub.google };
      }
      catch (e) { console.log('countries/google via public dashboard skipped:', e.message.slice(0, 80)); }
      return { ...api, ...extra };
    }
    catch (e) { console.log('Plausible Stats API unavailable (expected on Starter):', e.message.slice(0, 80)); }
  }
  try { return await plausibleViaPublicDashboard(); }
  catch (e) {
    console.error('Plausible report failed:', e.message);
    return { error: e.message };
  }
}

// "219초" is arithmetic the reader shouldn't have to do at a glance.
const koDuration = (s) => (s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`);

// Bing, because Bing is where the traffic is. Measured 2026-09-09: over three
// months Bing sent 106 clicks against Google's ~30, its impressions went from
// 172 to 967 a day across two weeks while Google's index stayed frozen, and none
// of it appeared in any report we had — every number we watched was Google's.
// The API key is the owner's, generated 2026-09-09 in Bing Webmaster Tools
// (Settings > API access) and kept in .env / repo secrets as BING_API_KEY.
async function bingReport() {
  const key = process.env.BING_API_KEY;
  if (!key) return { error: 'BING_API_KEY 없음' };
  // NOT process.env.SITE_URL — .env ships that as the placeholder
  // `https://example.com`, and Bing answers 400 for a property you do not own,
  // which reads as a broken key rather than a wrong site (2026-09-09).
  const site = 'https://wanderatlasguides.com';
  const call = async (method) => {
    const r = await fetch(`https://ssl.bing.com/webmaster/api.svc/json/${method}`
      + `?siteUrl=${encodeURIComponent(site)}&apikey=${encodeURIComponent(key)}`);
    if (!r.ok) throw new Error(`Bing ${method} ${r.status}`);
    return (await r.json()).d ?? [];
  };
  try {
    // Weekly bundles of queries, summed since Bing began recording — NOT a day,
    // and not a moving window: seven reports in a row (09-25..10-01) carried the
    // same figures. The block dates itself and leads with the daily totals
    // instead (lib/bing-report.mjs; dead-query guard in lib/bing-dead-queries.mjs).
    const rows = await call('GetQueryStats');
    if (!rows.length) return { error: 'Bing 응답에 검색어가 없다' };
    let daily = null;
    try { daily = await call('GetRankAndTrafficStats'); }
    catch (e) { console.log('bing daily totals skipped:', e.message); }
    return { lines: bingLines(rows, daily) };
  } catch (e) {
    return { error: e.message.slice(0, 80) };
  }
}

async function main() {
  const [cf, pl, bing] = await Promise.all([cfReport(), plausibleReport(), bingReport()]);
  const cfOk = cf && !cf.error;
  const plOk = pl && !pl.error;

  if (!cfOk && !plOk) {
    const why = [cf?.error && `CF: ${cf.error}`, pl?.error && `Plausible: ${pl.error}`]
      .filter(Boolean).join(' | ') || '설정 없음';
    // The reason reaches the log before the notice goes out: a notice Telegram
    // refuses must not take the diagnosis down with it.
    console.error(`daily report failed: ${why}`);
    await report(`📊 Wander Atlas — 일일 리포트 실패 (${dayLabel})\n${why}`);
    return;
  }

  const L = [`📊 Wander Atlas — 일일 리포트 (${dayLabel} UTC)`, ''];

  // Real visitors first, all traffic under it — see lib/report-headline.mjs.
  L.push(...headlineLines(cfOk ? cf : null, plOk ? pl : null));


  if (plOk) {
    L.push(`⏱️ 평균 체류 ${koDuration(pl.dur)} · ↩️ 이탈률 ${pl.bounce}%`);
    L.push(`🖱️ 제휴 링크 클릭 ${pl.clicks}회`);
    if (pl.affLines?.length) L.push(...pl.affLines);
    if (pl.searchLines?.length) L.push('🔎 검색엔진별 방문자 (최근 7일)', ...pl.searchLines);
  }

  // Readers' countries and pages (Plausible); Cloudflare's lists only on a surge
  // day or when Plausible failed, and labelled — lib/report-audience.mjs.
  const surge = cfOk && plOk ? botSurge(cf, pl).suspect : false;
  L.push(...audienceLines(cfOk ? cf : null, plOk ? pl : null, surge));

  // Bing sends this site more search traffic than Google does.
  if (bing?.lines?.length) {
    L.push('', ...bing.lines);
  } else if (bing?.error) {
    L.push('', `⚠️ 빙 수집 실패: ${bing.error}`);
  }

  // The daily "request indexing" list was retired 2026-10-22: 70 posts requested
  // 10-14..10-20 drew 0 crawls (URL Inspection API), and the routine that typed
  // them into Search Console was switched off. lib/index-request-list.mjs stays
  // for its tests and a manual run.

  // Surface a half-failure instead of silently dropping a section.
  if (cfOk && pl?.error) L.push('', `⚠️ 행동 통계(Plausible) 수집 실패: ${pl.error.slice(0, 80)}`, '   └ 공개 대시보드(plausible.io/wanderatlasguides.com)가 꺼졌는지 확인하세요');

  const text = L.join('\n');
  console.log(text);
  await report(text);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
