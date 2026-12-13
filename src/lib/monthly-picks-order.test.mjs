import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demandBySlug, isLongRun, orderMonthlyPool, LONG_RUN_DAYS } from './monthly-picks-order.mjs';

const ev = (id, start, end) => ({ id, data: { eventStartDate: start, eventEndDate: end } });
const anchorMs = Date.parse('2026-12-13T00:00:00Z');

test('season-long runs go after dated events, whatever their start', () => {
  const pool = [ev('kpop-year', '2026-01-01', '2026-12-31'), ev('bwf', '2026-12-09', '2026-12-13'), ev('autumn', '2026-09-01', '2026-12-31')];
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs }).map((p) => p.id), ['bwf', 'autumn', 'kpop-year']);
});

test('demand from this language outranks distance', () => {
  const pool = [ev('near', '2026-12-14', '2026-12-14'), ev('hot', '2026-12-28', '2026-12-28')];
  const demand = new Map([['hot', 40]]);
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs, demand }).map((p) => p.id), ['hot', 'near']);
});

test('no demand: upcoming by nearest start, then running by most days left', () => {
  const pool = [
    ev('late', '2026-12-30', '2026-12-30'), ev('soon', '2026-12-15', '2026-12-16'),
    ev('running', '2026-12-10', '2026-12-20'), ev('ends-today', '2026-12-12', '2026-12-13'), ev('today', '2026-12-13', '2026-12-13'),
  ];
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs }).map((p) => p.id), ['soon', 'late', 'running', 'ends-today', 'today']);
});

test('isLongRun: threshold and a missing end', () => {
  assert.equal(isLongRun({ eventStartDate: '2026-12-01', eventEndDate: '2026-12-31' }), false);
  assert.equal(isLongRun({ eventStartDate: '2026-11-01', eventEndDate: '2026-12-31' }), true);
  assert.equal(isLongRun({ eventStartDate: '2026-12-01' }), false);
  assert.equal(isLongRun({}), false);
  assert.ok(LONG_RUN_DAYS > 30);
});

test('demandBySlug counts only that language, last weeks only', () => {
  const log = [
    { week: 'old', top: [{ path: '/zh/posts/old-hit/', views: 99 }] },
    { week: 'a', top: [{ path: '/zh/posts/macau-x/', views: 41 }, { path: '/ja/posts/macau-x/', views: 33 }, { path: '/posts/en-only/', views: 5 }] },
    { week: 'b', top: [{ path: '/zh/posts/macau-x/', views: 9 }, { path: '/zh/regions/macau/', views: 7 }] },
  ];
  const zh = demandBySlug(log, 'zh', 2);
  assert.equal(zh.get('macau-x'), 50);
  assert.equal(zh.has('old-hit'), false);
  assert.equal(zh.size, 1);
  assert.equal(demandBySlug(log, 'en', 2).get('en-only'), 5);
  assert.equal(demandBySlug(log, 'ja', 2).get('macau-x'), 33);
  assert.equal(demandBySlug(null, 'zh').size, 0);
});

test('bad input does not throw', () => {
  assert.deepEqual(orderMonthlyPool(null, { anchorMs }), []);
  assert.equal(orderMonthlyPool([{ id: 'x', data: {} }], {}).length, 1);
});
