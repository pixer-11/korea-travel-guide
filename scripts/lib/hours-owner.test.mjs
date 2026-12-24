import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hoursAreOurs } from './hours-owner.mjs';

test('hours typed in from an official page are ours', () => {
  assert.equal(hoursAreOurs({ hoursSource: 'https://egymonuments.com/details/Pyramids', openingHours: ['Monday: 7:00 AM – 4:00 PM'] }), true);
});

test('hours left out on purpose are ours', () => {
  assert.equal(hoursAreOurs({ hoursOmitted: 'park office hours' }), true);
});

test('ordinary Google hours are refreshed', () => {
  assert.equal(hoursAreOurs({ openingHours: ['Monday: 9:00 AM – 5:00 PM'] }), false);
  assert.equal(hoursAreOurs({}), false);
  assert.equal(hoursAreOurs(undefined), false);
});

test('the weekly refresh asks before it writes hours', () => {
  const src = readFileSync(new URL('../refresh.mjs', import.meta.url), 'utf8');
  const write = src.indexOf('place.openingHours = fresh.openingHours');
  assert.ok(write > 0, 'refresh.mjs no longer writes hours here; update this test');
  assert.match(src.slice(Math.max(0, write - 400), write), /!hoursAreOurs\(place\)/);
});
