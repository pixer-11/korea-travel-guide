import test from 'node:test';
import assert from 'node:assert/strict';
import { chinaMap, gcjToWgs, mapPoint, venueNameZh, wgsToGcj } from './china-maps.mjs';

const metres = (a, b) => Math.hypot((a.lat - b.lat) * 111200, (a.lng - b.lng) * 111200 * Math.cos((a.lat * Math.PI) / 180));

test('undoing the shift returns the point it came from', () => {
  for (const [lat, lng] of [[39.9087, 116.3975], [30.2319, 120.1485], [18.25, 109.5], [45.77, 126.62]]) {
    const g = wgsToGcj(lat, lng);
    assert.ok(metres({ lat, lng }, g) > 200 && metres({ lat, lng }, g) < 900, 'the shift is hundreds of metres');
    assert.ok(metres({ lat, lng }, gcjToWgs(g.lat, g.lng)) < 1);
  }
});

test('only mainland China is shifted', () => {
  const p = { lat: 22.2819, lng: 114.1589 };
  for (const c of ['Hong Kong', 'Macau', 'Taiwan', 'Japan', undefined]) assert.deepEqual(mapPoint(c, p.lat, p.lng), p);
  assert.notDeepEqual(mapPoint('China', p.lat, p.lng), p);
});

test('Amap gets longitude first, the stored point untouched, and names encoded', () => {
  assert.equal(chinaMap({ lat: 30.2319, lng: 120.1485, name: 'A & B', city: '杭州' }).href,
    'https://uri.amap.com/marker?position=120.1485,30.2319&name=A%20%26%20B&src=wanderatlas');
});

test('an event searches its Chinese venue name; an unknown venue gets no button', () => {
  assert.equal(venueNameZh('National Indoor Stadium (北京国家体育馆)'), '北京国家体育馆');
  assert.equal(venueNameZh('SPD Bank Oriental Sports Center'), '东方体育中心');
  assert.equal(venueNameZh('Some New Hall'), '');
  const m = chinaMap({ venue: 'SPD Bank Oriental Sports Center', city: '上海' });
  const q = new URL(m.href).searchParams;
  assert.equal(q.get('query'), '东方体育中心');
  assert.equal(q.get('region'), '上海');
  assert.match(m.label, /百度/);
  assert.equal(chinaMap({ venue: 'Some New Hall', city: '上海' }), null);
});
