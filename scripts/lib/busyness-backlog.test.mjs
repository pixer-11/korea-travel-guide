import test from 'node:test';
import assert from 'node:assert/strict';
import { MONTH_CREDITS, contradicted, creditsThisMonth, ledgerText, pickBacklog, withBusyness, shutNow } from './busyness-backlog.mjs';
import { readFrontmatter } from './frontmatter-edit.mjs';

const g = (slug, over = {}) => ({ slug, pubDate: '2026-11-01', updated: null, reviews: 100, askable: true, ...over });
const forecast = { weekdayQuiet: [9], weekdayBusy: [13, 14], weekendQuiet: [], weekendBusy: [19, 20], venueId: 'ven_1' };

test('the second question: two weeks on, the most visited first, eight a day', () => {
  const guides = [g('small', { reviews: 5 }), g('big', { reviews: 9000 }), g('new', { pubDate: '2026-12-20', reviews: 99999 }), g('has', { updated: '2026-11-01' }), g('no-address', { askable: false }), g('empty'), g('kept')];
  const asked = { empty: '2026-12-01', kept: { day: '2026-12-02', forecast, says: ['x'] } };
  assert.deepEqual(pickBacklog(guides, asked, { today: '2027-01-01' }).map((x) => x.slug), ['big', 'small']);
  assert.deepEqual(pickBacklog(guides, asked, { today: '2027-01-03' }).map((x) => x.slug), ['new', 'big', 'small'], 'fourteen days after 20 December');
  assert.deepEqual(pickBacklog(guides, asked, { today: '2027-03-01' }).map((x) => x.slug), ['new', 'big', 'empty', 'small'], 'an empty place again after three months, a kept forecast never');
  assert.equal(pickBacklog(Array.from({ length: 30 }, (_, i) => g(`p${i}`)), {}, { today: '2027-01-01' }).length, 8);
});

test('what this month has cost, and no question past the minimum', () => {
  const guides = [g('a', { updated: '2027-01-03' }), g('b', { pubDate: '2027-01-02' }), g('c', { pubDate: '2027-01-02', updated: '2027-01-02' }), g('old', { updated: '2026-12-28' })];
  const asked = { x: '2027-01-04', y: '2026-12-28', z: { day: '2027-01-05', forecast, says: [] } };
  assert.equal(creditsThisMonth(guides, asked, '2027-01-06'), 2 + 1 + 2 + 1 + 2);
  const full = Array.from({ length: MONTH_CREDITS / 2 - 1 }, (_, i) => g(`f${i}`, { updated: '2027-01-02' }));
  const waiting = [g('w1'), g('w2'), g('w3')];
  assert.equal(pickBacklog([...full, ...waiting], {}, { today: '2027-01-20' }).length, 1, 'two credits left');
  assert.equal(pickBacklog([...full, g('last', { updated: '2027-01-02' }), ...waiting], {}, { today: '2027-01-20' }).length, 0);
  assert.equal(pickBacklog([...full, g('last', { updated: '2027-01-02' }), ...waiting], {}, { today: '2027-02-01' }).length, 3, 'a new month');
});

const guide = (tail = 'pubDate: 2026-11-01\n', body = 'A hall by the river.\n') =>
  `---\ntitle: The Hall\ndescription: A market hall.\nplace:\n  name: The Hall\n  lat: 1.5\n  openingHours:\n${['Mon', 'Tues', 'Wednes', 'Thurs', 'Fri', 'Satur', 'Sun'].map((d) => `    - "${d}day: 9:00 AM – 6:00 PM"`).join('\n')}\n${tail}---\n${body}`;

test('the forecast goes into the place block and nothing else changes', () => {
  for (const raw of [guide(), guide(''), guide().replaceAll('\n', '\r\n')]) {
    const out = withBusyness(raw, forecast, '2027-01-03');
    const { busyness, ...place } = readFrontmatter(out).place;
    assert.deepEqual(place, readFrontmatter(raw).place);
    assert.equal(out.length - out.replace(/ {2}busyness:[\s\S]*?venueId: 'ven_1'\r?\n?/, '').length > 0, true);
    assert.deepEqual([busyness.weekdayQuiet, busyness.weekdayBusy, busyness.venueId], [[9], [13, 14], 'ven_1']);
    assert.equal('weekendBusy' in busyness, false, 'closed at 7pm: the pavement is not the hall');
    assert.equal(out.includes('\r\n'), raw.includes('\r\n'));
    assert.equal(/[^\r]\n/.test(out) && out.includes('\r\n'), false, 'one kind of line ending');
    assert.throws(() => withBusyness(out, forecast, '2027-01-04'), /already/);
  }
  assert.throws(() => withBusyness('---\ntitle: x\n---\nbody\n', forecast, '2027-01-03'), /no place/);
});

test('a guide that says the opposite is noticed before the forecast stands beside it', () => {
  assert.deepEqual(contradicted(guide(undefined, 'Come for lunch on a weekday, the quietest time in the hall.\n'), forecast), ['Come for lunch on a weekday, the quietest time in the hall.']);
  assert.deepEqual(contradicted(guide(undefined, 'Come right at opening on a weekday, before the lunch crowd.\n'), forecast), []);
  // Seven to nine in the evening is past closing time and gone from the forecast.
  assert.deepEqual(contradicted(guide(undefined, 'Weekend evenings are quietest.\n'), forecast), []);
});

// 2026-12-28: a forecast went into the guide to a footbridge that had been shut for four weeks.
test('a place that is shut is not asked about; one with short winter hours is', () => {
  assert.equal(shutNow({ businessStatus: 'OPERATIONAL', hoursOmitted: 'The bridge has been closed to walkers since 2 December 2026, with no reopening date announced' }), true);
  assert.equal(shutNow({ hoursOmitted: 'closed to visitors since 2025 (border fighting)' }), true);
  assert.equal(shutNow({ hoursOmitted: 'The old villa is closed for restoration (planned until the end of 2027); the text gives the hours of the Elephantine site' }), true);
  assert.equal(shutNow({ businessStatus: 'CLOSED_TEMPORARILY' }), true);
  assert.equal(shutNow({ businessStatus: 'OPERATIONAL', hoursOmitted: 'hours change six times a year and it closes for maintenance 4–15 January 2027 (banffjaspercollection.com)' }), false);
  assert.equal(shutNow({ hoursOmitted: 'closed on most Mondays and from early January to mid-February; shorter hours in winter' }), false);
  assert.equal(shutNow({ openingHours: ['Monday: Closed'] }), false);
  assert.equal(shutNow(undefined), false);
});

test('the ledger reads back as it was, one place a line', () => {
  const asked = { b: '2026-12-28', a: { day: '2027-01-02', forecast, says: ['"Go at night."'] } };
  assert.deepEqual(JSON.parse(ledgerText(asked)), asked);
  assert.equal(ledgerText(asked).split('\n').length, 5);
  assert.deepEqual(JSON.parse(ledgerText({})), {});
});
