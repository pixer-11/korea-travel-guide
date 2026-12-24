import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.GOOGLE_MAPS_API_KEY ||= 'test-key';
const { DETAILS_FIELDS, getPlaceById } = await import('./places.mjs');

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
/** One Details call against a fake Google: what was asked, what came back. */
async function details(opts, answer = {}) {
  const real = globalThis.fetch;
  let asked;
  globalThis.fetch = async (url, init) => { asked = { url: String(url), mask: init.headers['X-Goog-FieldMask'] }; return new Response(JSON.stringify({ id: 'p1', ...answer }), { status: 200 }); };
  try { return { place: await getPlaceById('p1', opts), ...asked }; } finally { globalThis.fetch = real; }
}

test('the re-check asks for the hours it compares, and gets them', async () => {
  const week = ['Monday: 9:00 AM – 5:00 PM'];
  const r = await details({ languageCode: 'en', fields: 'recheck' }, { rating: 4.4, regularOpeningHours: { weekdayDescriptions: week }, primaryType: 'park', types: ['park'] });
  assert.match(r.mask, /regularOpeningHours/);
  assert.match(r.url, /languageCode=en/);
  assert.deepEqual(r.place.openingHours, week);
  assert.equal(r.place.primaryType, 'park');
  assert.deepEqual(r.place.types, ['park']);
  assert.equal(r.place.rating, 4.4);
});

test('no job pays the dearest tier for a field it does not read', () => {
  // Reviews and the editorial summary cost a quarter more per call than ratings
  // and hours, and the whole call is billed at its dearest field.
  const dear = /\b(?:editorialSummary|reviews|reviewSummary|generativeSummary)\b/;
  assert.match(DETAILS_FIELDS.full, dear);
  assert.doesNotMatch(DETAILS_FIELDS.recheck, dear);
  assert.doesNotMatch(DETAILS_FIELDS.addressAndPhotos, /rating|OpeningHours|Summary|reviews|websiteUri|phone/i);
  assert.match(DETAILS_FIELDS.addressAndPhotos, /photos/);
  for (const f of ['rating', 'userRatingCount', 'priceLevel', 'businessStatus', 'formattedAddress', 'primaryType', 'types']) assert.match(DETAILS_FIELDS.recheck, new RegExp(`\\b${f}\\b`));
});

test('a caller that names nothing gets everything; a wrong name is an error', async () => {
  assert.equal((await details({})).mask, DETAILS_FIELDS.full);
  await assert.rejects(() => details({ fields: 'hours' }), /hours/);
});

test('the two jobs ask for their own list', () => {
  assert.match(read('../refresh.mjs'), /languageCode: 'en', fields: 'recheck'/);
  assert.match(read('../quality-audit.mjs'), /fields: 'addressAndPhotos'/);
});

test('a re-check that did nothing is red, and what it did is committed first', () => {
  const job = read('../../.github/workflows/refresh.yml').replace(/\r/g, '');
  const at = (s) => { const i = job.indexOf(s); assert.ok(i > 0, s); return i; };
  const step = job.slice(at('- name: Refresh data'), at('- name: Resync rating badges'));
  assert.match(step, /\n        id: venues\n        continue-on-error: true\n/);
  assert.ok(at('- name: Commit updates') < at("if: steps.venues.outcome == 'failure'"));
  const run = read('../refresh.mjs').replace(/\r/g, '');
  // The cursor and the budget are written in the finally, the verdict comes after.
  const last = run.slice(run.indexOf('  } finally {'));
  assert.match(last, /writeFile\(CURSOR_PATH[\s\S]*recordPlaces\('refresh', checked\)[\s\S]*process\.exitCode = 1/);
  assert.match(run, /if \(\/\\b429\\b\/\.test\(e\.message\)\) \{[\s\S]*?quotaStop = true;/);
});
