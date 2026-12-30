// The live checks (scripts/live/) run on a Linux runner twice a day, never in
// CI — so CI is the only place a broken one can be caught before the schedule
// finds it. Codex, 10-01: one of them did not even parse ("const BASE = BASE"),
// and three read the repo from C:/Users/... , a path the runner does not have.
//   node --test scripts/live-scripts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('./live/', import.meta.url));
const files = readdirSync(DIR).filter((f) => f.endsWith('.mjs'));

test('there are live checks to look at', () => {
  assert.ok(files.length >= 10, `only ${files.length} files in scripts/live`);
});

test('every live check parses', () => {
  const bad = files.filter((f) => spawnSync(process.execPath, ['--check', DIR + f]).status !== 0);
  assert.deepEqual(bad, []);
});

test('no live check reads from one desk', () => {
  const bad = files.filter((f) => /[A-Z]:[\\/]+Users[\\/]|LOCALAPPDATA/i.test(readFileSync(DIR + f, 'utf8')));
  assert.deepEqual(bad, [], 'use ROOT from lib.mjs (the checkout), not a Windows path');
});

// 10-01's "bot surge" (2,688 visits against 45 readers) was these checks: the
// analytics block lives in lib.mjs's launch(), so a check that starts its own
// browser is counted as a reader by every analytics the site runs.
test('every check opens its browser through lib.mjs launch()', () => {
  const own = files.filter((f) => f !== 'lib.mjs'
    && /from\s+['"]playwright|chromium\s*\.\s*launch|\.launchPersistentContext/.test(readFileSync(DIR + f, 'utf8')));
  assert.deepEqual(own, [], 'import { launch } from ./lib.mjs — it blocks Plausible, GA4 and Cloudflare Web Analytics');
  const lib = readFileSync(DIR + 'lib.mjs', 'utf8');
  assert.match(lib, /isAnalyticsRequest/, 'lib.mjs must route through lib/live-analytics-block.mjs');
  assert.match(lib, /ctx\.route\(BLOCK,/, 'the block must be installed on every context launch() hands out');
  // The route alone let half of Cloudflare's reports through (sendBeacon on leaving a page).
  assert.match(lib, /navigator\.sendBeacon = /, 'the in-page sendBeacon lock is the half the route cannot hold');
  assert.match(lib, /CF_RUM_SOURCE/);
});

// 11-04: one link of 976 got no answer once and the hubs check went red; the
// browser's request client was the one way to read a page with no second try.
test('the browser request client tries a one-off once more, and only a one-off', async () => {
  const { retryRequest } = await import('./live/lib.mjs');
  const fake = (answers) => {
    const req = { calls: 0 };
    req.get = async () => {
      const a = answers[req.calls++];
      if (a instanceof Error) throw a;
      return { status: () => a, dispose: async () => {} };
    };
    req.head = req.get;
    return retryRequest(req, { wait: async () => {} });
  };
  let r = fake([new Error('socket hang up'), 200]);
  assert.equal((await r.get('/a/')).status(), 200);
  assert.equal(r.calls, 2);
  r = fake([503, 200]);
  assert.equal((await r.head('/a/')).status(), 200);
  assert.equal(r.calls, 2);
  r = fake([404, 200]);
  assert.equal((await r.get('/a/')).status(), 404, 'a real 404 is the answer, not retried');
  assert.equal(r.calls, 1);
  r = fake([new Error('down'), new Error('down')]);
  await assert.rejects(r.get('/a/'), /down/);
  assert.equal(r.calls, 2, 'a site that is really down fails on the second try');
  assert.equal(retryRequest(r), r, 'wrapping twice is a no-op');
  assert.match(readFileSync(DIR + 'lib.mjs', 'utf8'), /retryRequest\(ctx\.request\)/, 'launch() must install it on every context');
});

test('every check run-all lists exists, and every check is listed', () => {
  const runAll = readFileSync(DIR + 'run-all.mjs', 'utf8');
  const listed = [...runAll.matchAll(/\['([\w-]+\.mjs)'/g)].map((m) => m[1]);
  assert.deepEqual(listed.filter((f) => !files.includes(f)), []);
  const unlisted = files.filter((f) => !['lib.mjs', 'run-all.mjs'].includes(f) && !listed.includes(f));
  assert.deepEqual(unlisted, [], 'a check that run-all.mjs does not list never runs on the schedule');
});

test('LIVE_ONLY with a name no check has fails: nothing looked at is not a pass', () => {
  const r = spawnSync(process.execPath, [DIR + 'run-all.mjs', 'http://127.0.0.1:9'], { env: { ...process.env, LIVE_ONLY: 'no-such-check' }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /matches no check/);
});

test('a quiet wire is not a page that has run: networkidle also waits for load', async () => {
  const { runsBeforeIdle } = await import('./live/lib.mjs');
  const calls = [];
  const page = runsBeforeIdle({
    goto: async (url, o) => { calls.push(`goto ${o?.waitUntil ?? '-'}`); return 'answer'; },
    reload: async (o) => { calls.push(`reload ${o?.waitUntil ?? '-'}`); },
    waitForLoadState: async (state) => { calls.push(state); },
  });
  assert.equal(await page.goto('x', { waitUntil: 'networkidle' }), 'answer');
  await page.reload({ waitUntil: 'networkidle' });
  await page.goto('x', { waitUntil: 'domcontentloaded' });
  await page.goto('x');
  await page.reload();
  assert.deepEqual(calls, ['goto networkidle', 'load', 'reload networkidle', 'load', 'goto domcontentloaded', 'goto -', 'reload -']);
  assert.match(readFileSync(DIR + 'lib.mjs', 'utf8'), /\n  runsBeforeIdle\(page\);/, 'every page of launch() must get it');
});

test('Cloudflare\'s counter file failing is not an error of the page', async () => {
  const { pageError } = await import('./live/lib.mjs');
  const line = (text, url = 'https://wanderatlasguides.com/ko/events/', type = 'error') => ({ type: () => type, text: () => text, location: () => ({ url }) });
  const FILE = 'https://static.cloudflareinsights.com/beacon.min.js/vce701823e78c4301a35b7e07294d87301792088814092';
  // The browser's own words for each way that file can fail (12-30).
  for (const m of [
    line(`Access to script at '${FILE}' from origin 'https://wanderatlasguides.com' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.`),
    line('Failed to load resource: net::ERR_FAILED', FILE),
    line('Failed to load resource: the server responded with a status of 503 (Service Unavailable)', FILE),
    line(`Failed to find a valid digest in the 'integrity' attribute for resource '${FILE}' with computed SHA-512 integrity '6SBS'. The resource has been blocked.`),
  ]) assert.equal(pageError(m), false, m.text());
  // The same complaints about anything else still count.
  for (const m of [
    line('Uncaught TypeError: x is not a function'),
    line('Failed to load resource: the server responded with a status of 404 ()', 'https://wanderatlasguides.com/_astro/a.js'),
    line("Access to script at 'https://wanderatlasguides.com/_astro/a.js' from origin 'null' has been blocked by CORS policy"),
    line('Failed to load resource: net::ERR_FAILED', 'https://static.cloudflareinsights.com.example.org/a.js'),
    { type: () => 'error', text: () => 'no place given', location: () => undefined },
  ]) assert.equal(pageError(m), true, m.text());
  assert.equal(pageError(line('just a note', undefined, 'warning')), false);
});

test('every live check that counts console errors asks pageError()', () => {
  const counting = files.filter((f) => f !== 'lib.mjs' && /\.on\(\s*['"]console['"]/.test(readFileSync(DIR + f, 'utf8')));
  assert.ok(counting.length >= 5, `only ${counting.length} checks listen to the console: is the pattern still right?`);
  const bad = counting.filter((f) => /type\(\)\s*===?\s*['"]error['"]/.test(readFileSync(DIR + f, 'utf8')));
  assert.deepEqual(bad, [], 'these count a line of Cloudflare\'s counter as the page\'s own error');
});
