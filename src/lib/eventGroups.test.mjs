import test from 'node:test';
import assert from 'node:assert/strict';
import { eventGroupOf, groupUpcomingEvents } from './eventGroups.mjs';

const TODAY = new Date('2026-09-14T00:00:00Z');
const LABELS = { now: 'NOW', tba: 'TBA', month: (d) => d.toISOString().slice(0, 7) };

test('a run that opened months ago is on now, not filed under its opening month', () => {
  // Yoko Ono, Istanbul: 2026-06-25 → 2026-12-15. This is the case that put a
  // "June 2026" heading at the top of the hub in September.
  assert.equal(eventGroupOf({ eventStartDate: '2026-06-25' }, TODAY).kind, 'now');
});

test('an event that starts today is on now', () => {
  assert.equal(eventGroupOf({ eventStartDate: '2026-09-14' }, TODAY).kind, 'now');
});

test('an event that starts tomorrow keeps its month heading', () => {
  const g = eventGroupOf({ eventStartDate: '2026-09-15' }, TODAY);
  assert.equal(g.kind, 'month');
  assert.equal(g.start.toISOString().slice(0, 10), '2026-09-15');
});

test('missing or unparseable start dates fall back to date-TBA', () => {
  assert.equal(eventGroupOf({}, TODAY).kind, 'tba');
  assert.equal(eventGroupOf({ eventStartDate: 'someday' }, TODAY).kind, 'tba');
});

test('groups read: on now, then future months in caller order, then undated', () => {
  const out = groupUpcomingEvents(
    [
      { id: 'ongoing', data: { eventStartDate: '2026-06-25' } },
      { id: 'oct', body: 'Doors open October 1.', data: { eventStartDate: '2026-10-01' } },
      { id: 'oct2', data: { eventStartDate: '2026-10-20' } },
      { id: 'nov', data: { eventStartDate: '2026-11-03' } },
      { id: 'undated', data: {} },
    ],
    LABELS,
    TODAY,
  );
  assert.deepEqual(
    out.map(([k, v]) => [k, v.map((p) => p.id)]),
    [['NOW', ['ongoing']], ['2026-10', ['oct', 'oct2']], ['2026-11', ['nov']], ['TBA', ['undated']]],
  );
});

test('empty groups produce no heading at all', () => {
  const out = groupUpcomingEvents([{ id: 'oct', data: { eventStartDate: '2026-10-01' } }], LABELS, TODAY);
  assert.deepEqual(out.map(([k]) => k), ['2026-10']);
  assert.deepEqual(groupUpcomingEvents([], LABELS, TODAY), []);
});

test('"진행 중" 안에서는 먼저 끝나는 것이 위로 — 6개월 전시가 3주 남은 축제를 가리지 않는다', () => {
  const out = groupUpcomingEvents(
    [
      { id: 'runs-to-december', data: { eventStartDate: '2026-06-25', eventEndDate: '2026-12-15' } },
      { id: 'closes-this-month', data: { eventStartDate: '2026-08-01', eventEndDate: '2026-09-30' } },
      { id: 'no-end-date', data: { eventStartDate: '2026-07-01' } },
    ],
    LABELS,
    TODAY,
  );
  assert.deepEqual(out[0][1].map((p) => p.id), ['closes-this-month', 'runs-to-december', 'no-end-date']);
});

// /events/indonesia/ on 24 December: "Lovely December Toraja · Dec 1 – 31 · 8 days left"
// under "On now", when all the guide knows is "in December" (2026-12-24).
test('an event known only by its month waits under that month', () => {
  const kind = (s, e, day, byMonth = true) => eventGroupOf({ eventStartDate: s, eventEndDate: e }, new Date(day + 'T12:00:00Z'), byMonth).kind;
  assert.equal(kind('2026-12-01', '2026-12-31', '2026-12-24'), 'month');
  assert.equal(kind('2026-12-01', '2026-12-31', '2026-12-24', false), 'now', 'a dated run is still on');
  // The Paris autumn festival, September to December: somewhere in September, surely on by October.
  assert.equal(kind('2026-09-01', '2026-12-31', '2026-09-20'), 'month');
  assert.equal(kind('2026-09-01', '2026-12-31', '2026-10-01'), 'now');
  // Only the year was announced (K-Pop Forever, Madrid).
  assert.equal(kind('2026-01-01', '2026-12-31', '2026-12-24'), 'tba');
  assert.equal(kind('2026-01-01', '2026-12-31', '2026-12-24', false), 'now');
});

test('inside a month the events with a day come before those without one', () => {
  const out = groupUpcomingEvents([
    { id: 'in-october', body: 'returns in October 2026', data: { eventStartDate: '2026-10-01', eventEndDate: '2026-10-31' } },
    { id: 'oct-3', body: 'October 3', data: { eventStartDate: '2026-10-03', eventEndDate: '2026-10-03' } },
    { id: 'oct-1', body: 'opens on October 1', data: { eventStartDate: '2026-10-01', eventEndDate: '2026-10-02' } },
  ], LABELS, TODAY);
  assert.deepEqual(out, [['2026-10', out[0][1]]]);
  assert.deepEqual(out[0][1].map((p) => p.id), ['oct-3', 'oct-1', 'in-october']);
});
