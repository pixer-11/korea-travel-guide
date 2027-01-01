import test from 'node:test';
import assert from 'node:assert/strict';
import { crowdClaimSupported, crowdConflicts, claimedHours } from './crowd-claim.mjs';

// The Lady Bird Johnson Wildflower Center, flagged as invented-specifics on
// 2026-09-19 while its own frontmatter measured exactly that window.
const LADYBIRD = { weekdayQuiet: [9, 15], weekendBusy: [10, 11, 12, 13, 14] };

test('범위의 끝시각은 "그 시간까지"다 — 10am to 3pm 은 10~14시', () => {
  assert.deepEqual(claimedHours('peaks between 10am and 3pm'), [10, 11, 12, 13, 14]);
  assert.deepEqual(claimedHours('arrive right at 10am'), [10]);
});

test('측정과 일치하는 혼잡 문장은 지적이 아니다 (오탐 차단)', () => {
  assert.equal(crowdClaimSupported('Weekend foot traffic peaks between 10am and 3pm', LADYBIRD), true);
});

test('측정과 어긋나는 문장은 그대로 지적으로 남는다', () => {
  // 주말 10-14시는 측정상 붐비는데 한산하다고 말한다
  assert.equal(crowdClaimSupported('Weekends are quietest between 10am and 3pm', LADYBIRD), false);
  // 측정에 없는 시간대
  assert.equal(crowdClaimSupported('Weekend crowds peak between 6am and 8am', LADYBIRD), false);
});

test('잴 수 없는 것은 봐주지 않는다', () => {
  assert.equal(crowdClaimSupported('It is quietest at 8am', null), false);           // 데이터 없음
  assert.equal(crowdClaimSupported('The queue moves fast', LADYBIRD), false);        // 시각 없음
  assert.equal(crowdClaimSupported('Open from 9am to 4pm daily', LADYBIRD), false);  // 방향 단어 없음
});

test('요일을 지목하면 그쪽 측정만 본다', () => {
  const bz = { weekdayQuiet: [9, 10], weekendBusy: [9, 10] };
  assert.equal(crowdClaimSupported('On weekdays it is calmest from 9am to 11am', bz), true);
  assert.equal(crowdClaimSupported('On weekends it is calmest from 9am to 11am', bz), false);
});

// 아래 문장은 모두 2026-12-28 에 예측을 받은 글에서 그대로 가져왔다.
const says = (text, bz) => crowdConflicts(text, bz).length > 0;

test('예측과 반대로 말하는 문장을 찾는다', () => {
  const night = { weekdayQuiet: [7, 8, 9], weekdayBusy: [17, 18, 19, 20, 21], weekendQuiet: [7, 8, 9], weekendBusy: [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22] };
  assert.ok(says('Early morning before 9am or evening after 7pm are calmest and give the best light on the facade.', night));
  assert.ok(says('Go for lunch on a weekend to avoid the crowds.', night));
  const lunch = { weekdayBusy: [11, 12, 13], weekendBusy: [9, 10, 11, 12] };
  assert.ok(says("It's best visited at lunch on a weekday to avoid the dinner rush.", lunch));
  // 붐빈다고 했는데 한산한 시간
  assert.ok(says('Late afternoon near sunset is also the busiest window.', { weekdayQuiet: [17], weekendBusy: [11, 12, 13] }));
  // 하루의 때마다 따로 본다: 아침은 맞고 저녁이 틀렸다
  assert.ok(says('Early mornings and evenings are the quietest times.', { weekdayQuiet: [7, 8], weekdayBusy: [19, 20] }));
});

test('맞는 문장과 비교하는 말은 걸지 않는다', () => {
  const day = { weekdayQuiet: [7, 8], weekdayBusy: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], weekendQuiet: [7, 8, 9, 10, 11, 22], weekendBusy: [15, 16, 17, 18, 19, 20] };
  assert.equal(says('Come before 9am, or after 9pm on a weeknight, to have the stream to yourself.', day), false); // 9시 "이전"
  const weekend = { weekdayQuiet: [9, 10], weekendQuiet: [9], weekendBusy: [12, 13, 14, 15, 16] };
  assert.equal(says('Weekday mornings are noticeably calmer than weekend afternoons.', weekend), false);
  assert.equal(says('Arrive before the lunch rush for a calmer visit.', weekend), false);
  assert.equal(says('On weekends it is busiest from 12pm to 5pm.', weekend), false);
  assert.equal(says('Mornings from Tuesday to Friday are calmest.', { weekdayQuiet: [9], weekendBusy: [9, 10, 11] }), false);
  assert.equal(says("Arrive by about 2pm so the 4pm close doesn't rush you.", { weekendQuiet: [13, 14, 15] }), false);
  assert.equal(says('The hall is lovely in the evening light.', { weekdayBusy: [19, 20, 21] }), false); // 붐빈다는 말이 없다
  // 2027-01-01 에 헛걸려 예측이 묶였던 두 문장(마드리드 마요르 광장 · 이스탄불 그랜드 바자르)
  assert.equal(says("The single biggest mistake visitors make is arriving at 1 or 2pm expecting a quiet look at the architecture; that's peak tour-bus hour.", { weekdayBusy: [13, 14, 15], weekendBusy: [11, 12, 13, 14] }), false);
  const bazaar = { weekdayQuiet: [9], weekdayBusy: [11, 12, 13, 14, 15, 16, 17], weekendQuiet: [9], weekendBusy: [11, 12, 13, 14, 15, 16, 17] };
  assert.equal(says('Go right at opening on a weekday for the calmest wander before tour groups arrive mid-morning.', bazaar), false);
  // 그래도 진짜 어긋남은 잡는다
  assert.ok(says('Mid-morning is the calmest time, before tour groups arrive.', bazaar));
  assert.ok(says('It is quiet at 1 or 2pm.', bazaar));
  assert.ok(says('Outside that festival, expect a calm, unhurried visit even at midday.', bazaar));
  assert.ok(says('Come before 1pm for a quiet look.', bazaar));
  assert.equal(says('On weekends, arrive at 8am before crowds build and peak between 11am and 4pm.', { weekendQuiet: [8, 9], weekendBusy: [11, 12, 13, 14, 15] }), false);
  assert.deepEqual(crowdConflicts('', weekend), []);
  assert.deepEqual(crowdConflicts('Mornings are calmest.', null), []);
});
