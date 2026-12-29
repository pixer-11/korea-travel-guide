import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adsAllowedOn, adsenseClient, adsEnabled, adsTxtLines, adsenseLoaderSrc } from './ads.mjs';

test('an empty data file keeps the site ad-free: no loader, no ads.txt', () => {
  const ads = JSON.parse(readFileSync(new URL('../../data/ads.json', import.meta.url), 'utf8'));
  // The committed file may be switched on later; what must hold is that an
  // empty client means nothing renders.
  const off = { ...ads, adsense: { client: '' } };
  assert.equal(adsenseClient(off), '');
  assert.equal(adsEnabled(off), false);
  assert.deepEqual(adsTxtLines(off), []);
  assert.equal(adsenseLoaderSrc(off), '');
});

test('a valid AdSense id yields the loader and the ads.txt line without the ca- prefix', () => {
  const ads = { adsense: { client: 'ca-pub-1234567890123456' } };
  assert.equal(adsEnabled(ads), true);
  assert.equal(adsenseLoaderSrc(ads), 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234567890123456');
  assert.deepEqual(adsTxtLines(ads), ['google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0']);
});

test('a malformed id is treated as off, never injected into the page', () => {
  for (const bad of ['pub-123', 'ca-pub-abc', '<script>', 'ca-pub-123']) {
    assert.equal(adsenseClient({ adsense: { client: bad } }), '', bad);
    assert.equal(adsenseLoaderSrc({ adsense: { client: bad } }), '', bad);
  }
});

test('extra ads.txt lines pass through trimmed, blanks dropped', () => {
  const ads = { adsense: { client: '' }, extraAdsTxt: ['  example.com, 42, RESELLER  ', '', '   '] };
  assert.deepEqual(adsTxtLines(ads), ['example.com, 42, RESELLER']);
});

test('policy, form and own-list pages carry no ad script; what is read does', () => {
  for (const p of ['/privacy/', '/ko/terms/', '/zh/contact/', '/my-trip/', '/ja/my-trip', '/free/trip-checklist/', '/es/newsletter/confirmed/']) assert.equal(adsAllowedOn(p), false, p);
  for (const p of ['/', '/ko/', '/posts/privacy-museum/', '/ja/posts/x/', '/tools/when-to-go/peru/', '/regions/free-town/', '/freedom/']) assert.equal(adsAllowedOn(p), true, p);
});

test('tools and index pages carry no ad script; the pages they lead to do', () => {
  for (const p of ['/tools/esim/', '/ko/tools/esim/japan/', '/tools/best-time/', '/ja/tools/whats-closed/', '/tools/holiday-overlap', '/tools/widget/', '/es/tools/when-to-go/', '/tools/when-to-go', '/tools/', '/zh/flights/', '/tools/a-tool-not-built-yet/']) assert.equal(adsAllowedOn(p), false, p);
  for (const p of ['/destinations/', '/ko/regions/', '/ja/essentials', '/itinerary/', '/es/continents/asia/', '/continents/']) assert.equal(adsAllowedOn(p), false, p);
  for (const p of ['/ko/tools/when-to-go/japan/', '/tools/when-to-go/japan/april/', '/destinations/japan/', '/ko/regions/tokyo/', '/regions/tokyo/things-to-do/', '/ja/essentials/japan/', '/itinerary/bali-3-days/', '/events/', '/es/events/japan/', '/day-trips/tokyo/', '/toolshed/', '/posts/tools/']) assert.equal(adsAllowedOn(p), true, p);
});
