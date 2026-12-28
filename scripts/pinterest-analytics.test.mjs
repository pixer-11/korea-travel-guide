// pinterest-analytics 회귀 테스트 — API 응답 방어적 해석과 한국어 요약 문구를 고정.
//
//   node --test scripts/pinterest-analytics.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addWeek, extractSummary, summarize, totalsByType, trialLines, weeklyRow } from './pinterest-analytics.mjs';

test('요약 지표: all.summary_metrics 표준 모양', () => {
  const body = { all: { summary_metrics: { IMPRESSION: 120, SAVE: 3, PIN_CLICK: 9, OUTBOUND_CLICK: 2 } } };
  assert.deepEqual(extractSummary(body), { impressions: 120, saves: 3, pinClicks: 9, outboundClicks: 2 });
});

test('요약 지표: 모양이 달라도(중첩 없음·누락 키) 0으로 방어', () => {
  assert.deepEqual(extractSummary({ summary_metrics: { IMPRESSION: 5 } }),
    { impressions: 5, saves: 0, pinClicks: 0, outboundClicks: 0 });
  assert.deepEqual(extractSummary({}), { impressions: 0, saves: 0, pinClicks: 0, outboundClicks: 0 });
  assert.deepEqual(extractSummary(null), { impressions: 0, saves: 0, pinClicks: 0, outboundClicks: 0 });
});

test('주간 요약: 합계·상위 핀·나라별이 들어간다', () => {
  const pins = [
    { slug: 'a', country: 'Japan', impressions: 100, saves: 1, pinClicks: 5, outboundClicks: 2 },
    { slug: 'b', country: 'Japan', impressions: 40, saves: 0, pinClicks: 1, outboundClicks: 0 },
    { slug: 'c', country: 'France', impressions: 0, saves: 0, pinClicks: 0, outboundClicks: 0 },
  ];
  const s = summarize(pins, { start: '2026-07-26', end: '2026-08-25' });
  assert.match(s, /핀 3개: 노출 140 · 저장 1 · 핀 클릭 6 · 사이트 방문 2/);
  assert.match(s, /노출이 있었던 핀: 2\/3/);
  assert.match(s, /• a — 노출 100 · 방문 2/);
  assert.match(s, /나라별 노출: Japan 140/);
  assert.ok(!s.includes('France'), '노출 0인 나라는 표시하지 않는다');
});

test('주간 요약: 전부 0이면 신규 계정 문턱 안내가 나온다(경보 아님)', () => {
  const s = summarize([{ slug: 'a', impressions: 0, saves: 0, pinClicks: 0, outboundClicks: 0 }], { start: 's', end: 'e' });
  assert.match(s, /아직 노출된 핀이 없습니다/);
  assert.match(s, /정상입니다/);
});

// ── 2026-09-21: the cohort split ─────────────────────────────
// The pins written before a wording change never disappear, so a total that
// mixes them can hide the change completely. Everything from the first pin of
// the new wording onward is counted on its own.
test('주차 행: 새 문구로 만든 핀을 따로 센다', () => {
  const rows = [
    { slug: 'old-a', impressions: 10, saves: 0, outboundClicks: 1 },
    { slug: 'old-b', impressions: 20, saves: 0, outboundClicks: 0 },
    { slug: 'new-a', impressions: 30, saves: 2, outboundClicks: 3 },
    { slug: 'new-b', impressions: 40, saves: 1, outboundClicks: 0 },
  ];
  const w = weeklyRow(rows, { end: '2026-10-19', firstSlug: 'new-a' });
  assert.equal(w.pins, 4);
  assert.equal(w.impressions, 100);
  assert.deepEqual(w.before, { pins: 2, impressions: 30, saves: 0, outboundClicks: 1 });
  assert.deepEqual(w.after, { pins: 2, impressions: 70, saves: 3, outboundClicks: 3 });
});

test('주차 행: 표식이 없거나 못 찾으면 총계만 남는다 (없는 구분을 지어내지 않는다)', () => {
  const rows = [{ slug: 'a', impressions: 5, saves: 0, outboundClicks: 0 }];
  assert.equal(weeklyRow(rows, { end: '2026-10-19' }).before, undefined);
  assert.equal(weeklyRow(rows, { end: '2026-10-19', firstSlug: 'missing' }).after, undefined);
  // The marker being the very first pin means there is no "before" to compare.
  assert.equal(weeklyRow(rows, { end: '2026-10-19', firstSlug: 'a' }).after, undefined);
});

// ── 2026-12-28: 종류별 합계와 새 장소 핀 시험 ─────────────────
test('종류별 합계: 방문이 어느 종류에서 왔는지 보인다', () => {
  const by = totalsByType([
    { category: 'attraction', impressions: 10, saves: 1, outboundClicks: 1 },
    { category: 'event', impressions: 3, saves: 0, outboundClicks: 0 },
    { category: 'event', impressions: 4, saves: 0, outboundClicks: 0 },
    { impressions: 1, saves: 0, outboundClicks: 0 },
  ]);
  assert.deepEqual(by.attraction, { pins: 1, impressions: 10, saves: 1, outboundClicks: 1 });
  assert.deepEqual(by.event, { pins: 2, impressions: 7, saves: 0, outboundClicks: 0 });
  assert.equal(by.unknown.pins, 1);
});

test('같은 날 두 번 재면 그 주를 두 번 세지 않는다', () => {
  const weeks = addWeek(addWeek([{ at: '2026-12-21', pins: 1 }], { at: '2026-12-28', pins: 2 }), { at: '2026-12-28', pins: 3 });
  assert.deepEqual(weeks, [{ at: '2026-12-21', pins: 1 }, { at: '2026-12-28', pins: 3 }]);
  assert.equal(addWeek(Array.from({ length: 60 }, (_, i) => ({ at: String(i) })), { at: 'x' }).length, 52);
});

test('새 장소 핀 줄: 영어 종류 이름 없이, 멈춘 종류가 있을 때만 멈췄다고 말한다', () => {
  const trial = { since: '2026-12-28', types: ['attraction', 'hidden-gem'] };
  const week = { trial: { attraction: { pins: 40, impressions: 12, outboundClicks: 1 }, 'hidden-gem': { pins: 16, impressions: 0, outboundClicks: 0 } } };
  assert.deepEqual(trialLines(trial, week), ['새로 단 장소 핀(12-28부터): 명소 40개 노출 12 · 방문 1 / 숨은 명소 16개 노출 0 · 방문 0']);
  assert.match(trialLines(trial, week, ['hidden-gem'])[1], /멈춘 종류: 숨은 명소$/);
  assert.deepEqual(trialLines(undefined, week), []);
  assert.deepEqual(trialLines(trial, { trial: {} }), []);
});

// 2026-10-05: a 429 burst dropped 139 of 352 pins from the week's totals.
test('withRetry waits out a 429 and keeps the pin; a 404 is not retried', async () => {
  const { withRetry } = await import('./pinterest-analytics.mjs');
  const waits = [];
  let calls = 0;
  const got = await withRetry(async () => {
    calls++;
    if (calls < 3) { const e = new Error('rate limit'); e.status = 429; throw e; }
    return { ok: true };
  }, { wait: async (ms) => { waits.push(ms); } });
  assert.deepEqual(got, { ok: true });
  assert.deepEqual(waits, [15000, 30000]);
  let n = 0;
  await assert.rejects(withRetry(async () => { n++; const e = new Error('gone'); e.status = 404; throw e; }, { wait: async () => {} }));
  assert.equal(n, 1);
});
