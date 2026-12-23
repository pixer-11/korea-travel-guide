import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onGround, strayMonth, toStation } from './refresh-climate-stations.mjs';

// 나라별 기상 기관이 올린 표에도 오타와 틀린 좌표가 있다. 걸러낸 뒤에만 파일에 들어간다.
const YEAR = [[2, -6, 17, 6], [5, -4, 28, 6], [11, 2, 37, 7], [18, 8, 73, 8], [23, 13, 104, 9], [27, 18, 130, 10], [29, 22, 414, 17], [30, 23, 348, 15], [26, 17, 142, 9], [20, 10, 52, 6], [12, 3, 51, 9], [4, -4, 23, 8]];
const seoul = { n: 'Seoul', src: 'wmo', lat: 37.57, lng: 126.97, el: 86, p: [1991, 2020], m: YEAR };

test('멀쩡한 표는 그대로 들어간다', () => {
  const s = toStation(seoul);
  assert.equal(typeof s, 'object', String(s));
  assert.equal(s.m.length, 12);
  assert.deepEqual(s.p, [1991, 2020]);
});
test('한 달만 튀는 값은 오타다', () => {
  const typo = YEAR.map((x) => [...x]); typo[4][0] = 3; // 5월 최고 23도를 3도로
  assert.match(strayMonth(typo), /high of month 5/);
  assert.equal(strayMonth(YEAR), '');
  assert.equal(typeof toStation({ ...seoul, m: typo }), 'string');
});
test('빠진 달, 없는 좌표, 결측 표시(-9999)는 받지 않는다', () => {
  assert.equal(toStation({ ...seoul, m: YEAR.slice(0, 11) }), 'not twelve months');
  assert.equal(toStation({ ...seoul, lat: NaN }), 'no coordinates');
  assert.equal(toStation({ ...seoul, m: YEAR.map((x, i) => (i === 3 ? [-9999, 8, 73, 8] : x)) }), 'not twelve months');
});
test('비 온 날 수가 이상하면 그 값만 비운다', () => {
  const s = toStation({ ...seoul, m: YEAR.map((x) => [x[0], x[1], x[2], -99]) });
  assert.ok(s.m.every((x) => x[3] === null));
});
test('적힌 높이와 땅 높이가 다르면 자리가 틀린 것이다', () => {
  assert.equal(onGround({ n: 'Auckland Aero', el: 7 }, -1898), null); // 바다 한가운데
  assert.equal(onGround({ n: 'Poti', el: 1 }, 1116), null);
  assert.deepEqual(onGround({ n: 'Seoul', el: 86 }, 60), { n: 'Seoul', el: 86 });
  assert.equal(onGround({ n: 'Sharm El Sheikh', el: -876 }, 46).el, 46); // -876 은 "모름"
});
