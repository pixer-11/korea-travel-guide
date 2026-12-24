import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REGION_ALIAS, REGION_CANONICAL_NAME, canonicalRegion } from './region-alias.mjs';

test('an alias-source region is retagged to the canonical city', () => {
  assert.equal(canonicalRegion('Quezon City'), 'Manila');
  assert.equal(canonicalRegion('Goyang-si'), 'Goyang');
  assert.equal(canonicalRegion('Washington'), 'Washington DC');
  assert.equal(canonicalRegion('Nonthaburi'), 'Bangkok');
  assert.equal(canonicalRegion('Frankfurt am Main'), 'Frankfurt');
  assert.equal(canonicalRegion('New Taipei City'), 'New Taipei');
  assert.equal(canonicalRegion('Tianzhong'), 'Changhua');
  assert.equal(canonicalRegion('Tsonjin Boldog'), 'Terelj');
});

test('a canonical or unrelated region is left alone', () => {
  assert.equal(canonicalRegion('Manila'), null);
  assert.equal(canonicalRegion('Washington DC'), null);
  assert.equal(canonicalRegion('Seoul'), null);
  assert.equal(canonicalRegion('New Taipei'), null);
  assert.equal(canonicalRegion('Changhua'), null);
  assert.equal(canonicalRegion('Taipei'), null);
  assert.equal(canonicalRegion('Terelj'), null);
  assert.equal(canonicalRegion('Sainshand'), null);
  assert.equal(canonicalRegion(undefined), null);
});

// The publisher fills a country's emptiest region first. A name that only
// redirects has no posts of its own, so left in the list it would be first in
// the queue every day, each time writing one more guide for the target city.
test('a name that only redirects is not in the list of cities to fill', () => {
  const { countries } = JSON.parse(readFileSync('data/countries.json', 'utf8'));
  const listed = countries.flatMap((c) => c.regions.filter((r) => canonicalRegion(r)).map((r) => `${c.name}: ${r}`));
  assert.deepEqual(listed, []);
});

test('every alias target has a name a post can carry', () => {
  for (const to of new Set(Object.values(REGION_ALIAS))) assert.ok(REGION_CANONICAL_NAME[to], `no canonical name for ${to}`);
});
