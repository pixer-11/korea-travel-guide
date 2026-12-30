// The live checks' analytics block — it must stop every counter, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isAnalyticsRequest, BLOCKED_HOSTS } from './live-analytics-block.mjs';

test('Cloudflare Web Analytics reports are stopped, on the site and on the old host', () => {
  // What the injected beacon (data-cf-beacon version 2024.11.0) actually posts to.
  assert.equal(isAnalyticsRequest('https://wanderatlasguides.com/cdn-cgi/rum?'), true);
  assert.equal(isAnalyticsRequest('https://wanderatlasguides.com/cdn-cgi/rum'), true);
  assert.equal(isAnalyticsRequest('https://cloudflareinsights.com/cdn-cgi/rum'), true);
  assert.equal(isAnalyticsRequest(new URL('http://localhost:4400/cdn-cgi/rum?x=1')), true);
});

test('Plausible and GA4 stay stopped', () => {
  assert.equal(isAnalyticsRequest('https://plausible.io/api/event'), true);
  assert.equal(isAnalyticsRequest('https://plausible.io/js/pa-8beY2XpeZiWKI7EzsoQ6f.js'), true);
  assert.equal(isAnalyticsRequest('https://www.googletagmanager.com/gtag/js?id=G-PV49V3BZWT'), true);
  assert.equal(isAnalyticsRequest('https://region1.google-analytics.com/g/collect?v=2'), true);
  assert.equal(isAnalyticsRequest('https://stats.g.doubleclick.net/g/collect'), true);
});

test('the ad network is stopped too — the checks are not readers to show ads to', () => {
  assert.equal(isAnalyticsRequest('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-5622935093030406'), true);
  assert.equal(isAnalyticsRequest('https://tpc.googlesyndication.com/sodar/sodar2.js'), true);
  assert.equal(isAnalyticsRequest('https://www.googleadservices.com/pagead/conversion.js'), true);
  assert.equal(isAnalyticsRequest('https://ep1.adtrafficquality.google/getconfig/sodar?sv=200'), true);
  assert.equal(isAnalyticsRequest('https://fundingchoicesmessages.google.com/i/pub-5622935093030406'), true);
  assert.equal(isAnalyticsRequest('https://googleads.g.doubleclick.net/pagead/ads'), true);
});

// 12-15 to 12-30: the weekly accessibility scan is the one browser that does not
// go through launch(). It loaded the real ad code, and Google's two invisible
// helper frames came back as "14 accessibility errors" three weeks running.
test('the weekly accessibility scan keeps its own Chrome off the same hosts', () => {
  const yml = readFileSync(new URL('../../.github/workflows/a11y-check.yml', import.meta.url), 'utf8');
  const rules = /"--host-resolver-rules=([^"]+)"/.exec(yml)?.[1].split(/\s*,\s*/) ?? [];
  const off = rules.map((r) => /^MAP \*(\S+) ~NOTFOUND$/.exec(r)?.[1]);
  assert.ok(!off.includes(undefined), `a rule Chrome would not read: ${rules[off.indexOf(undefined)]}`);
  // Cloudflare's report goes to the site's own origin, which no host rule can stop: its script is.
  assert.deepEqual(off.toSorted(), [...BLOCKED_HOSTS, 'cloudflareinsights.com'].toSorted());
});

test('the beacon SCRIPT is let through — an emptied one fails its integrity hash and reds the check', () => {
  assert.equal(isAnalyticsRequest('https://static.cloudflareinsights.com/beacon.min.js/v31eddc5c8b8d4a8a9d8'), false);
});

test('the site itself is never blocked', () => {
  for (const u of [
    'https://wanderatlasguides.com/',
    'https://wanderatlasguides.com/ko/my-trip/',
    'https://wanderatlasguides.com/trip-data/ko/saved-cities.json',
    'https://wanderatlasguides.com/cdn-cgi/image/width=640/wall/a.webp',
    'https://wanderatlasguides.com/cdn-cgi/rumble',
    'https://wanderatlasguides.com/posts/rum-distillery-tour/',
    'https://upload.wikimedia.org/wikipedia/commons/a.jpg',
    'https://www.google.com/maps/embed?pb=x',
    'https://notplausible.io.example.com/x',
  ]) assert.equal(isAnalyticsRequest(u), false, u);
});
