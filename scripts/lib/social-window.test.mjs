import test from 'node:test';
import assert from 'node:assert/strict';
import { newCardAllowed } from './social-window.mjs';

test('the morning runs and their retries make the card (05:00-11:59 Vietnam)', () => {
  for (const t of ['2026-12-11T22:00:00Z', '2026-12-11T22:25:00Z', '2026-12-11T22:30:24Z', '2026-12-11T23:00:24Z', '2026-12-11T23:25:00Z', '2026-12-12T01:25:00Z', '2026-12-12T04:59:00Z']) {
    assert.equal(newCardAllowed(new Date(t)), true, t);
  }
});

test('no new card in the Vietnam afternoon, evening or night', () => {
  // The three evening posts (22:27, 23:34, 22:40 Vietnam) and an afternoon dispatch.
  for (const t of ['2026-12-10T15:27:54Z', '2026-12-11T16:34:41Z', '2026-12-12T15:40:30Z', '2026-12-12T07:04:18Z', '2026-12-12T05:00:00Z', '2026-12-11T21:59:00Z']) {
    assert.equal(newCardAllowed(new Date(t)), false, t);
  }
});
