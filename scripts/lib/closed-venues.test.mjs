import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closedVenueReason } from './closed-venues.mjs';

const DAY = '2026-12-22';

test('the closed sights are caught under the names Google may use', () => {
  for (const name of ['Medeu', 'Medeo', 'Medeu Skating Rink', 'Medeu Ice Rink', 'Medeu High Mountain Skating Stadium', 'Big Almaty Lake', 'Big Almaty Lake (BAO)', "First President's Park", 'Park of the First President', 'Nur Alem', 'Nur-Alem Museum of Future Energy']) {
    assert.ok(closedVenueReason('Kazakhstan', name, DAY), name);
  }
});

test('their open neighbours are not', () => {
  for (const name of ['Medeu Dam', 'Shymbulak', 'Medeu - Shymbulak Cable Car', 'Big Almaty Peak', 'Museum of the First President of the Republic of Kazakhstan', 'Park of 28 Panfilov Guardsmen', 'Kok-Tobe', 'Nur-Astana Mosque', '']) {
    assert.equal(closedVenueReason('Kazakhstan', name, DAY), null, name);
  }
  assert.equal(closedVenueReason('Kyrgyzstan', 'Medeu', DAY), null);
});

test('a dated bar lifts by itself, an undated one does not', () => {
  assert.ok(closedVenueReason('Kazakhstan', "First President's Park", '2027-05-31'));
  assert.equal(closedVenueReason('Kazakhstan', "First President's Park", '2027-06-01'), null);
  assert.ok(closedVenueReason('Kazakhstan', 'Big Almaty Lake', '2030-01-01'));
});

test('no curated target is a closed venue', () => {
  const { targets } = JSON.parse(readFileSync('data/targets.json', 'utf8'));
  assert.ok(targets.length > 500);
  assert.deepEqual(targets.filter((t) => closedVenueReason(t.country, t.topic, DAY)).map((t) => t.topic), []);
});

// generate.mjs picks its venue inside a function that calls Google, so the two
// questions it must ask are checked in the source, in the order that matters:
// the paused-city one after the address may have moved the guide to another city.
test('the generator asks both questions before it writes a venue', () => {
  const src = readFileSync('scripts/generate.mjs', 'utf8');
  const loop = src.slice(src.indexOf('for (const cand of results) {'));
  const closed = loop.indexOf('closedVenueReason(target.country, cand.name)');
  const moved = loop.indexOf('target = { ...searched, region: moved };');
  const paused = loop.indexOf("if (IS_PAUSED(target.country, target.region))");
  const slug = loop.indexOf('const provisionalSlug');
  assert.ok(closed > 0 && moved > closed && paused > moved && slug > paused, `${closed} ${moved} ${paused} ${slug}`);
});
