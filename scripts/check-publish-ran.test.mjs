import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-15: the 16:35 rescue is the normal way the day's batch starts (GitHub
// delivers the 16:19 cron hours late every day), and it sent a 🚨 "자동 발행이
// 실행되지 않았습니다" every day. A successful rescue is silent now; a rescue that
// cannot be started still alerts, and a rescued run that fails is
// job-failure-alert's to report. Reading the source: the script runs on import.
const src = readFileSync(new URL('./check-publish-ran.mjs', import.meta.url), 'utf8');
const alert = readFileSync(new URL('../.github/workflows/job-failure-alert.yml', import.meta.url), 'utf8');

test('a successful rescue dispatch returns before any Telegram', () => {
  const ok = src.slice(src.indexOf('/dispatches`'), src.indexOf('} catch (e) {', src.indexOf('/dispatches`')));
  assert.match(ok, /return;/);
  assert.doesNotMatch(ok, /telegram\(/);
});

test('a failed rescue and the no-dispatch mode still alert', () => {
  const fail = src.slice(src.indexOf('} catch (e) {', src.indexOf('/dispatches`')));
  assert.match(fail, /자동 재시작도 실패했습니다/);
  assert.match(fail, /await telegram\(lines\.join/);
  assert.match(src, /if \(noDispatch\) \{[\s\S]*?await telegram\(/);
});

test('a rescued publish that fails is still watched by job-failure-alert', () => {
  assert.match(alert, /'Auto-generate & publish posts'/);
});
