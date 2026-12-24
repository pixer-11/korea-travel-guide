import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { factsChecked, loadFactsChecked, withoutCheckedFacts } from './facts-checked.mjs';

const now = Date.parse('2026-12-27T00:00:00Z');
const store = { castle: '2026-12-24', old: '2025-12-20', odd: 'soon' };
const findings = [{ type: 'invented-specifics', quote: 'last admission 4:15 pm' }, { type: 'broken-markdown', quote: '**' }, { type: 'ai-tell', quote: 'iconic' }];

test('a checked guide loses only its "invented" findings', () => {
  assert.deepEqual(withoutCheckedFacts(findings, store, 'castle', now).map((f) => f.type), ['broken-markdown', 'ai-tell']);
  assert.deepEqual(withoutCheckedFacts(findings, store, 'another', now), findings);
  assert.deepEqual(withoutCheckedFacts(undefined, store, 'castle', now), []);
});

test('a mark lasts a year, and an unreadable one is none', () => {
  assert.equal(factsChecked(store, 'castle', now), true);
  assert.equal(factsChecked(store, 'old', now), false);
  assert.equal(factsChecked(store, 'odd', now), false);
  assert.equal(factsChecked({}, 'castle', now), false);
  assert.equal(factsChecked(undefined, 'castle', now), false);
  assert.equal(factsChecked({ x: '2027-06-01' }, 'x', now), false, 'a date to come is a typing mistake');
});

test('the store names guides that exist, by day', () => {
  const real = loadFactsChecked();
  assert.ok(Object.keys(real).length > 100);
  for (const [slug, day] of Object.entries(real)) {
    assert.match(day, /^\d{4}-\d{2}-\d{2}$/, slug);
    assert.ok(existsSync(new URL(`../../src/content/posts/${slug}.md`, import.meta.url)), `${slug} is no guide`);
  }
});

test('the auditor and the repair both ask', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const audit = read('../full-content-audit.mjs');
  // Once, of the finished list: before the cache it would excuse a guide for good,
  // before the "keep what this run did not look at" loop the old row came back.
  assert.equal(audit.match(/withoutCheckedFacts\(/g).length, 1);
  assert.match(audit, /withoutCheckedFacts\(prose, CHECKED, row\.slug\)/);
  assert.ok(audit.indexOf('withoutCheckedFacts(') > audit.indexOf('keptRows++'));
  assert.match(audit, /imgBad, proseBad, results: report \}/);
  assert.match(read('../repair-prose.mjs'), /live = withoutCheckedFacts\(live, CHECKED, row\.slug\);/);
});

test('a list that cannot be read stops the job; one that is not there is empty', () => {
  const dir = mkdtempSync(join(tmpdir(), 'facts-'));
  try {
    assert.deepEqual(loadFactsChecked(join(dir, 'none.json')), {});
    for (const broken of ['{"a": "2026-12-24"', '<<<<<<< HEAD\n{}', '[]', 'null']) {
      writeFileSync(join(dir, 'x.json'), broken);
      assert.throws(() => loadFactsChecked(join(dir, 'x.json')), undefined, broken);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
