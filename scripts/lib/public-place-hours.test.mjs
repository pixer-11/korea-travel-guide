import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { officeHoursReason } from './public-place-hours.mjs';

const week = (weekday, sat, sun = sat) => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => `${d}: ${weekday}`).concat(`Saturday: ${sat}`, `Sunday: ${sun}`);
const office = week('9:00 AM – 5:00 PM', 'Closed');

test('a park or a beach that is "shut at weekends" is showing its office', () => {
  for (const type of ['national_park', 'park', 'beach', 'plaza', 'hiking_area']) {
    assert.match(officeHoursReason({ primaryType: type, types: [type, 'tourist_attraction', 'point_of_interest'] }, office), /office/, type);
  }
  // Friday off as well: a ministry's week.
  const four = office.map((l) => (l.startsWith('Friday') ? 'Friday: Closed' : l));
  assert.ok(officeHoursReason({ types: ['park', 'establishment'] }, four));
});

test('a town, a street or a quarter has no opening hours at all', () => {
  assert.match(officeHoursReason({ primaryType: 'neighborhood', types: ['neighborhood', 'political'] }, week('9:00 AM – 5:00 PM', '10:00 AM – 4:00 PM')), /neighborhood/);
  assert.match(officeHoursReason({ types: ['route'] }, week('10:00 AM – 10:00 PM', '10:00 AM – 10:00 PM')), /route/);
  assert.equal(officeHoursReason({ types: ['locality'] }, week('Open 24 hours', 'Open 24 hours')), null);
});

test('a real gate, a building or an unsure listing keeps its hours', () => {
  assert.equal(officeHoursReason({ primaryType: 'park', types: ['park'] }, week('8:00 AM – 6:00 PM', '8:00 AM – 6:00 PM')), null, 'a park with a gate');
  assert.equal(officeHoursReason({ primaryType: 'park', types: ['park'] }, week('8:00 AM – 6:00 PM', '8:00 AM – 6:00 PM', 'Closed')), null, 'one day off is a schedule');
  assert.equal(officeHoursReason({ primaryType: 'museum', types: ['museum', 'park'] }, office), null, 'a museum really closes at weekends');
  assert.equal(officeHoursReason({ primaryType: 'botanical_garden', types: ['botanical_garden', 'park'] }, office), null, 'a university garden may');
  assert.equal(officeHoursReason({ primaryType: 'market', types: ['market', 'neighborhood'] }, office), null);
  assert.equal(officeHoursReason({ primaryType: 'tourist_attraction', types: ['tourist_attraction', 'point_of_interest'] }, office), null, 'nothing says it has no door');
  assert.equal(officeHoursReason({ types: ['park'] }, office.slice(0, 4)), null, 'half a week is not a week');
  assert.equal(officeHoursReason(null, office), null);
  assert.equal(officeHoursReason({ types: ['park'] }, null), null);
});

test('every job that writes hours from Google asks first', () => {
  for (const [file, call] of [['generate.mjs', 'officeHoursReason(raw,'], ['backfill-place-details.mjs', 'officeHoursReason(raw,'], ['lib/hours-recheck.mjs', 'officeHoursReason(fresh,']]) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(src.includes(call), `${file} writes openingHours without asking whose they are`);
    assert.ok(src.includes('hoursOmitted'), `${file} does not record the reason`);
  }
  assert.match(readFileSync(new URL('../refresh.mjs', import.meta.url), 'utf8'), /recheckHours\(place, fresh, /);
});
