import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DISTRICT_OF, RS_CITIES, radicalStorageUrl, storageCityFor } from './radical-storage.mjs';

const places = JSON.parse(readFileSync(new URL('../i18n/places.json', import.meta.url), 'utf8'));

test('a city with a storage page gets that page', () => {
  assert.equal(storageCityFor('Rome', 'Italy')?.slug, 'rome');
  assert.equal(storageCityFor('Washington DC', 'United States')?.slug, 'washington-dc');
  assert.equal(storageCityFor('Frankfurt', 'Germany')?.slug, 'frankfurt-main');
});

test('a district is sent to its city', () => {
  for (const r of ['Central', 'Mong Kok', 'Lantau Island', 'Hong Kong']) assert.equal(storageCityFor(r, 'Hong Kong')?.slug, 'hong-kong', r);
  for (const r of ['Marina Bay', 'Chinatown', 'Singapore']) assert.equal(storageCityFor(r, 'Singapore')?.slug, 'singapore', r);
  assert.equal(storageCityFor('Downtown Dubai', 'United Arab Emirates')?.slug, 'dubai');
  assert.equal(storageCityFor('Yas Island', 'United Arab Emirates')?.slug, 'abu-dhabi');
  assert.equal(storageCityFor('Pasay', 'Philippines')?.slug, 'manila');
});

test('no page, no card: another town, the same name in another country, a whole country', () => {
  assert.equal(storageCityFor('Sukhothai', 'Thailand'), null);
  assert.equal(storageCityFor('Merida', 'Mexico'), null);
  assert.equal(storageCityFor('Perth', 'United Kingdom'), null);
  assert.equal(storageCityFor('Aberdeen', 'United Kingdom'), null);
  assert.equal(storageCityFor('Japan', 'Japan'), null);
  assert.equal(storageCityFor('Almaty', 'Kazakhstan'), null);
  assert.equal(storageCityFor('', 'Italy'), null);
  assert.equal(storageCityFor(undefined, undefined), null);
});

test('every district is a region we have, and points at a city in the table', () => {
  for (const [country, map] of Object.entries(DISTRICT_OF)) for (const [district, city] of Object.entries(map)) {
    assert.ok(places[district], `${district} is not one of our place names`);
    assert.ok(RS_CITIES[country].some((x) => x.city === city), `${city} has no storage page in ${country}`);
    assert.ok(!RS_CITIES[country].some((x) => x.city === district), `${district} has its own page`);
  }
});

test('the link carries our marker, the city page and the SubID', () => {
  const u = new URL(radicalStorageUrl({ slug: 'new-york', subId: 'plantrip_luggage_new-york' }));
  assert.equal(u.searchParams.get('marker'), '754088');
  assert.equal(u.searchParams.get('p'), '5867');
  assert.equal(u.searchParams.get('u'), 'https://radicalstorage.com/luggage-storage/new-york');
  assert.equal(u.searchParams.get('sub_id'), 'plantrip_luggage_new-york');
});
