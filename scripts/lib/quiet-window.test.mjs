// node --test scripts/lib/quiet-window.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { crowdFactsForWriter, hourRuns12, hourRuns24, quietWindowSummaryWithinHours } from './quiet-window.mjs';

test('떨어진 한산 시간은 구간을 나눠 말한다 — 한낮을 한산하다고 하지 않는다', () => {
  // sun-moon-lake Wenwu Temple, the card that read "quiet 7am–11pm".
  assert.equal(hourRuns24([7, 19, 20, 21, 22]), '7:00-8:00 and 19:00-23:00');
});

test('이어진 시간은 한 구간이다', () => {
  assert.equal(hourRuns24([9, 10, 11]), '9:00-12:00');
  assert.equal(hourRuns24([11, 9, 10, 10]), '9:00-12:00', '순서·중복과 무관');
});

test('주말 자료만 있으면 "weekdays null" 이 아니라 주말만 말한다', () => {
  assert.equal(quietWindowSummaryWithinHours({ weekendQuiet: [9, 10] }), 'weekends 9:00-11:00');
});

test('둘 다 있으면 둘 다, 없으면 null', () => {
  assert.equal(
    quietWindowSummaryWithinHours({ weekdayQuiet: [7, 19], weekendQuiet: [8] }, []),
    'weekdays 7:00-8:00 and 19:00-20:00 · weekends 8:00-9:00',
  );
  assert.equal(quietWindowSummaryWithinHours({ weekdayQuiet: [], weekendQuiet: [] }), null);
  assert.equal(quietWindowSummaryWithinHours(null), null);
});

test('🛑 닫지 않는 공원의 밤 10시는 핀에도 쓰지 않는다', () => {
  const always = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `${d}: Open 24 hours`);
  assert.equal(quietWindowSummaryWithinHours({ weekdayQuiet: [7, 21, 22], weekendQuiet: [21, 22] }, always), 'weekdays 7:00-8:00');
  assert.equal(quietWindowSummaryWithinHours({ weekdayQuiet: [21, 22], weekendQuiet: [21, 22] }, always), null);
});

test('시간이 아닌 값은 버린다', () => {
  assert.equal(hourRuns24([7, 'x', 8.5, 24, -1, 8]), '7:00-9:00');
});

const week = (hours, other = {}) => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `${d}: ${other[d] ?? hours}`);

test('글에 쓰는 시각은 12시간제다', () => {
  assert.equal(hourRuns12([10, 17]), '10am–11am and 5pm–6pm');
  assert.equal(hourRuns12([11, 12]), '11am–1pm');
  assert.equal(hourRuns12([23]), '11pm–12am', '자정은 오전 12시');
  assert.equal(hourRuns12([]), null);
});

test('🛑 목요일만 늦게 여는 미술관: 저녁이 한산한 날은 목요일뿐이다', () => {
  // 2026-12-27: eleven guides told readers "weekdays 5pm–8pm" for museums that
  // shut at 5 or 6 on four of those five days. The writer was handed hours cut by
  // the whole week's doors, not by each day's own.
  const f = crowdFactsForWriter({ weekdayQuiet: [10, 17, 18, 19], weekendBusy: [13, 14] }, week('10:00 AM – 6:00 PM', { Thursday: '10:00 AM – 8:00 PM' }));
  assert.equal(f.quietest, 'Mondays, Tuesdays, Wednesdays and Fridays 10am–11am and 5pm–6pm · Thursdays 10am–11am and 5pm–8pm');
  assert.equal(f.busiestAtWeekends, 'weekends 1pm–3pm');
});

test('쉬는 날에는 한산한 시간도 붐비는 시간도 없다', () => {
  const f = crowdFactsForWriter({ weekdayQuiet: [9, 10], weekendQuiet: [9], weekendBusy: [11, 12, 13, 14] }, week('9:00 AM – 5:00 PM', { Monday: 'Closed', Saturday: '9:00 AM – 1:00 PM' }));
  assert.equal(f.quietest, 'Tuesdays, Wednesdays, Thursdays and Fridays 9am–11am · weekends 9am–10am');
  assert.equal(f.busiestAtWeekends, 'Sundays 11am–3pm · Saturdays 11am–1pm');
});

test('영업시간을 모르면 평일·주말 그대로, 자료가 없으면 아무것도 넘기지 않는다', () => {
  assert.deepEqual(crowdFactsForWriter({ weekdayQuiet: [9, 21], weekendQuiet: [8], weekendBusy: [15] }, undefined), { quietest: 'weekdays 9am–10am · weekends 8am–9am', busiestAtWeekends: 'weekends 3pm–4pm' });
  assert.deepEqual(crowdFactsForWriter({ weekdayQuiet: [9] }, undefined), { quietest: 'weekdays 9am–10am' });
  assert.equal(crowdFactsForWriter({ weekdayQuiet: [] }, undefined), null);
  assert.equal(crowdFactsForWriter(undefined, week('9:00 AM – 5:00 PM')), null);
});
