import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasForeignLetters, isProvisional, stripFeedMark, withProvisional } from './holiday-provisional.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const TABLE = read('./holidays.json');
const FACTS = read('../../data/country-facts.json');
const MARK = { ko: /잠정|예상/, ja: /暫定|予定/, zh: /暂定|预计|待定/, es: /estimad[oa]|provisional/ };

test('every unsettled holiday in the data says so in all four languages, once', () => {
  let seen = 0;
  for (const [country, v] of Object.entries(FACTS.countries ?? FACTS)) {
    for (const h of v.holidays ?? []) {
      if (!isProvisional(h.name)) continue;
      const row = TABLE[`${country}|${h.name}`] ?? TABLE[`${country}|${stripFeedMark(h.name)}`];
      if (!row) continue; // holidays.test.mjs reports a missing row
      seen++;
      for (const lang of Object.keys(MARK)) {
        const out = withProvisional(row[lang], h.name, lang);
        assert.equal(out.match(new RegExp(MARK[lang], 'g'))?.length, 1, `${country} ${h.name} ${lang}: ${out}`);
      }
    }
  }
  assert.ok(seen > 20, `only ${seen} unsettled rows seen — the check ran on nothing`);
});

test('a settled holiday gets no mark, and "observed" alone is not unsettled', () => {
  assert.equal(withProvisional('설날', 'Lunar New Year', 'ko'), '설날');
  assert.equal(withProvisional('성탄절', 'Christmas Day (observed)', 'ko'), '성탄절');
  assert.equal(isProvisional('Eid al-Adha (observed, estimated)'), true);
  assert.equal(isProvisional('Eid al-Fitr First Day (Tentative Date)'), true);
});

test('the English mark never stays on a local name', () => {
  assert.equal(stripFeedMark("Eid'l Fitr (estimated)"), "Eid'l Fitr");
  assert.equal(stripFeedMark('Id-ul-Zuha (Bakrid) (estimated)'), 'Id-ul-Zuha (Bakrid)');
  assert.equal(stripFeedMark('عيد الفطر (تقديري)'), 'عيد الفطر (تقديري)');
});

// The model left "predBt生誕祭" and "マレーシア independence" in seven Japanese rows,
// and nothing looked: the other test only compares a row with the English name.
test('no name carries letters of another language', () => {
  const bad = [];
  for (const [key, row] of Object.entries(TABLE)) for (const lang of ['ko', 'ja', 'zh', 'es'])
    if (hasForeignLetters(row[lang], lang)) bad.push(`${key}/${lang}: ${row[lang]}`);
  assert.deepEqual(bad, []);
});

test('the letter check passes real names and stops broken ones', () => {
  for (const [v, l] of [['ディワリ', 'ja'], ['宰牲节（暂定）', 'zh'], ['5·1절', 'ko'], ['Año Nuevo', 'es']]) assert.equal(hasForeignLetters(v, l), false, v);
  for (const [v, l] of [['predBt生誕祭', 'ja'], ['マレーシア independence', 'ja'], ['설날春', 'ko'], ['春节の日', 'zh']]) assert.equal(hasForeignLetters(v, l), true, v);
});
