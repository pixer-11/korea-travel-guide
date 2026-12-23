import { test } from 'node:test';
import assert from 'node:assert/strict';
import { climateCredit, climatePeriods, climateSource, climateSources, climateSourceUrl } from './climateSource.ts';

const LANGS = ['en', 'ko', 'ja', 'es', 'zh'];
const row = (source, km, period = [1991, 2020], n = 'Harbin') => ({ source, km, period, station: { n } });

test('출처 줄에는 기관과 연도가 있고, 채워지지 않은 자리가 없다', () => {
  for (const l of LANGS) for (const src of ['wmo', 'wwis', 'cwa', 'jma', 'nasa']) for (const km of [null, 3, 18]) for (const p of [[1991, 2020], null]) {
    const line = climateCredit(row(src, km, p), l);
    assert.ok(line.includes(climateSource(src, l)), `${l} ${src}: ${line}`);
    assert.ok(!/[{}]|undefined|null|NaN/.test(line), `${l}: ${line}`);
    if (p) assert.match(line, /1991.2020/);
    assert.ok(climateSourceUrl(src).startsWith('https://'));
  }
});
test('10km 넘게 떨어진 관측소는 거리를, 도시 단위 자료는 도시 이름을 적는다', () => {
  assert.equal(climateCredit(row('wmo', 17.6), 'en'), '1991–2020 averages from a station 18 km away, World Meteorological Organization');
  assert.equal(climateCredit(row('wmo', 4), 'en'), '1991–2020 averages, World Meteorological Organization');
  // 그 자료의 좌표는 관측소가 아니라 도시의 것이라 거리를 말할 수 없다.
  assert.equal(climateCredit(row('wwis', 17.6, [1991, 2020], 'Vancouver, British Columbia'), 'en'), '1991–2020 averages for Vancouver, World Meteorological Organization');
  assert.ok(!/km/.test(climateCredit(row('wmo', null), 'en'))); // 위치를 모르는 교외
  assert.ok(climateCredit(row('wwis', 20, null), 'ko', () => '하얼빈').startsWith('하얼빈의 장기 평균'));
});
test('표의 연도: 흔한 것을 먼저, 다른 도시는 이름과 함께', () => {
  const rows = [{ name: 'Paris', period: [1991, 2020] }, { name: 'Lyon', period: [1971, 2000] }, { name: 'Nice', period: [1991, 2020] }, { name: 'Lima', period: null }];
  assert.equal(climatePeriods(rows, 'en'), '1991–2020; Lyon 1971–2000; Lima years not stated');
  assert.equal(climatePeriods(rows.slice(0, 1), 'ko'), '1991~2020년');
  assert.equal(climateSources(['wmo', 'wwis', 'cwa'], 'zh'), '世界气象组织、台湾气象署');
});
