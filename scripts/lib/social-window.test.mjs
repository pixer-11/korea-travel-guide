import test from 'node:test';
import assert from 'node:assert/strict';
import { inMorningWindow } from './social-window.mjs';

test('the morning runs are inside the window', () => {
  for (const t of ['2026-12-11T22:25:00Z', '2026-12-11T22:30:24Z', '2026-12-11T23:25:00Z', '2026-12-12T01:25:00Z', '2026-12-12T02:59:00Z']) {
    assert.equal(inMorningWindow(new Date(t)), true, t);
  }
});

test('the late GitHub deliveries that posted at night are outside it', () => {
  // 22:27, 23:34 and 22:40 Vietnam time — the three evening posts.
  for (const t of ['2026-12-10T15:27:54Z', '2026-12-11T16:34:41Z', '2026-12-12T15:40:30Z', '2026-12-12T07:04:18Z', '2026-12-12T03:00:00Z', '2026-12-11T21:59:00Z']) {
    assert.equal(inMorningWindow(new Date(t)), false, t);
  }
});
