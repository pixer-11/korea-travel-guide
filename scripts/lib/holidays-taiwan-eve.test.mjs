import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-16: Taiwan's Lunar New Year showed two "Chinese New Year's Eve" days.
// From 2026 the day before the eve (小年夜) is a day off too, and the `holidays`
// package files it under the eve's own name. The DGPA calendars: 2026 小年夜 is
// Sunday 15 February with its day off on Friday 20 February, 除夕 16 February;
// 2027 小年夜 is Thursday 4 February, 除夕 Friday 5 February, holiday 4-10
// February. holidays-export.py now renames it by date.
// These read the stored data and the export script; CI has no Python. The store
// holds this year and the next: in January the older of the two leaves it, so
// every year in the file is checked and none is asked for by number.
const facts = JSON.parse(readFileSync(new URL('../../data/country-facts.json', import.meta.url), 'utf8'));
const tw = facts.countries.Taiwan.holidays;
const i18n = JSON.parse(readFileSync(new URL('../../src/i18n/holidays.json', import.meta.url), 'utf8'));

const years = [...new Set(tw.map((h) => h.date.slice(0, 4)))];
const named = (year, name) => tw.filter((h) => h.date.startsWith(year) && h.localName === name).map((h) => h.date);
const nextDay = (iso) => new Date(Date.parse(iso) + 864e5).toISOString().slice(0, 10);

test('each Taiwan Lunar New Year has exactly one eve, between the day before it and the first day', () => {
  assert.equal(years.length, 2);
  for (const year of years) {
    const [eve, ...more] = named(year, '農曆除夕');
    assert.ok(eve && !more.length, `${year}: ${[eve, ...more].join(', ')}`);
    assert.equal(nextDay(named(year, '小年夜')[0]), eve, year);
    assert.equal(nextDay(eve), named(year, '春節')[0], year);
  }
});

const DGPA = {
  2026: {
    '2026-02-15': '小年夜',
    '2026-02-16': '農曆除夕',
    '2026-02-17': '春節',
    '2026-02-18': '春節',
    '2026-02-19': '春節',
    '2026-02-20': '小年夜（補假）',
  },
  2027: {
    '2027-02-04': '小年夜',
    '2027-02-05': '農曆除夕',
    '2027-02-06': '春節',
    '2027-02-07': '春節',
    '2027-02-08': '春節',
    '2027-02-09': '春節（補假）',
    '2027-02-10': '春節（補假）',
  },
};

test('the years whose DGPA calendar was read match it day by day', () => {
  for (const year of years.filter((y) => DGPA[y])) {
    const days = tw.filter((h) => h.date.startsWith(year) && /春節|除夕|小年夜/.test(h.localName));
    assert.deepEqual(Object.fromEntries(days.map((h) => [h.date, h.localName])), DGPA[year]);
  }
});

test('the renamed days have translations, and none calls the day before the eve the eve', () => {
  for (const key of ["Taiwan|Day before Chinese New Year's Eve", "Taiwan|Day before Chinese New Year's Eve (observed)"]) {
    const t = i18n[key];
    assert.ok(t && t.ko && t.ja && t.es && t.zh, key);
    assert.ok(!/除夕/.test(t.zh), `${key}: ${t.zh}`);
  }
});

test('the export renames the package label at the source', () => {
  const py = readFileSync(new URL('./holidays-export.py', import.meta.url), 'utf8');
  assert.match(py, /TW_SMALL_EVE = \("Day before Chinese New Year's Eve", "小年夜"\)/);
  assert.match(py, /if iso2 == "TW":\s*\n\s*relabel_taiwan\(rows\)/);
});
