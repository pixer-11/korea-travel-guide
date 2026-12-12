import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide, costLast30, recentVisibility, BOUNDS } from './auto-throttle.mjs';

const cur = { postsPerRun: 5, eventsPerCountry: 4 };

test('over the $400 budget: one fewer daily post, events untouched until $440', () => {
  const d = decide(cur, { cost30: 420, visibility: 0.2 });
  assert.equal(d.postsPerRun, 4);
  assert.equal(d.eventsPerCountry, 4);
});

test('well over budget: events are cut too, never below 2', () => {
  assert.equal(decide(cur, { cost30: 500, visibility: 0.2 }).eventsPerCountry, 3);
  assert.equal(decide({ postsPerRun: 3, eventsPerCountry: 2 }, { cost30: 900, visibility: 0 }).eventsPerCountry, 2);
});

test('new posts mostly unseen by Google: shrink daily posts toward the floor of 3', () => {
  assert.equal(decide(cur, { cost30: 300, visibility: 0.015 }).postsPerRun, 4);
  assert.equal(decide({ postsPerRun: 3, eventsPerCountry: 4 }, { cost30: 300, visibility: 0 }).postsPerRun, 3);
});

test('seen and cheap: grow by one, capped at 10', () => {
  assert.equal(decide(cur, { cost30: 300, visibility: 0.12 }).postsPerRun, 6);
  assert.equal(decide({ postsPerRun: 10, eventsPerCountry: 4 }, { cost30: 100, visibility: 0.5 }).postsPerRun, 10);
});

test('seen but near the budget: hold', () => {
  assert.equal(decide(cur, { cost30: 380, visibility: 0.2 }).postsPerRun, 5);
});

test('no visibility reading: hold daily posts', () => {
  assert.equal(decide(cur, { cost30: 300, visibility: null }).postsPerRun, 5);
});

test('events grow back when the bill has room', () => {
  assert.equal(decide({ postsPerRun: 5, eventsPerCountry: 2 }, { cost30: 300, visibility: 0.05 }).eventsPerCountry, 3);
});

test('a value outside the bounds is pulled back inside', () => {
  const d = decide({ postsPerRun: 16, eventsPerCountry: 9 }, { cost30: 380, visibility: 0.05 });
  assert.equal(d.postsPerRun, BOUNDS.postsPerRun.max);
  assert.equal(d.eventsPerCountry, BOUNDS.eventsPerCountry.max);
});

test('costLast30 sums every model of the last 30 days, inclusive', () => {
  const lines = [
    JSON.stringify({ day: '2026-11-12', models: { a: { usd: 1 } } }),
    JSON.stringify({ day: '2026-11-13', models: { a: { usd: 2 }, b: { usd: 0.5 } } }),
    JSON.stringify({ day: '2026-12-12', models: { a: { usd: 3 } } }),
    'not json',
    '',
  ];
  assert.equal(costLast30(lines, '2026-12-12'), 5.5);
});

test('recentVisibility counts live posts aged 30-90 days that earned an impression', () => {
  const posts = [
    { slug: 'a', pubDate: '2026-10-01' },
    { slug: 'b', pubDate: '2026-10-20' },
    { slug: 'c', pubDate: '2026-11-30' }, // too new
    { slug: 'd', pubDate: '2026-08-01' }, // too old
    { slug: 'e', pubDate: '2026-10-05', draft: true },
  ];
  const v = recentVisibility(posts, { a: {}, c: {}, d: {}, e: {} }, '2026-12-06');
  assert.deepEqual(v, { pool: 2, seen: 1, share: 0.5 });
});

test('the throttle file carries eventsPerCountry for discover-events, and the workflow no longer hardcodes it', () => {
  const t = JSON.parse(readFileSync(new URL('../../data/publish-throttle.json', import.meta.url), 'utf8'));
  assert.ok(Number.isInteger(t.eventsPerCountry));
  const y = readFileSync(new URL('../../.github/workflows/discover-events.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(y, /EVENTS_PER_COUNTRY:/);
  const ic = readFileSync(new URL('../../.github/workflows/index-coverage.yml', import.meta.url), 'utf8');
  assert.match(ic, /node scripts\/auto-throttle\.mjs/);
  assert.match(ic, /git add [^\n]*data\/publish-throttle\.json/);
});
