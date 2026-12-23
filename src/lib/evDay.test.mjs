import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { evState, sortDay } from './evDay.ts';

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T12:00:00Z') });
const row = (start, end, mo) => /** @type {any} */ ({ dataset: { start, end, tz: 'UTC', ...(mo ? { mo: '' } : {}) } });

test('a dated row turns on at its first day and over after its last', () => {
  assert.equal(evState(row('2026-12-24', '2026-12-24')), 'on');
  assert.equal(evState(row('2026-12-01', '2026-12-31')), 'on');
  assert.equal(evState(row('2026-12-25', '2026-12-26')), 'soon');
  assert.equal(evState(row('2026-12-20', '2026-12-23')), 'over');
  assert.equal(evState(row('', '')), 'soon');
});

// The browser re-judges every row by the venue's date. Without data-mo it put
// "in December" back under "On now" after the build had kept it out (2026-12-24).
test('a row known only by its month is not on inside that month', () => {
  assert.equal(evState(row('2026-12-01', '2026-12-31', true)), 'soon');
  assert.equal(evState(row('2026-09-01', '2026-12-31', true)), 'on');
  assert.equal(evState(row('2026-11-01', '2026-11-30', true)), 'over');
  assert.equal(evState(row('', '2026-12-31', true)), 'soon', 'known only by its year');
  assert.equal(evState(row('', '2025-12-31', true)), 'over', 'and that year is over');
});

test('inside a month it comes after the dated rows, and before the next month', () => {
  const at = (s, mo) => sortDay(row(s, s, mo));
  assert.ok(at('2026-12-01', true) > at('2026-12-31'));
  assert.ok(at('2026-12-01', true) < at('2027-01-01'));
  assert.ok(at('2026-12-02') < at('2026-12-03'));
});
