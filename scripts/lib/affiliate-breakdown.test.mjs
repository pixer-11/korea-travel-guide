import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakdownLines, pageKind, placementKo, isBreakdownDay } from './affiliate-breakdown.mjs';

const row = (k, n) => ({ dimensions: [k], metrics: [n] });

test('zero clicks is one honest line', () => {
  assert.deepEqual(breakdownLines({}), ['🔗 지난 7일 제휴 클릭 0회']);
});

test('placements, partners and page kinds are summed and ranked', () => {
  const ev = new Set(['seoul-k-show']);
  const L = breakdownLines({
    placement: [row('sticky-bar', 5), row('plan-trip', 2), row('mystery', 1)],
    partner: [row('klook', 6), row('tiqets', 2)],
    page: [row('/posts/seoul-k-show/', 3), row('/ko/posts/seoul-k-show/', 1), row('/posts/gyeongbokgung/', 4)],
  }, { eventSlugs: ev });
  assert.equal(L[0], '🔗 지난 7일 제휴 클릭 8회');
  assert.equal(L[1], '   └ 자리: 하단 고정 예약 바 5 · 글 끝 여행 준비 칸 2 · mystery 1');
  assert.equal(L[2], '   └ 제휴처: Klook 6 · Tiqets 2');
  assert.equal(L[3], '   └ 페이지 종류: 행사 글 4 · 장소 글 4');
});

test('page kinds strip the language prefix', () => {
  assert.equal(pageKind('/ja/'), '홈');
  assert.equal(pageKind('/es/essentials/japan/'), '필수정보');
  assert.equal(pageKind('/posts/x/', new Set()), '장소 글');
});

test('unknown placement falls back to its raw key', () => {
  assert.equal(placementKo('new-slot'), 'new-slot');
  assert.equal(placementKo(''), '미상');
});

test('breakdown runs on Mondays UTC or when forced', () => {
  assert.equal(isBreakdownDay(new Date('2026-12-14T01:00:00Z')), true);
  assert.equal(isBreakdownDay(new Date('2026-12-13T01:00:00Z')), false);
  assert.equal(isBreakdownDay(new Date('2026-12-13T01:00:00Z'), true), true);
});

test('top pages are listed with the report labeller, language prefix merged', () => {
  const L = breakdownLines({ page: [row('/posts/a/', 2), row('/ko/posts/a/', 1), row('/posts/b/', 1)] }, { pageLabel: (p) => `글 ${p}` });
  assert.deepEqual(L, ['🔗 지난 7일 제휴 클릭 4회', '   └ 페이지 종류: 장소 글 4', '   • 글 /posts/a/ — 3', '   • 글 /posts/b/ — 1']);
});
