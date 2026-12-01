// lib/json-list — finding the list in a search reply (12-01: "first [ to last ]"
// broke on any other bracket and cost a country per two misses).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listInText, objectInText } from './json-list.mjs';

const L = '[{"name":"A","city":"B"},{"name":"C [D]","city":"E"}]';
test('plain list, and a list inside prose or a fence', () => {
  assert.equal(listInText(L).length, 2);
  assert.equal(listInText(`Here are the events:\n\`\`\`json\n${L}\n\`\`\`\nHope this helps.`).length, 2);
});
test('brackets around the list do not break it (citations, labels)', () => {
  assert.equal(listInText(`[Sources checked] ${L} See [1] and [2].`).length, 2);
  assert.equal(listInText(`${L}\n\n[1] https://example.org`).length, 2);
});
test('brackets inside strings are not structure', () => {
  assert.equal(listInText(L)[1].name, 'C [D]');
  assert.equal(listInText('[{"name":"a \\"]\\" b"}]')[0].name, 'a "]" b');
});
test('trailing commas are tolerated', () => {
  assert.equal(listInText('[{"name":"A",},]').length, 1);
});
test('an empty list is a list; no list is null; a list of non-objects is skipped', () => {
  assert.deepEqual(listInText('Nothing notable: []'), []);
  assert.equal(listInText('no json here'), null);
  assert.equal(listInText('[1] see [2]'), null);
  assert.equal(listInText('["a","b"] then [{"name":"x"}]').length, 1);
});
test('an unclosed list is not invented', () => {
  assert.equal(listInText('[{"name":"A"}, {"name":'), null);
});

// Review, 12-01.
test('"[]" in prose before the real list does not win; an empty reply still reads as []', () => {
  assert.equal(listInText('No sold-out events (would be []). Here: [{"name":"A"}]').length, 1);
  assert.deepEqual(listInText('[] — nothing notable this quarter'), []);
});
test('an echo of the format example is skipped for the real list', () => {
  const r = listInText('Format: [{"name":"...","city":"...","startDate":"YYYY-MM-DD"}]\nResult: [{"name":"Real","city":"Lima","startDate":"2027-01-10"}]');
  assert.equal(r[0].name, 'Real');
});
test('objectInText finds the object with the key, past braces in prose', () => {
  assert.deepEqual(objectInText('I will search {"q":1}. {"status":"confirmed","x":"a } b"}', 'status'), { status: 'confirmed', x: 'a } b' });
  assert.equal(objectInText('{"q":1}', 'status'), null);
  assert.deepEqual(objectInText('{"status":"ok",}', 'status'), { status: 'ok' });
});
