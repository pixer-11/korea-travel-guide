import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { googleOnlyNoindex } from './google-noindex.mjs';

const on = { enabled: true };
const off = { enabled: false };

test('translated pages get the googlebot noindex while the trial is on', () => {
  for (const lang of ['ko', 'ja', 'es', 'zh']) {
    assert.equal(googleOnlyNoindex({ lang, config: on }), true, lang);
  }
});

test('English pages never get it', () => {
  assert.equal(googleOnlyNoindex({ lang: 'en', config: on }), false);
});

test('switching the trial off removes it everywhere', () => {
  assert.equal(googleOnlyNoindex({ lang: 'ja', config: off }), false);
  assert.equal(googleOnlyNoindex({ lang: 'ja', config: null }), false);
  assert.equal(googleOnlyNoindex({ lang: 'ja', config: { enabled: 'yes' } }), false);
});

test('pages already noindexed for every engine, and the 404, are left alone', () => {
  assert.equal(googleOnlyNoindex({ lang: 'ko', noindex: true, config: on }), false);
  assert.equal(googleOnlyNoindex({ lang: 'ko', isNotFound: true, config: on }), false);
});

test('the data file parses and carries a review date and a revert note', () => {
  const cfg = JSON.parse(readFileSync(new URL('../../data/google-noindex-translations.json', import.meta.url), 'utf8'));
  assert.equal(typeof cfg.enabled, 'boolean');
  assert.match(cfg.reviewOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(cfg.revert && cfg.revert.length > 10);
});
