import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRejections, wasRejected, rememberRejection, pruneRejections, rejectKey, REJECTS_FILE } from './city-hero-rejects.mjs';

const URL_A = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Qasr_Al_Watan.jpg';
const NOW = Date.parse('2026-11-08T00:00:00Z');
const DAY = 864e5;

test('a rejected photo is skipped for that city only, and only for 30 days', () => {
  const store = {};
  assert.equal(wasRejected(store, 'Abu Dhabi', URL_A, NOW), false);
  assert.equal(rememberRejection(store, 'Abu Dhabi', URL_A, 'Shows an ambulance van, not a city view', NOW), true);
  assert.equal(wasRejected(store, 'Abu Dhabi', URL_A, NOW + DAY), true);
  assert.equal(wasRejected(store, 'Dubai', URL_A, NOW + DAY), false, 'the verdict was about Abu Dhabi');
  assert.equal(wasRejected(store, 'Abu Dhabi', URL_A, NOW + 31 * DAY), false, 'the judge gets another look');
});

test('the same file under a tracking query or the thumb host is the same file', () => {
  const store = {};
  rememberRejection(store, 'Hue', `${URL_A}?utm_source=commons.wikimedia.org`, 'no', NOW);
  assert.equal(wasRejected(store, 'Hue', URL_A, NOW), true);
});

test('an outage is not a verdict: nothing is recorded', () => {
  for (const reason of [
    'vision unavailable (overloaded) — not approved',
    'no-api-key — refusing to approve unchecked',
    'vision check failed (timeout)',
    'image unusable: fetch failed 502',
    'candidate unusable: too large',
  ]) {
    const store = {};
    assert.equal(rememberRejection(store, 'Hue', URL_A, reason, NOW), false, reason);
    assert.deepEqual(store, {}, reason);
  }
});

test('a model reply that merely starts like an outage is still a verdict', () => {
  const store = {};
  assert.equal(rememberRejection(store, 'Hue', URL_A, 'Image unusable: visible watermark', NOW), true);
  assert.equal(wasRejected(store, 'Hue', URL_A, NOW), true);
});

test('rows past the window are pruned, unreadable rows too, fresh rows stay', () => {
  const store = {
    [rejectKey('Hue', URL_A)]: { reason: 'old', at: new Date(NOW - 40 * DAY).toISOString() },
    [rejectKey('Hanoi', URL_A)]: { reason: 'fresh', at: new Date(NOW - 2 * DAY).toISOString() },
    [rejectKey('Hoi An', URL_A)]: { reason: 'no date' },
  };
  assert.equal(pruneRejections(store, NOW), true);
  assert.deepEqual(Object.keys(store), [rejectKey('Hanoi', URL_A)]);
  assert.equal(pruneRejections(store, NOW), false);
});

test('the rejection ledger is written, committed, and never wakes a build', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../fill-event-city-heroes.mjs'), /rememberRejection\(/);
  assert.ok(read('../../.github/workflows/alt-photos.yml').includes(REJECTS_FILE), 'alt-photos.yml must stage it or every night starts over');
  assert.ok(read('../../.github/workflows/build-check.yml').includes(`'!${REJECTS_FILE}'`), 'bookkeeping the build never reads');
});

test('the local patrol commits the rejections it writes (2026-11-19)', async () => {
  // og-mirror-cron.ps1 runs backfill-region-covers, which writes this file, and
  // committed only the two tables beside it. Rejections sat uncommitted in the
  // shared tree for days; on 11-18 a pull's autostash pop left conflict markers
  // inside the JSON. Every data file the patrol's scripts write must be in both
  // the "anything changed?" check and the add.
  const { readFileSync } = await import('node:fs');
  const ps1 = readFileSync(new URL('../og-mirror-cron.ps1', import.meta.url), 'utf8');
  assert.match(ps1, /backfill-region-covers/);
  const status = ps1.split('\n').find((l) => l.includes('git status --porcelain'));
  const add = ps1.split('\n').find((l) => l.trim().startsWith('git add '));
  for (const f of ['data/og-mirror.json', 'data/region-covers.json', 'data/city-hero-rejects.json']) {
    assert.ok(status.includes(f), `status check misses ${f}`);
    assert.ok(add.includes(f), `git add misses ${f}`);
  }
});

test('a damaged ledger is an error, never an empty ledger (2026-12-20)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rejects-'));
  try {
    const f = join(dir, 'r.json');
    assert.deepEqual(loadRejections(f), {}, 'no file yet');
    writeFileSync(f, '{"a": {"reason": "no"}}');
    assert.deepEqual(loadRejections(f), { a: { reason: 'no' } });
    writeFileSync(f, '{\n<<<<<<< HEAD\n"a": 1\n=======\n>>>>>>> b3f31f12d\n}');
    assert.throws(() => loadRejections(f), SyntaxError);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const s of ['../fill-event-city-heroes.mjs', '../backfill-region-covers.mjs']) {
    assert.match(readFileSync(new URL(s, import.meta.url), 'utf8'), /const rejects = loadRejections\(\)/, s);
  }
});

test('the local patrol never writes on a stopped rebase or commits broken JSON (2026-12-20)', () => {
  const ps1 = readFileSync(new URL('../og-mirror-cron.ps1', import.meta.url), 'utf8');
  const at = (s) => { const i = ps1.indexOf(s); assert.ok(i >= 0, `missing: ${s}`); return i; };
  assert.ok(at('git rebase --abort') < at('node scripts\\mirror-og-images.mjs'), 'a conflict is undone before anything is written');
  assert.ok(at('--is-ancestor origin/main HEAD') < at('node scripts\\mirror-og-images.mjs'), 'a stale base is refused');
  assert.ok(at('JSON.parse(') < at('git add data/'), 'what is committed is parsed first');
  assert.ok(!/git pull[^\n]*Out-Null/.test(ps1), 'a failed pull must leave a trace');
});
