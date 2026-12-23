import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demandBySlug, draw, isLongRun, orderMonthlyPool, LONG_RUN_DAYS } from './monthly-picks-order.mjs';

const ev = (id, start, end) => ({ id, data: { eventStartDate: start, eventEndDate: end } });
const anchorMs = Date.parse('2026-12-13T00:00:00Z');

test('season-long runs go after dated events, whatever their start', () => {
  const pool = [ev('kpop-year', '2026-01-01', '2026-12-31'), ev('bwf', '2026-12-09', '2026-12-13'), ev('autumn', '2026-09-01', '2026-12-31')];
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs }).map((p) => p.id), ['bwf', 'autumn', 'kpop-year']);
});

test('an event known only by its month goes after the dated ones', () => {
  const pool = [{ ...ev('in-december', '2026-12-01', '2026-12-31'), body: 'returns in December 2026' }, ev('dated', '2026-12-28', '2026-12-28'), { ...ev('advent', '2026-12-01', '2026-12-24'), body: 'open from December 1' }];
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs, demand: new Map([['in-december', 99]]) }).map((p) => p.id), ['dated', 'advent', 'in-december']);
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
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs }).map((p) => p.id), ['late', 'running', 'soon', 'ends-today', 'today']);
});

test('tonight and last-day events go after what a reader can still reach, even when they were read more', () => {
  const pool = [ev('tonight', '2026-12-13', '2026-12-13'), ev('last-day', '2026-12-05', '2026-12-14'), ev('new-year', '2026-12-31', '2027-01-01'), ev('market', '2026-12-03', '2026-12-18')];
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs, demand: new Map([['tonight', 80]]) }).map((p) => p.id), ['new-year', 'market', 'tonight', 'last-day']);
});

test('draw: festivals, fireworks and markets suit anyone; a match or a fair its followers; a tour its fans', () => {
  const d = (title, act) => draw({ title, ...(act ? { eventPerformer: { name: act } } : {}) });
  assert.equal(d("Sydney New Year's Eve Fireworks 2026: Dates, Tickets & Venue"), 0);
  assert.equal(d('Munich Christkindlmarkt (Christmas Market): Dates & Hours'), 0);
  assert.equal(d('Da Lat Flower Festival'), 0);
  assert.equal(d('Tai Po Half Marathon'), 1);
  assert.equal(d('Berlin Marathon Christmas Run'), 1, 'a race stays a race');
  assert.equal(d('CAEX HORECA UZFPT 2027'), 1);
  assert.equal(d('India Tour', 'Francis Mercier'), 2);
});

test('with no reader interest to go by: for anyone before for fans, a trip city before a handful of guides', () => {
  const at = (id, day, region, title, act) => ({ id, data: { title, eventStartDate: day, eventEndDate: day, region, ...(act ? { eventPerformer: { name: act } } : {}) } });
  const pool = [at('club', '2026-12-17', 'Mumbai', 'India Tour', 'A DJ'), at('village', '2026-12-18', 'Badung', 'Beach Festival'), at('fireworks', '2026-12-31', 'Sydney', "New Year's Eve Fireworks")];
  const guides = new Map([['Mumbai', 24], ['Badung', 2], ['Sydney', 23]]);
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs, guides }).map((p) => p.id), ['fireworks', 'village', 'club']);
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs }).map((p) => p.id), ['village', 'fireworks', 'club'], 'no guide counts given: that rule is off');
  assert.deepEqual(orderMonthlyPool(pool, { anchorMs, guides, demand: new Map([['club', 12]]) }).map((p) => p.id)[0], 'club', 'what readers open still wins');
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
