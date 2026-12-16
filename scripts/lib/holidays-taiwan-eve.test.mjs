import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-16: Taiwan's Lunar New Year showed two "Chinese New Year's Eve" days.
// From 2026 the day before the eve (小年夜) is a day off too, and the `holidays`
// package files it under the eve's own name. The DGPA calendars: 2026 小年夜 is
// Sunday 15 February with its day off on Friday 20 February, 除夕 16 February;
// 2027 小年夜 is Thursday 4 February, 除夕 Friday 5 February, holiday 4-10
// February. holidays-export.py now renames it by date.
// These read the stored data and the export script; CI has no Python.
const facts = JSON.parse(readFileSync(new URL('../../data/country-facts.json', import.meta.url), 'utf8'));
const tw = facts.countries.Taiwan.holidays;
const i18n = JSON.parse(readFileSync(new URL('../../src/i18n/holidays.json', import.meta.url), 'utf8'));

const lny = (from, to) => tw.filter((h) => h.date >= from && h.date <= to);

test('each Taiwan Lunar New Year has exactly one eve', () => {
  for (const year of ['2026', '2027']) {
    const eves = tw.filter((h) => h.date.startsWith(year) && h.localName === '農曆除夕');
    assert.equal(eves.length, 1, `${year}: ${eves.map((h) => h.date).join(', ')}`);
  }
});

test('2026 matches the DGPA calendar', () => {
  const byDate = Object.fromEntries(lny('2026-02-14', '2026-02-22').map((h) => [h.date, h.localName]));
  assert.deepEqual(byDate, {
    '2026-02-15': '小年夜',
    '2026-02-16': '農曆除夕',
    '2026-02-17': '春節',
    '2026-02-18': '春節',
    '2026-02-19': '春節',
    '2026-02-20': '小年夜（補假）',
  });
});

test('2027 matches the DGPA calendar (4-10 February)', () => {
  const byDate = Object.fromEntries(lny('2027-02-01', '2027-02-14').map((h) => [h.date, h.localName]));
  assert.deepEqual(byDate, {
    '2027-02-04': '小年夜',
    '2027-02-05': '農曆除夕',
    '2027-02-06': '春節',
    '2027-02-07': '春節',
    '2027-02-08': '春節',
    '2027-02-09': '春節（補假）',
    '2027-02-10': '春節（補假）',
  });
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
