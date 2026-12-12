import test from 'node:test';
import assert from 'node:assert/strict';
import { newCardAllowed } from './social-window.mjs';

test('the morning runs make the card', () => {
  for (const t of ['2026-12-11T22:25:00Z', '2026-12-11T22:30:24Z', '2026-12-11T23:25:00Z', '2026-12-12T01:25:00Z']) {
    assert.equal(newCardAllowed(new Date(t)), true, t);
  }
});

test('the late GitHub deliveries just after midnight KST no longer make it', () => {
  // These posted at 22:27, 23:34 and 22:40 Vietnam time, ahead of the morning run.
  for (const t of ['2026-12-10T15:27:54Z', '2026-12-11T16:34:41Z', '2026-12-12T15:40:30Z', '2026-12-11T21:59:00Z']) {
    assert.equal(newCardAllowed(new Date(t)), false, t);
  }
});

test('a day whose morning attempts all failed still gets its card later that KST day', () => {
  // 16:04 KST and 23:59 KST — never a skipped day.
  for (const t of ['2026-12-12T07:04:18Z', '2026-12-12T14:59:00Z']) {
    assert.equal(newCardAllowed(new Date(t)), true, t);
  }
});
