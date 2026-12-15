import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-12-15: the Vietnam February guide called 4 February 2027 "29 Tết". The
// `holidays` package names the moved Tết day off "29 Tết" every year, but in
// 2027 the last lunar month has 29 days, so that day is the 28th (Ministry of
// Home Affairs notice 11483/TB-BNV: civil servants off 4-10 February 2027,
// "28 tháng Chạp" to the 5th day). holidays-export.py now renames it.
// These read the stored data and the export script; CI has no Python.
const facts = JSON.parse(readFileSync(new URL('../../data/country-facts.json', import.meta.url), 'utf8'));
const vn = facts.countries.Vietnam.holidays;
const i18n = JSON.parse(readFileSync(new URL('../../src/i18n/holidays.json', import.meta.url), 'utf8'));

test('no stored Vietnam holiday is called "29 Tết"', () => {
  assert.ok(vn.length > 0);
  for (const h of vn) {
    assert.notEqual(h.localName, '29 Tết', h.date);
    assert.notEqual(h.name, '29 of Lunar New Year', h.date);
  }
});

test('Tết 2027 is 4-10 February, with one eve, on the official dates', () => {
  const feb = vn.filter((h) => h.date >= '2027-02-04' && h.date <= '2027-02-10');
  assert.deepEqual(feb.map((h) => h.date), ['2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10']);
  assert.equal(feb.filter((h) => /Eve/.test(h.name)).length, 1, 'the extra day is not a second New Year\'s Eve');
  assert.equal(feb.find((h) => h.date === '2027-02-05').name, "Lunar New Year's Eve");
});

test('the renamed day has its translations, and none of them says "eve"', () => {
  const t = i18n['Vietnam|Lunar New Year Holiday'];
  assert.ok(t && t.ko && t.ja && t.es && t.zh);
  assert.ok(!/전야|大晦日|Víspera|除夕/.test(Object.values(t).join(' ')));
  assert.equal(i18n['Vietnam|29 of Lunar New Year'], undefined);
});

test('the export renames the package label at the source', () => {
  const py = readFileSync(new URL('./holidays-export.py', import.meta.url), 'utf8');
  assert.match(py, /\("VN", "29 Tết"\): \("Lunar New Year Holiday", "Nghỉ Tết Nguyên Đán"\)/);
  assert.match(py, /RELABEL\.get\(\(iso2, lo\)/);
});
