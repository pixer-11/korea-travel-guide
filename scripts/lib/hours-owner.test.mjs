import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hoursAreOurs } from './hours-owner.mjs';
import { recheckHours } from './hours-recheck.mjs';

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

test('the daily refresh leaves the decision to the one place that asks', () => {
  const src = readFileSync(new URL('../refresh.mjs', import.meta.url), 'utf8');
  assert.match(src, /const hours = recheckHours\(place, fresh\);/);
  assert.doesNotMatch(src, /openingHours\s*=\s*fresh/, 'refresh.mjs writes hours past lib/hours-recheck.mjs');
  const { place, change } = recheckHours({ hoursOmitted: 'park office hours' }, {
    openingHours: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `${d}: 9:00 AM – 5:00 PM`),
  });
  assert.equal(change, null);
  assert.equal('openingHours' in place, false);
});
