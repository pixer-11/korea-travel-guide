// Shared by the live browser checks in scripts/live/ (2026-10-01, owner:
// "검증할 때마다 오류가 새로 생기잖아" → the checks built by hand that week now
// run on a schedule, against the live site, by live-checks.yml).
//
// - BASE: the site under test (argv[2], else LIVE_BASE, else production).
// - launch(): Chrome on the GitHub runner (preinstalled, nothing to download),
//   Edge on a Windows desk, or PW_CHANNEL. Every page it opens has the
//   analytics endpoints blocked — the checks open hundreds of pages, and
//   Plausible / GA4 / Cloudflare Web Analytics must not count them as readers
//   (the site's own visits were once 78% of its pageviews; on 10-01 these
//   checks WERE the day's "bot surge" — lib/live-analytics-block.mjs).
//   Every check must open its browser through launch(): a script that calls
//   chromium.launch() itself is counted by all three (live-scripts.test.mjs).
import { chromium } from 'playwright-core';
import path from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isAnalyticsRequest, CF_RUM_SOURCE } from '../lib/live-analytics-block.mjs';
import { notShipped } from '../lib/reaches-site.mjs';
import { shiftClock } from '../lib/shift-clock.cjs';

/** The repository root, wherever it is checked out (a Windows desk or the Linux runner). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const BASE = (process.argv[2] || process.env.LIVE_BASE || 'https://wanderatlasguides.com').replace(/\/$/, '');

/** While working on one screen: ONLY=posts/ node scripts/live/phone-fit.mjs http://localhost:4400 */
export const chosen = (paths) => (process.env.ONLY ? paths.filter((p) => new RegExp(process.env.ONLY).test(p)) : paths);

/**
 * Two event guides as paths: one still ahead with its venue and ticket page under the
 * date, one finished with the next event there. They open on lines no other page has
 * and no check had ever read one (2026-12-24).
 */
export function eventGuides(now = Date.now()) {
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const dir = path.join(ROOT, 'src', 'content', 'posts');
  const rows = readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const h = readFileSync(path.join(dir, f), 'utf8').split(/\r?\n---/)[0];
    const val = (k) => new RegExp(`^${k}:\\s*["']?([^"'\\r\\n]+)`, 'm').exec(h)?.[1].trim() ?? '';
    return { id: f.slice(0, -3), draft: val('draft') === 'true', on: val('pubDate').slice(0, 10), start: val('eventStartDate').slice(0, 10), end: (val('eventEndDate') || val('eventStartDate')).slice(0, 10), venue: val('eventVenue'), full: /^eventOffers:(?:\r?\n +.*)*?\r?\n +url:/m.test(h), recurring: val('eventRecurring') === 'true' };
  }).filter((r) => r.start && !r.draft && r.on < day(now - 3 * 86_400_000));
  // Clear of both ends, so a page built yesterday agrees.
  const ahead = rows.filter((r) => r.end > day(now + 3 * 86_400_000) && r.venue && r.full).sort((a, b) => b.venue.length - a.venue.length || a.id.localeCompare(b.id))[0];
  const over = rows.filter((r) => r.end < day(now - 3 * 86_400_000) && r.recurring).sort((a, b) => b.end.localeCompare(a.end) || a.id.localeCompare(b.id))[0];
  return [ahead, over].filter(Boolean).map((r) => `posts/${r.id}`);
}

const BLOCK = (url) => isAnalyticsRequest(url.href);

// The same one-off for the checks' plain fetch(). 2026-10-29 03:4x KST: the
// home check died on "fetch failed / ECONNRESET" and the essentials topics
// check read one link as status 0 (/zh/essentials/united-kingdom/) — both
// passed on rerun minutes later, the link answered 200. A request that never
// got an answer (a thrown network error, not an HTTP status) is tried once
// more after 3 s; a site that is really down fails twice. Every check imports
// this file, so all of them get it.
// A 5xx answer is the same one-off and gets the same second try (2026-11-04
// 05:1x KST: /zh/destinations/mexico/ and /ko/tools/esim/china/ answered 500
// once in a run of ~850 menu and home links, 200 on every request after —
// those pages are static files the worker never touches). page.goto below
// already retried an error status; plain fetch did not.
if (!globalThis.fetch.__waRetry) {
  const plain = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    try {
      const res = await plain(input, init);
      // Reads only: a POST (the signup Origin check) is never sent twice.
      const method = String(init?.method || input?.method || 'GET').toUpperCase();
      if (res.status < 500 || init?.signal?.aborted || (method !== 'GET' && method !== 'HEAD')) return res;
      console.log(`  (error response ${res.status}, trying once more: ${input?.url ?? input})`);
      // The first answer is closed, and the wait ends with the caller's own
      // time limit (deployLag's 15 s), not 5 s past it (Codex, 11-04).
      await res.body?.cancel().catch(() => {});
      await new Promise((r) => {
        const t = setTimeout(r, 5_000);
        init?.signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
      });
      return plain(input, init);
    } catch (e) {
      if (e?.name === 'AbortError' || init?.signal?.aborted) throw e;
      console.log(`  (no answer: ${e?.cause?.code || e?.message}, trying once more: ${input?.url ?? input})`);
      await new Promise((r) => setTimeout(r, 3_000));
      return plain(input, init);
    }
  };
  globalThis.fetch.__waRetry = true;
}

// One slow page load is not a broken site. 2026-10-10 22:47 KST: the header
// check's first page.goto hit Playwright's 30 s limit once, the other 22
// checks — the same pages included — passed, and an alert went out for
// nothing. A navigation that times out is tried once more with 60 s; a page
// that is really down or hanging times out twice and still fails.
// A connection that ended without a page — the one-offs, not a missing page.
// CLOSED joined RESET on 11-05 (the eSIM check, see below).
const isBlip = (e) => /ERR_HTTP_RESPONSE_CODE_FAILURE|ERR_CONNECTION_(?:RESET|CLOSED)|ERR_EMPTY_RESPONSE/.test(e?.message || '');

// Cloudflare puts its visitor counter into every page it serves, and it serves that
// file too. On 2026-12-30 (17:45 and 18:07 KST) the file reached some of the runner's
// browsers without its CORS header: two checks red on both looks, three others that
// count the same lines green in between, and 104 right answers of 104 on a runner a few
// minutes later. A page whose counter does not load works as before, so a line about
// that one file, however it failed, is not an error of the page.
// analytics-silence.mjs opens the file itself and says when it did not come.
const COUNTER = 'https://static.cloudflareinsights.com/';
export const aboutCounter = (m) => m.text().includes(COUNTER) || String(m.location()?.url ?? '').startsWith(COUNTER);
/** A console line the checks may count: an error, and the page's own. */
export const pageError = (m) => m.type() === 'error' && !aboutCounter(m);

// "networkidle" says the wire has been quiet for half a second, not that the page has
// run. On a busy machine its scripts are still waiting for their turn, and a check that
// clicks right away clicks nothing: eSIM twice and the regions finder once in the 12-30
// rehearsals; at a sixth of this PC's speed the document was still "loading". "load"
// comes after the page's own scripts, so both are waited for.
export function runsBeforeIdle(page) {
  for (const name of ['goto', 'reload']) {
    const go = page[name].bind(page);
    page[name] = async (...args) => {
      const res = await go(...args);
      const opts = args.at(-1);
      if (opts?.waitUntil === 'networkidle') await page.waitForLoadState('load', { timeout: opts.timeout });
      return res;
    };
  }
  return page;
}

function retrySlowGoto(page) {
  if (page.__waRetry) return page;
  page.__waRetry = true;
  runsBeforeIdle(page);
  const goto = page.goto.bind(page);
  page.goto = async (url, opts = {}) => {
    try {
      return await goto(url, opts);
    } catch (e) {
      // An error status with no page is the other one-off: /ja/essentials/
      // answered one at 03:58 KST on 10-28 and 200 every time after, while the
      // other pages of the same run passed. Tried once more; a page that is
      // really missing answers the same twice and still fails.
      const blip = isBlip(e);
      if (e?.name !== 'TimeoutError' && !blip) throw e;
      console.log(`  (${blip ? 'error response' : 'slow load'}, trying once more: ${url})`);
      if (blip) await new Promise((r) => setTimeout(r, 5_000));
      // The timed-out load is still in flight; going to the same URL over it
      // is answered net::ERR_ABORTED. Clear it first.
      await goto('about:blank').catch(() => {});
      const again = { ...opts, timeout: Math.max(60_000, opts.timeout || 0) };
      try {
        return await goto(url, again);
      } catch (e2) {
        // 2026-11-05 01:54 KST: /ja/tools/esim/south-korea/ timed out, and the
        // retry fired at once into ERR_CONNECTION_CLOSED — two failures inside
        // a few seconds, as the 15:37 UTC publish's deploy went live (build
        // done 16:56), 200 in all five languages minutes later. A dropped
        // connection after a slow load gets one last try 10 s on; a site that
        // is really down is still down then, and fails.
        if (!isBlip(e2)) throw e2;
        console.log(`  (connection dropped on the retry, last try in 10 s: ${url})`);
        await new Promise((r) => setTimeout(r, 10_000));
        await goto('about:blank').catch(() => {});
        return goto(url, again);
      }
    }
  };
  return page;
}

// The third way a check reads a page: the browser's own request client
// (ctx.request — page.request is the same object), which the link sweeps use.
// 2026-11-04 16:2x KST: one of 976 links in the hubs check came back with no
// answer, /ko/posts/seoul-exo-planet-6-exhorizon-dot-encore-concert/, and
// answered 200 three times a minute later. fetch and goto above already gave
// that one-off a second try; this client did not. Same rule: no answer or a
// 5xx is tried once more, a link that is really broken answers the same twice.
export function retryRequest(req, { wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!req || req.__waRetry) return req;
  req.__waRetry = true;
  for (const m of ['get', 'head']) {
    const call = req[m].bind(req);
    req[m] = async (url, opts) => {
      try {
        const res = await call(url, opts);
        if (res.status() < 500) return res;
        console.log(`  (error response ${res.status()}, trying once more: ${url})`);
        await res.dispose().catch(() => {});
        await wait(5_000);
      } catch (e) {
        console.log(`  (no answer: ${String(e?.message).split('\n')[0]}, trying once more: ${url})`);
        await wait(3_000);
      }
      return call(url, opts);
    };
  }
  return req;
}

/**
 * What makes the page wider than the screen, for the line a failing check prints.
 * "zh 1024px 41px too wide" came from the Linux runner twice on 2026-12-26 and from
 * no other machine, and the number alone did not say where to look.
 * @returns {Promise<string>} '' when nothing sticks out
 */
export const sticksOut = (page) => page.evaluate(() => {
  const edge = document.documentElement.scrollWidth;
  if (edge <= innerWidth) return '';
  const clipped = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false; };
  const out = [...document.body.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right + scrollX > innerWidth + 1 && !clipped(e); });
  const deepest = out.filter((e) => !out.some((o) => o !== e && e.contains(o)));
  return (deepest.length ? deepest : out).slice(0, 3).map((e) => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className ?? '').trim().replace(/\s+/g, '.').slice(0, 50)} in ${String(e.parentElement?.className?.baseVal ?? e.parentElement?.className ?? '').slice(0, 40)} ${Math.round(r.left)}~${Math.round(r.right)} (${s.fontSize}, ${s.whiteSpace}) "${(e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  }).join(' | ') || `nothing visible past the edge (${edge}px)`;
});

export async function launch() {
  const channel = process.env.PW_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome');
  // On Windows over HTTP/2: from that PC's line HTTP/3 to our own site breaks off (ERR_QUIC_PROTOCOL_ERROR,
  // pictures that never arrive), and two checks went red on 2027-01-02 while curl and the same pages without
  // HTTP/3 were fine. The checks are about the page, not about that line.
  const b = await chromium.launch({ channel, args: process.platform === 'win32' ? ['--disable-quic'] : [] });
  const newContext = b.newContext.bind(b);
  // A reader's browser, not "HeadlessChrome". Since 10-14 Travelpayouts'
  // widget host (tpemd.com) answers a HeadlessChrome UA with 403 text/plain,
  // which the browser drops as ERR_BLOCKED_BY_ORB — the flights search widget
  // never appeared and the phone check went red, while every real Android and
  // iPhone browser still got the widget (checked by UA, 10-15). The checks
  // stand in for readers, so they say what a reader's browser says.
  const major = String(b.version()).split('.')[0];
  const READER_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  b.newContext = async (opts) => {
    const ctx = await newContext({ userAgent: READER_UA, ...opts });
    // Answered empty rather than aborted: an aborted request prints "Failed to
    // load resource" in the console, which the checks read as a page error
    // (first scheduled run, 10-01: two checks red for our own blocking).
    await ctx.route(BLOCK, (r) => r.fulfill({ status: 204, body: '', headers: { 'access-control-allow-origin': '*' } }));
    // A rehearsal of another day: the page's clock moves with this process's own.
    if (globalThis.__waClock) await ctx.addInitScript(shiftClock, globalThis.__waClock);
    // GA4's snippet also honours this flag (BaseLayout), a second lock.
    await ctx.addInitScript(() => { try { localStorage.setItem('plausible_ignore', 'true'); } catch {} });
    // Cloudflare's beacon reports with sendBeacon as the page is hidden or left,
    // and the route above answered only half of those (measured 10-02). Swallow
    // that one call in the page; everything else sendBeacon/XHR does is untouched.
    await ctx.addInitScript((src) => {
      const rum = new RegExp(src);
      const isRum = (u) => { try { return rum.test(new URL(String(u), location.href).href); } catch { return false; } };
      // How many reports this page tried to send — analytics-silence.mjs reads it
      // to prove the beacon was running and was stopped, not merely absent.
      window.__waMutedBeacons = 0;
      const send = navigator.sendBeacon && navigator.sendBeacon.bind(navigator);
      if (send) navigator.sendBeacon = (u, d) => (isRum(u) ? (window.__waMutedBeacons++, true) : send(u, d));
      const open = XMLHttpRequest.prototype.open;
      const xsend = XMLHttpRequest.prototype.send;
      const muted = new WeakSet();
      XMLHttpRequest.prototype.open = function (m, u, ...rest) { if (isRum(u)) muted.add(this); return open.call(this, m, u, ...rest); };
      XMLHttpRequest.prototype.send = function (...a) { if (muted.has(this)) { window.__waMutedBeacons++; return undefined; } return xsend.apply(this, a); };
    }, CF_RUM_SOURCE);
    ctx.on('page', retrySlowGoto);
    retryRequest(ctx.request);
    const newPage = ctx.newPage.bind(ctx);
    ctx.newPage = async () => retrySlowGoto(await newPage());
    return ctx;
  };
  b.newPage = async (opts) => {
    const ctx = await b.newContext(opts);
    const page = await ctx.newPage();
    page.on('close', () => ctx.close().catch(() => {}));
    return page;
  };
  return b;
}

/**
 * A page the checkout has but the live site answers 404 for: broken, or just
 * not deployed yet? The checks list pages from the repository, and the
 * scheduled run can start in the hour between a publish commit and its deploy
 * (10-02: Germany's essentials, committed 14:44 UTC, live 15:47, checked 15:03).
 * A WARN instead of a failure needs proof, all four (Codex, 10-03: a missing
 * hub link alone is not proof — a page and its link can break together):
 *  - the live site's build stamp (dist/build.txt, build-check.yml) is a commit
 *    made BEFORE the checkout's commit — the deploy is behind;
 *  - something that reaches the site changed in between (12-26: a bot's note
 *    turned a real failure into a warning; lib/reaches-site.mjs);
 *  - the checkout's commit is under 3 hours old — a deploy normally lands
 *    within one, so an older gap is a stuck deploy, which must fail;
 *  - the live hub does not link the page yet.
 * Anything unreadable (no stamp, timeout) keeps it a failure.
 * @param {string} path  e.g. "ko/essentials/germany/"
 */
const GRACE_S = Number(process.env.LIVE_GRACE_S) || 3 * 3600; // env only for the test of this rule
const timed = (url) => fetch(url, { signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
let lagMemo;
export function deployLag() {
  lagMemo ??= (async () => {
    const [sha, liveAt] = (await timed(`${BASE}/build.txt`)).trim().split(/\s+/).map((x, i) => (i ? Number(x) : x));
    let mineAt = NaN;
    try { mineAt = Number(execSync('git log -1 --format=%ct', { cwd: ROOT }).toString().trim()); } catch { /* no git */ }
    const newer = Number.isFinite(liveAt) && Number.isFinite(mineAt) && liveAt < mineAt && Date.now() / 1000 - mineAt < GRACE_S;
    const waiting = newer ? notShipped(sha, ROOT) : [];
    return { lag: newer && (waiting === null || waiting.length > 0), liveAt, mineAt, waiting };
  })();
  return lagMemo;
}
/** Is a change of the files `about` matches still on its way to the site? (Yes when git cannot tell.) */
export async function onItsWay(about) {
  const { lag, waiting } = await deployLag();
  return lag && (waiting === null || waiting.some((f) => about.test(f)));
}
const hubCache = new Map();
export async function notLiveYet(path) {
  if (!(await deployLag()).lag) return false;
  const hub = path.replace(/[^/]+\/?$/, '');
  if (!hubCache.has(hub)) hubCache.set(hub, timed(`${BASE}/${hub}`));
  const html = await hubCache.get(hub);
  if (!html) return false; // no hub to judge by: keep it a failure
  return !html.includes(`href="/${path.replace(/\/$/, '')}`);
}

/** Mark the run failed (exit code 1) when `bad` is truthy, after printing `line`. */
export function verdict(line, bad) {
  console.log(line);
  if (bad) process.exitCode = 1;
}
