import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NEAR_KM, RISE_M, cityPoint, km, namesake, placeKey, snowy, stationFor, stationMonths, weatherCity } from './climate-stations.mjs';

// 글마다 그 도시 관측소의 값을 싣는다. 여기서 틀리면 뉴욕 글이 다시 남의 기온을 보여 준다.
const DATA = JSON.parse(readFileSync('data/climate-stations.json', 'utf8'));
const S = (n, lat, lng, el) => ({ n, lat, lng, el, src: 'wmo', m: Array.from({ length: 12 }, () => [20, 10, 50, 5]) });
const made = (cities, ...stations) => ({ cities, stations: { X: stations } });
const at = (lat, lng) => ({ country: 'X', region: 'Town', point: { lat, lng } });

test('가까워도 높이가 다르면 쓰지 않는다: 산 위 도시에 아랫마을 값을 싣지 않는다', () => {
  const valley = S('Valley', 10, 100, 100);
  assert.equal(stationFor(made({ 'X|Town': 1500 }, valley), at(10.1, 100)), null);
  assert.equal(stationFor(made({ 'X|Town': 350 }, valley), at(10.1, 100)).station.n, 'Valley');
});
test('30km 밖은 쓰지 않고, 도시 높이를 모르면 15km 까지만', () => {
  const s = S('A', 10, 100, 100);
  assert.ok(km(s, { lat: 10.25, lng: 100 }) < 30 && km(s, { lat: 10.29, lng: 100 }) > 30);
  assert.ok(stationFor(made({ 'X|Town': 100 }, s), at(10.25, 100)));
  assert.equal(stationFor(made({ 'X|Town': 100 }, s), at(10.29, 100)), null);
  assert.equal(stationFor(made({}, s), at(10.25, 100)), null);
  assert.ok(stationFor(made({}, s), at(10.1, 100)));
});
test('높이가 맞는 쪽이 조금 더 멀어도 이긴다', () => {
  const near = S('Hill', 10.02, 100, 390), far = S('Same height', 10.1, 100, 100);
  assert.equal(stationFor(made({ 'X|Town': 100 }, near, far), at(10, 100)).station.n, 'Same height');
});
test('좌표가 없으면 없다고 한다', () => {
  assert.equal(cityPoint([{}, null, undefined, { lat: 1 }]), null);
  assert.equal(stationFor(DATA, { country: 'Japan', region: 'Tokyo', point: null }), null);
  assert.deepEqual(cityPoint([{ lat: 1, lng: 9 }, { lat: 50, lng: 9 }, { lat: 2, lng: 9 }]), { lat: 2, lng: 9 }); // 하나가 엉뚱해도 가운데는 그대로
});
test('좌표 없는 행사 도시: 같은 이름 관측소가 한 곳뿐일 때만 쓴다', () => {
  const two = { stations: { X: [S('Springfield', 10, 100, 5), S('SPRINGFIELD', 40, 100, 5)] } };
  assert.equal(namesake(two, { country: 'X', region: 'Springfield' }), null);
  assert.equal(namesake({ stations: { X: [S('SPRING FIELD', 10, 100, 5)] } }, { country: 'X', region: 'Springfield' }).station.n, 'SPRING FIELD');
  assert.equal(namesake(DATA, { country: 'Philippines', region: 'Pasay' }), null);
});
test('교외 공연장은 그 도시의 날씨를 쓴다, 표에 적힌 도시마다 관측소가 있다', () => {
  assert.equal(weatherCity('Philippines', 'Pasay'), 'Manila');
  assert.equal(weatherCity('Philippines', 'Cebu'), 'Cebu');
  assert.equal(weatherCity('Canada', 'Hamilton'), 'Hamilton'); // 토론토에서 60km, 넣지 않았다
  const src = readFileSync('src/lib/climate-stations.mjs', 'utf8');
  const table = /const SUBURBS = (\{[\s\S]*?\n\});/.exec(src)[1];
  const cities = Object.entries(new Function(`return ${table}`)()).flatMap(([c, l]) => Object.keys(l).map((r) => [c, r]));
  assert.ok(cities.length > 15);
  for (const [c, r] of cities) assert.ok(placeKey(c, r) in DATA.cities, `${r}: 글이 없어 관측소를 찾지 못한다`);
});
test('관측소에서 멀거나 훨씬 높은 명소는 목록에 있다: 심불라크, 바나힐, 무지개산', () => {
  for (const id of ['almaty-shymbulak', 'da-nang-ba-na-hills', 'cusco-vinicunca-rainbow-mountain']) assert.ok(DATA.apart.some((x) => x === id || x.startsWith(id)), `${id} 이 없다`);
  assert.ok(!DATA.apart.includes('new-york-central-park') && !DATA.apart.includes('seoul-gyeongbokgung-palace'));
  assert.ok(DATA.apart.length > 60 && DATA.apart.length < 250, `${DATA.apart.length}편`);
  assert.ok(NEAR_KM === 30 && RISE_M === 300); // 설명 페이지에 적힌 거리
});
test('얼 만큼 추운 달의 비 온 날에는 눈도 들어 있다', () => {
  assert.ok(snowy({ hi: 0, lo: -6 }) && snowy({ hi: 7, lo: 1 }));
  assert.ok(!snowy({ hi: 31, lo: 24 }) && !snowy({ hi: 10, lo: 2 }));
});
test('달마다 반올림한 값, 비 온 날 수는 없으면 넣지 않는다', () => {
  const m = stationMonths({ m: Array.from({ length: 12 }, () => [20.4, -0.6, 49.5, null]) });
  assert.deepEqual(m[0], { m: 1, hi: 20, lo: -1, rain: 50 });
  assert.equal(stationMonths(S('A', 1, 1, 1))[11].days, 5);
});
test('실제 자료: 널리 알려진 값과 맞는다', () => {
  const hit = (country, region, lat, lng) => stationMonths(stationFor(DATA, { country, region, point: { lat, lng } }).station);
  const near = (v, want, by = 2) => assert.ok(Math.abs(v - want) <= by, `${v} 이 ${want} 와 다르다`);
  near(hit('United States', 'New York', 40.75, -73.98)[0].hi, 4);
  near(hit('Kazakhstan', 'Almaty', 43.24, 76.92)[6].hi, 31);
  near(hit('Germany', 'Berlin', 52.52, 13.4)[0].hi, 3);
  near(hit('Thailand', 'Bangkok', 13.75, 100.5)[3].hi, 36);
  near(hit('Singapore', 'Singapore', 1.29, 103.85)[5].hi, 32);
});
