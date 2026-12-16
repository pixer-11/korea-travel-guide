import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MANIFEST } from './lib/cron-manifest.mjs';
import { SCHEDULE } from '../workers/social-alarm/worker.mjs';

// 2026-12-16: publish is alarmOnly. The social-alarm worker dispatches it at
// 16:20 KST; GitHub delivered its own 16:19 cron 15-20 hours late every day, so
// until now the 16:35 watchdog rescue was the normal path and its 🚨 went out
// daily (owner, 12-15: "how long will GitHub keep failing?"). Now an empty slot
// at 16:35 means the alarm itself failed, so the rescue alerts again.
// Reading the source: check-publish-ran runs on import.
const src = readFileSync(new URL('./check-publish-ran.mjs', import.meta.url), 'utf8');
const yml = readFileSync(new URL('../.github/workflows/publish.yml', import.meta.url), 'utf8');
const alert = readFileSync(new URL('../.github/workflows/job-failure-alert.yml', import.meta.url), 'utf8');

test('publish has no GitHub cron and the alarm owns its 16:19 slot', () => {
  const entry = MANIFEST.find((w) => w.file === 'publish.yml');
  assert.equal(entry.alarmOnly, true);
  assert.deepEqual(entry.crons, ['19 7 * * *']);
  assert.ok(SCHEDULE['19 7 * * *'].some((t) => t.workflow === 'publish.yml' && t.inputs?.alarm === 'true'));
  assert.doesNotMatch(yml, /^\s{2}schedule:/m, 'a live GitHub cron would race the alarm dispatch past the day guard');
});

test('the 16:35 watchdog still runs after the alarm slot', () => {
  assert.ok(SCHEDULE['35 7 * * *'].includes('publish-watchdog.yml'));
});

test('a rescue dispatch alerts — it now means the alarm failed', () => {
  const ok = src.slice(src.indexOf('/dispatches`'), src.indexOf('} catch (e) {', src.indexOf('/dispatches`')));
  assert.doesNotMatch(ok, /return;/);
  assert.match(ok, /감시견이 대신 발행을 시작했습니다/);
  assert.match(src.slice(src.indexOf('} catch (e) {', src.indexOf('/dispatches`'))), /await telegram\(lines\.join/);
  assert.match(src, /오늘 발행 알람이 울리지 않았습니다/);
  assert.doesNotMatch(src, /GitHub이 예약 실행을 건너뛴/);
});

test('a failed rescue and the no-dispatch mode still alert', () => {
  assert.match(src, /자동 재시작도 실패했습니다/);
  assert.match(src, /if \(noDispatch\) \{[\s\S]*?await telegram\(/);
});

test('a publish run that fails is still watched by job-failure-alert', () => {
  assert.match(alert, /'Auto-generate & publish posts'/);
});
