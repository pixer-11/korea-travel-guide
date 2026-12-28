import test from 'node:test';
import assert from 'node:assert/strict';

process.env.BESTTIME_API_KEY = 'pri_test'; // read once, when the module loads
const { busynessDiagnostics, busynessReport, fetchBusyness, forecastHours, isAnswer, isSameVenue, lastMiss, missKind } = await import('./besttime.mjs');

test('"we have nothing for this place" is an answer, whatever the status says', () => {
  // The replies as they came on 2026-12-28, both with HTTP 404.
  const none = { status: 'Error', message: 'Venue found, but could not forecast this venue. The venue does not have enough volume.' };
  assert.equal(missKind(404, none), 'noData');
  assert.equal(missKind(404, { status: 'Error', message: 'Could not find venue. Please include the name and address.' }), 'noData');
  assert.ok(isAnswer('noData') && isAnswer('otherPlace'));
});

test('being locked out or not answered at all is told apart from it', () => {
  assert.equal(missKind(402, null), 'quota');
  assert.equal(missKind(429, { message: 'Too many requests' }), 'quota');
  assert.equal(missKind(400, { message: 'Not enough forecast credits' }), 'quota');
  assert.equal(missKind(404, { message: 'Could not forecast this venue: monthly limit reached' }), 'quota', 'the place is asked again');
  assert.equal(missKind(401, null), 'authFailed');
  assert.equal(missKind(400, { message: 'Invalid api key' }), 'authFailed');
  assert.equal(missKind(500, null), 'apiError');
  assert.equal(missKind(404, null), 'apiError', 'a 404 without a word is no statement about the place');
  for (const kind of ['quota', 'authFailed', 'apiError', 'network', 'noKey']) assert.equal(isAnswer(kind), false, kind);
});

test('a forecast counts only for the place it was asked for', () => {
  const ours = { id: 'ChIJ1', name: 'Tikka Café', lat: 19.0607, lng: 72.8362 };
  const info = (over) => ({ place_id: 'ChIJ1', venue_name: 'Tikka Cafe', venue_lat: 19.0608, venue_lon: 72.8361, ...over });
  assert.ok(isSameVenue(ours, info()));
  assert.equal(isSameVenue(ours, info({ venue_lat: 19.0702 })), false, 'its old address, a kilometre away');
  assert.equal(isSameVenue(ours, info({ place_id: 'ChIJ2', venue_name: 'City Museum' })), false, 'the museum next door');
  // One side without an id: the names have to agree, on the spot itself.
  assert.ok(isSameVenue(ours, info({ place_id: undefined })), 'an accent is no difference');
  assert.equal(isSameVenue(ours, info({ place_id: undefined, venue_name: 'City Museum' })), false);
  assert.equal(isSameVenue(ours, info({ place_id: undefined, venue_lat: 19.0702 })), false);
  assert.ok(isSameVenue(undefined, info()), 'nothing to hold it against');
});

const week = (quiet, busy, days = [0, 1, 2, 3, 4, 5, 6]) => days.map((d) => ({ day_info: { day_int: d }, quiet_hours: quiet(d), busy_hours: busy(d) }));

test('weekdays and weekend, by what most of their days say', () => {
  const out = forecastHours({ analysis: week((d) => (d === 4 ? [3, 21] : [3, 9]), (d) => (d > 4 ? [13, 14] : [])), venue_info: { venue_id: 'ven_1' } });
  assert.deepEqual(out, { weekdayQuiet: [9], weekdayBusy: [], weekendQuiet: [9], weekendBusy: [13, 14], venueId: 'ven_1' });
  assert.equal(forecastHours({ analysis: week(() => [2, 3], () => []) }), null, 'only the dead of night');
  assert.equal(forecastHours({ analysis: [] }), null);
  assert.equal(forecastHours(null), null);
});

test('what came of a question is counted under its own name', async () => {
  const real = globalThis.fetch;
  const answer = (status, body) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };
  const place = { id: 'ChIJ1', name: 'A', lat: 1, lng: 1 };
  const good = { status: 'OK', analysis: week(() => [9], () => [13]), venue_info: { venue_id: 'ven_1', place_id: 'ChIJ1', venue_lat: 1, venue_lon: 1 } };
  try {
    answer(200, good);
    assert.deepEqual((await fetchBusyness('A', 'Street 1', place)).weekendBusy, [13]);
    assert.equal(lastMiss(), null);
    answer(200, { ...good, venue_info: { ...good.venue_info, place_id: 'ChIJ9' } });
    assert.equal(await fetchBusyness('A', 'Street 1', place), null);
    assert.equal(lastMiss(), 'otherPlace');
    answer(404, { status: 'Error', message: 'Could not find venue' });
    assert.equal(await fetchBusyness('A', 'Street 1', place), null);
    assert.equal(lastMiss(), 'noData');
    answer(503, {});
    await fetchBusyness('A', 'Street 1', place);
    assert.equal(lastMiss(), 'apiError');
    globalThis.fetch = async () => { throw new Error('offline'); };
    await fetchBusyness('A', 'Street 1', place);
    assert.equal(lastMiss(), 'network');
    await fetchBusyness('A', '', place);
    assert.equal(lastMiss(), 'noAddress');
  } finally { globalThis.fetch = real; }
  assert.deepEqual(busynessDiagnostics(), { noKey: 0, noAddress: 1, noData: 1, otherPlace: 1, quota: 0, authFailed: 0, apiError: 1, network: 1, ok: 1 });
});

test('the owner is told when we are locked out, not when a place has nothing', () => {
  const none = { noKey: 0, noAddress: 0, noData: 0, otherPlace: 0, quota: 0, authFailed: 0, apiError: 0, network: 0, ok: 0 };
  assert.deepEqual(busynessReport({ ...none, ok: 3, noData: 2, noAddress: 1, otherPlace: 1 }), { asked: 7, line: '3 with data, 3 none listed, 1 answered for another place', lockedOut: false, away: false });
  assert.equal(busynessReport({ ...none, ok: 2, apiError: 3 }).away, false, 'some were answered');
  assert.equal(busynessReport({ ...none, apiError: 2 }).away, false, 'a hiccup');
  assert.equal(busynessReport({ ...none, apiError: 4, network: 1 }).away, true, 'nobody answered: 16-20 October');
  // The words publish.yml looks for.
  assert.match(busynessReport({ ...none, noKey: 5 }).line, /BESTTIME_API_KEY not set/);
  assert.match(busynessReport({ ...none, quota: 1 }).line, /credits exhausted/);
  assert.match(busynessReport({ ...none, authFailed: 1 }).line, /BestTime key rejected/);
  for (const kind of ['noKey', 'quota', 'authFailed']) assert.equal(busynessReport({ ...none, [kind]: 1, ok: 1 }).lockedOut, true, kind);
});
