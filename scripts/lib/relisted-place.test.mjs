import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relisted } from './relisted-place.mjs';

const khiva = { id: 'old', name: 'Khiva Ichan Kala', lat: 41.3793334, lng: 60.3579221 };
const near = (id, name, dLat = 0.0005) => ({ id, name, lat: khiva.lat + dLat, lng: khiva.lng });

test('the same place under its other spelling is taken over', () => {
  assert.equal(relisted(khiva, [near('new', 'Itchan Kala')], 'Khiva')?.id, 'new');
  assert.equal(relisted({ ...khiva, name: 'Old Harbour Market' }, [near('new', 'Old Harbour Market Hall')], 'Bergen')?.id, 'new');
});

test('a neighbour, a namesake elsewhere, two candidates or the dead id itself are not', () => {
  assert.equal(relisted(khiva, [near('r', 'Kala Restaurant')], 'Khiva'), null);
  assert.equal(relisted(khiva, [near('h', 'Hotel Khiva')], 'Khiva'), null);
  assert.equal(relisted(khiva, [near('far', 'Itchan Kala', 0.02)], 'Khiva'), null);
  assert.equal(relisted(khiva, [near('a', 'Itchan Kala'), near('b', 'Ichan Kala')], 'Khiva'), null);
  assert.equal(relisted(khiva, [near('old', 'Khiva Ichan Kala')], 'Khiva'), null);
  assert.equal(relisted(khiva, [{ id: 'x', name: 'Itchan Kala' }], 'Khiva'), null, 'no coordinates, no proof');
  assert.equal(relisted(khiva, [], 'Khiva'), null);
});

test('short words are compared letter for letter', () => {
  const bar = { id: 'old', name: 'Bar Uno', lat: 1, lng: 1 };
  assert.equal(relisted(bar, [{ id: 'n', name: 'Bar Una', lat: 1, lng: 1 }], 'Rome'), null);
});

test('a dead id does not stay first in line, and the search it costs is counted', () => {
  const src = readFileSync(new URL('../refresh.mjs', import.meta.url), 'utf8').replace(/\r/g, '');
  assert.match(src, /reportGone: true/);
  // The look is on the cursor before the search, so a place nobody finds goes to the back of the line.
  assert.match(src, /cursor\.checked\[file\] = today;\n    let changed = false;\n    if \(fresh\.gone\) \{\n      fresh = await findAgain\(/);
  assert.match(src, /if \(!fresh\) \{ cursor\.gone\[file\] \?\?= today; continue; \}/);
  assert.match(src, /recordSearch\('other', searched\)/);
  // Two guides with one id fail the content check, also when the run is aimed at one post.
  assert.ok(src.indexOf('ownerOf.set(parsed.data.place.id, file)') < src.indexOf('if (!isTargeted(file, SLUG_TARGETS)) continue;'));
  assert.match(src, /const twin = hit && ownerOf\.get\(hit\.id\);[\s\S]*?return twin \? null : hit;/);
});
