// 핀은 한 번 달면 지울 수 없고, 반응 없는 종류를 계속 만들면 채널이 가라앉는다.
//   node --test scripts/lib/pin-choice.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { choosePins, pinnable, stoppedTypes, PLACE_TYPES } from './pin-choice.mjs';

const TODAY = '2026-12-28';
const hero = { url: 'https://upload.wikimedia.org/a.jpg' };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const week = (f) => DAYS.map((d) => `${d}: ${f(d)}`);
const open = week(() => '9:00 AM – 5:00 PM');
const shutMonday = week((d) => (d === 'Monday' ? 'Closed' : '9:00 AM – 5:00 PM'));
const guide = (slug, over = {}) => ({ slug, title: slug, category: 'attraction', heroImage: hero, pubDate: '2026-12-01', ...over, place: { businessStatus: 'OPERATIONAL', userRatingsTotal: 100, ...(over.place || {}) } });
const slugs = (xs) => xs.map((p) => p.slug);

test('행사 글은 고르지 않는다. 앞으로 열릴 행사여도', () => {
  const event = { slug: 'tour', title: 'Tour', category: 'event', heroImage: hero, eventStartDate: '2027-03-01', eventEndDate: '2027-03-02' };
  assert.deepEqual(slugs(choosePins([event, guide('palace')], { today: TODAY })), ['palace']);
  // …and coming back is one word in the trial's types, not a code change.
  assert.deepEqual(slugs(choosePins([event], { types: ['event'], today: TODAY })), ['tour']);
});

test('지금 하는 두 종류는 명소와 숨은 명소다', () => {
  assert.deepEqual(PLACE_TYPES, ['attraction', 'hidden-gem']);
  const xs = [guide('cafe', { category: 'trendy' }), guide('noodles', { category: 'restaurant' }), guide('alley', { category: 'hidden-gem' })];
  assert.deepEqual(slugs(choosePins(xs, { today: TODAY })), ['alley']);
});

test('방문객이 묻는 것에 답할 수 있는 글이 먼저, 그다음 많이 알려진 곳', () => {
  const xs = [
    guide('no-hours', { place: { userRatingsTotal: 90000 } }),
    guide('open-daily', { place: { openingHours: open } }),
    guide('shut-monday', { place: { openingHours: shutMonday, userRatingsTotal: 10 } }),
    guide('shut-monday-famous', { place: { openingHours: shutMonday, userRatingsTotal: 5000 } }),
  ];
  assert.deepEqual(slugs(choosePins(xs, { today: TODAY })), ['shut-monday-famous', 'shut-monday', 'open-daily', 'no-hours']);
});

test('닫은 곳, 내린 글, 사진 없는 글, 끝난 행사에는 핀을 달지 않는다', () => {
  assert.equal(pinnable(guide('ok'), TODAY), true);
  assert.equal(pinnable(guide('closed', { place: { businessStatus: 'CLOSED_TEMPORARILY' } }), TODAY), false);
  assert.equal(pinnable(guide('draft', { draft: true }), TODAY), false);
  assert.equal(pinnable(guide('bare', { heroImage: undefined }), TODAY), false);
  assert.equal(pinnable(guide('over', { eventEndDate: '2026-12-27' }), TODAY), false);
  assert.equal(pinnable(guide('over-date', { eventEndDate: new Date('2026-12-27') }), TODAY), false);
  assert.equal(pinnable(guide('today', { eventEndDate: '2026-12-28' }), TODAY), true);
});

const trial = { types: ['attraction', 'hidden-gem'], judgeOn: '2027-01-11', lastCall: '2027-02-08' };
const row = (at, a, h) => ({ at, trial: { ...(a && { attraction: a }), ...(h && { 'hidden-gem': h }) } });
const n = (pins, impressions, outboundClicks = 0) => ({ pins, impressions, saves: 0, outboundClicks });

test('판정일 전에는, 그리고 판정일 뒤 새로 잰 숫자가 없으면 아무것도 멈추지 않는다', () => {
  assert.deepEqual(stoppedTypes(trial, [row('2027-01-04', n(40, 0), n(16, 0))], '2027-01-10'), []);
  assert.deepEqual(stoppedTypes(trial, [row('2027-01-04', n(40, 0), n(16, 0))], '2027-01-12'), []);
  assert.deepEqual(stoppedTypes(trial, [], '2027-01-12'), []);
  assert.deepEqual(stoppedTypes(undefined, [row('2027-01-11', n(40, 0))], '2027-01-12'), []);
});

test('방문도 없고 거의 보이지도 않은 종류만 멈춘다', () => {
  const weeks = [row('2027-01-11', n(80, 12), n(30, 45))];
  assert.deepEqual(stoppedTypes(trial, weeks, '2027-01-11'), ['attraction']);
  assert.deepEqual(slugs(choosePins([guide('palace'), guide('alley', { category: 'hidden-gem' })], { stopped: ['attraction'], today: TODAY })), ['alley']);
});

test('다시 보이기 시작한 종류는 2월 8일까지 기다리고, 그때도 방문이 없으면 멈춘다', () => {
  const weeks = [row('2027-01-11', n(80, 240), n(30, 90)), row('2027-02-08', n(200, 700), n(80, 200))];
  assert.deepEqual(stoppedTypes(trial, weeks, '2027-02-07'), []);
  assert.deepEqual(stoppedTypes(trial, weeks, '2027-02-08'), ['attraction', 'hidden-gem']);
});

test('방문을 한 번이라도 데려온 종류는 계속한다. 30일 창에서 그 방문이 지나갔어도', () => {
  const weeks = [row('2027-01-11', n(80, 12, 1), n(30, 3)), row('2027-02-15', n(200, 5, 0), n(80, 1))];
  assert.deepEqual(stoppedTypes(trial, weeks, '2027-02-15'), ['hidden-gem']);
});

test('멈춘 뒤에라도 방문이 오면 그 종류는 다시 만든다', () => {
  const weeks = [row('2027-01-11', n(80, 12), n(30, 3)), row('2027-01-25', n(80, 9, 1), n(30, 2))];
  assert.deepEqual(stoppedTypes(trial, weeks.slice(0, 1), '2027-01-18'), ['attraction', 'hidden-gem']);
  assert.deepEqual(stoppedTypes(trial, weeks, '2027-01-25'), ['hidden-gem']);
});

test('어느 주에 숫자를 못 받아도 이미 멈춘 종류가 풀리지 않는다', () => {
  const weeks = [row('2027-01-11', n(80, 12), n(30, 45)), { at: '2027-01-18', trial: {} }, { at: '2027-01-25' }];
  assert.deepEqual(stoppedTypes(trial, weeks, '2027-01-25'), ['attraction']);
});

test('새 핀이 하나도 없던 종류는 판정하지 않는다', () => {
  assert.deepEqual(stoppedTypes(trial, [row('2027-01-11', n(80, 12))], '2027-01-11'), ['attraction']);
});

test('핀 만드는 프로그램이 이 선택을 쓴다', () => {
  const src = readFileSync(new URL('../pinterest-publish.mjs', import.meta.url), 'utf8');
  assert.match(src, /choosePins\(/);
  assert.match(src, /stoppedTypes\(/);
  // Without the date a new pin was made, the trial has nothing to measure.
  assert.match(src, /pinnedAt \?\?= \{\}\)\[post\.slug\] = today/);
});
