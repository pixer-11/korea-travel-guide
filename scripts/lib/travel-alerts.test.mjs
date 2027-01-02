// The nightly travel-warning check: what it reads off gov.uk, and what it must never do —
// take silence, or an error page, for an all-clear.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adviceSlug, mergeAlerts, readAdvice, toKoreanPlace, warnedPlaces } from './travel-alerts.mjs';
import { loadPosts, pickTimingCountries } from './newsletter-content.mjs';

const page = (alert_status, reviewed_at = '2027-01-02T01:19:05Z') => ({
  document_type: 'travel_advice',
  base_path: '/foreign-travel-advice/united-arab-emirates',
  details: { alert_status, reviewed_at },
});
const UAE = { level: 'all-but-essential', asOf: '2027-01-02', source: 'https://www.gov.uk/foreign-travel-advice/united-arab-emirates' };

test('the UAE page of 2 January 2027 is a whole-country warning', () => {
  assert.deepEqual(readAdvice(page(['avoid_all_but_essential_travel_to_whole_country'])), UAE);
});

test('a warning for part of a country is not ours to print on every page', () => {
  assert.equal(readAdvice(page(['avoid_all_travel_to_parts', 'avoid_all_but_essential_travel_to_parts'])).level, null);
  assert.equal(readAdvice(page([])).level, null);
});

test('the stricter of two whole-country levels wins', () => {
  assert.equal(readAdvice(page(['avoid_all_but_essential_travel_to_whole_country', 'avoid_all_travel_to_whole_country'])).level, 'all');
});

test('an error page is an error, never "no warning"', () => {
  for (const j of [{}, null, { document_type: 'gone', details: { alert_status: [] } }, { document_type: 'travel_advice', details: {} }, page([], '')]) {
    assert.throws(() => readAdvice(j));
  }
});

test('a page that did not answer keeps its warning; one that answered without it loses it', () => {
  const before = { 'United Arab Emirates': UAE };
  const silent = mergeAlerts(before, new Map([['Egypt', { level: null, asOf: '2027-01-01', source: 'x' }]]));
  assert.deepEqual(silent.alerts, before);
  assert.equal(silent.changed, false);
  const lifted = mergeAlerts(before, new Map([['United Arab Emirates', { ...UAE, level: null }]]));
  assert.deepEqual([lifted.alerts, lifted.ended, lifted.changed], [{}, ['United Arab Emirates'], true]);
});

test('a new warning is named once; a later review date alone is not news', () => {
  const first = mergeAlerts({}, new Map([['United Arab Emirates', UAE]]));
  assert.deepEqual([first.started, first.changed], [['United Arab Emirates'], true]);
  const later = mergeAlerts({ 'United Arab Emirates': UAE }, new Map([['United Arab Emirates', { ...UAE, asOf: '2027-01-09' }]]));
  assert.deepEqual([later.started, later.ended, later.changed], [[], [], true]);
  assert.equal(later.alerts['United Arab Emirates'].asOf, '2027-01-09');
});

test('every place we cover has an address at gov.uk, except the UK itself', () => {
  const names = JSON.parse(readFileSync('data/countries.json', 'utf8')).countries.map((c) => c.name);
  const slugs = names.map(adviceSlug);
  assert.deepEqual(names.filter((_, i) => !slugs[i]), ['United Kingdom']);
  assert.ok(slugs.filter(Boolean).every((s) => /^[a-z]+(-[a-z]+)*$/.test(s)));
  assert.deepEqual(['United States', 'Macau', 'Hong Kong', 'South Korea'].map(adviceSlug), ['usa', 'macao', 'hong-kong', 'south-korea']);
});

test('nothing we send out on our own recommends a warned place', () => {
  const box = mkdtempSync(join(tmpdir(), 'wa-alert-'));
  try {
    writeFileSync(join(box, 'a.json'), JSON.stringify({ alerts: { 'United Arab Emirates': UAE } }));
    const warned = warnedPlaces(join(box, 'a.json'));
    assert.deepEqual([...warned], ['United Arab Emirates']);
    assert.equal(warnedPlaces(join(box, 'none.json')).size, 0, 'an unreadable list holds nothing back');

    writeFileSync(join(box, 'dubai.md'), '---\ntitle: A\ncountry: United Arab Emirates\n---\n');
    writeFileSync(join(box, 'cairo.md'), '---\ntitle: B\ncountry: Egypt\n---\n');
    assert.deepEqual(loadPosts(box, warned).map((p) => p.slug), ['cairo']);
    assert.equal(loadPosts(box, new Set()).length, 2);

    const climate = Array.from({ length: 12 }, (_, i) => ({ m: i + 1, hi: i === 1 ? 24 : 40, lo: 15, rain: 5 }));
    writeFileSync(join(box, 'facts.json'), JSON.stringify({ countries: { 'United Arab Emirates': { climate }, Egypt: { climate } } }));
    const january = { factsPath: join(box, 'facts.json'), now: new Date('2027-01-10T00:00:00Z') };
    assert.deepEqual(pickTimingCountries({ ...january, warned }).map((c) => c.country), ['Egypt']);
    assert.equal(pickTimingCountries({ ...january, warned: new Set() }).length, 2);
  } finally { rmSync(box, { recursive: true, force: true }); }
});

test('the owner reads the Korean name', () => {
  assert.equal(toKoreanPlace('United Arab Emirates'), '아랍에미리트');
  assert.equal(toKoreanPlace('Nowhere'), 'Nowhere');
});
