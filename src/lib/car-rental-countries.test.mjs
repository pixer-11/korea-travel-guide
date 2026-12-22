import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAR_RENTAL_NO, CAR_RENTAL_YES, hasCarRental } from './car-rental-countries.mjs';

test('every country we cover is decided once', () => {
  const names = JSON.parse(readFileSync(new URL('../../data/countries.json', import.meta.url), 'utf8')).countries.map((c) => c.name);
  const all = [...CAR_RENTAL_YES, ...CAR_RENTAL_NO];
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(names.filter((n) => !all.includes(n)), [], 'open localrent.com/en/<country>/ and add it to a list');
  assert.deepEqual(all.filter((n) => !names.includes(n)), [], 'a name that matches no country hides nothing');
});

test('no country (a page about no place) keeps the card', () => {
  assert.equal(hasCarRental(undefined), true);
  assert.equal(hasCarRental('Japan'), false);
});
