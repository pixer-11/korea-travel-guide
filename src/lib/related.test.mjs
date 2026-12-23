import test from 'node:test';
import assert from 'node:assert/strict';
import { distKm, pickRelated } from './related.mjs';

const today = new Date('2026-12-24T00:00:00Z');
const ev = (id, region, start, end = start, place) => ({ id, data: { category: 'event', region, eventStartDate: new Date(start), eventEndDate: new Date(end), place } });
const spot = (id, region, place, category = 'attraction') => ({ id, data: { category, region, place } });
const ids = (post, list, opts) => pickRelated(post, list, { today, ...opts }).map((x) => x.r.id);

test('a finished event gives way to everything live in the country', () => {
  // The Beijing concert page of 2026-12-24: three finished events beside it.
  const show = ev('concert', 'Beijing', '2026-12-28');
  const list = [
    ev('marathon', 'Beijing', '2026-11-01'), ev('fair', 'Beijing', '2026-10-10'),
    spot('far-museum', 'Xiamen', { lat: 24.4, lng: 118.1 }), spot('temple', 'Beijing', { lat: 39.9, lng: 116.4 }),
  ];
  assert.deepEqual(ids(show, list), ['temple', 'far-museum', 'marathon', 'fair']);
});

test('a finished event still fills a place nothing live can take', () => {
  assert.deepEqual(ids(spot('a', 'Macau'), [ev('gp', 'Macau', '2026-11-19')]), ['gp']);
});

test('between events of one city the nearer in time comes first', () => {
  const show = ev('wtt', 'Shanghai', '2027-01-19', '2027-01-24');
  const list = [ev('a-june-show', 'Shanghai', '2027-06-12'), ev('z-january-show', 'Shanghai', '2027-01-16'), { id: 'no-date', data: { category: 'event', region: 'Shanghai' } }];
  assert.deepEqual(ids(show, list), ['z-january-show', 'a-june-show', 'no-date']);
});

test('on the page of a finished event, near means near today', () => {
  const done = ev('done', 'Seoul', '2026-05-01');
  assert.deepEqual(ids(done, [ev('a-spring', 'Seoul', '2027-05-02'), ev('b-newyear', 'Seoul', '2026-12-31')]), ['b-newyear', 'a-spring']);
});

test('the order between places is what it was: city, day trip, country; nearest first', () => {
  const here = spot('here', 'Osaka', { lat: 34.69, lng: 135.5 });
  const list = [
    spot('tokyo', 'Tokyo', { lat: 35.68, lng: 139.76 }), spot('kyoto', 'Kyoto', { lat: 35.01, lng: 135.77 }),
    spot('osaka-far', 'Osaka', { lat: 34.8, lng: 135.6 }), spot('osaka-near', 'Osaka', { lat: 34.7, lng: 135.51 }),
    spot('osaka-cafe', 'Osaka', { lat: 34.69, lng: 135.5 }, 'cafe'),
  ];
  assert.deepEqual(ids(here, list), ['osaka-near', 'osaka-far', 'osaka-cafe', 'kyoto']);
  assert.equal(ids(here, list, { n: 9 }).includes('here'), false);
});

test('guides without coordinates keep a fixed order', () => {
  const list = ['c', 'a', 'b'].map((id) => spot(id, 'Lima'));
  assert.deepEqual(ids(spot('x', 'Lima'), list), ['a', 'b', 'c']);
  assert.equal(distKm(undefined, undefined), Infinity);
});
