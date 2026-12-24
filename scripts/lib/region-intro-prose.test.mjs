// The short texts of the city pages: what is repaired, what is refused, and the stores as they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plainEnglishAmounts, plainSpanishAmounts, fullWidthChinese, tidyIntro, introFaults, wrongParticle, LEFTOVER } from './region-intro-prose.mjs';

test('English: "~" becomes the way a person writes an estimate', () => {
  const same = [
    ['Plan on ~2-3 days to see it all.', 'Plan on two to three days to see it all.'],
    ['~2-3 days is enough.', 'Two to three days is enough.'],
    ['Allow ~1 day.', 'Allow one day.'],
    ['It takes roughly ~40 minutes.', 'It takes roughly 40 minutes.'],
    ['a ~40-60 minute ride', 'a 40–60 minute ride'],
    ['The airport is ~26 km away.', 'The airport is about 26 km away.'],
    ['The airport is a ~2 hour drive away.', 'The airport is a roughly 2 hour drive away.'],
    ['~15 to 25 nights', '15 to 25 nights'],
    ['one hop away (~a few minutes)', 'one hop away (a few minutes)'],
  ];
  for (const [a, b] of same) { assert.equal(plainEnglishAmounts(a), b); assert.equal(plainEnglishAmounts(b), b, 'a second run changes nothing'); }
  assert.equal(plainEnglishAmounts('Terminal 1-2 and gates 3 to 5'), 'Terminal 1-2 and gates 3 to 5');
});

test('Spanish: "~" becomes unos, unas or nothing', () => {
  assert.equal(plainSpanishAmounts('a ~40 minutos en tren'), 'a 40 minutos en tren');
  assert.equal(plainSpanishAmounts('El trayecto dura ~40 minutos.'), 'El trayecto dura unos 40 minutos.');
  assert.equal(plainSpanishAmounts('(~2 horas en coche)'), '(unas 2 horas en coche)');
  assert.equal(plainSpanishAmounts('entre ~1 y 2 horas'), 'entre 1 y 2 horas');
});

test('Chinese: the marks of the sentence are full-width, numbers and Latin names keep theirs', () => {
  assert.equal(fullWidthChinese('先到机场(AUH),再换乘地铁'), '先到机场（AUH），再换乘地铁');
  assert.equal(fullWidthChinese('被称为"韩国的那不勒斯"'), '被称为“韩国的那不勒斯”');
  assert.equal(fullWidthChinese('海拔2,109米，10:30开门'), '海拔2,109米，10:30开门');
  assert.equal(fullWidthChinese('位于 Rua do Cunha, Macau'), '位于 Rua do Cunha, Macau');
  const once = fullWidthChinese('从东京(池袋站)出发,约80分钟;周末要预订!');
  assert.equal(once, '从东京（池袋站）出发，约80分钟；周末要预订！');
  assert.equal(fullWidthChinese(once), once);
});

test('Korean: the particle fits the syllable before it', () => {
  for (const [s, w] of [['버스를 타고 캄포트으로 갑니다.', '캄포트으로'], ['캄포트은 작은 도시입니다.', '캄포트은'], ['터널으로 이어집니다.', '터널으로'], ['요소(물, 돌)을 설명합니다.', '요소을'], ['관문(Portas do Cerco)를 지납니다.', '관문를']]) {
    assert.equal(wrongParticle(s), w, s);
  }
  for (const s of ['공항으로 갑니다.', '서울로 갑니다.', '가을을 지나 마을을 걷습니다.', '잠시 들를 만합니다.', '사람들을 끌어모은 곳입니다.', '걷는 편이 나을 때가 있습니다.', '수은 빛 조각', '시은 씨', '더 나은 전망', '성당(본당)은 무료입니다.', '**오후 5시**로 나와 있습니다.']) {
    assert.equal(wrongParticle(s), null, s);
  }
});

test('faults: leftovers, self-talk, tone and dashes are named; ordinary sentences are not', () => {
  const bad = [
    ['ko', '약 3시간 30분이 걸립니다.\n\nGETTING_PLACEHOLDER', /leftover/],
    ['en', 'This hub covers two days.', /talks about itself/],
    ['en', 'Most guides cover the castle first.', /talks about itself/],
    ['zh', '本指南涵盖约2天的行程。', /talks about itself/],
    ['zh', '本站内容涵盖一日游。', /talks about itself/],
    ['es', 'Esta guía cubre dos días.', /talks about itself/],
    ['ko', '이 가이드는 하루 일정을 다룹니다.', /talks about itself/],
    ['ko', '이틀이면 충분하다.', /plain style/],
    ['ja', '2日あれば十分だ。', /plain style/],
    ['en', 'Plan on ~2 days.', /"~"/],
    ['zh', '先到机场,再换乘', /half-width/],
    ['en', 'A small town — and a pretty one.', /long dash/],
  ];
  for (const [l, s, why] of bad) assert.match(introFaults(s, l).join('; '), why, s);
  const good = [
    ['en', 'Book guided tours of the citadel ahead. Its guides speak four languages.'.replace('Its guides', 'The staff')],
    ['zh', '抵达熊本站后，步行约10分钟。从泗水古本站出发。'],
    ['ja', '熊本駅から歩いて10分ほどです。'],
    ['ko', '현지 가이드와 함께 걷는 투어가 있습니다.'],
    ['es', 'El centro histórico se recorre en un día.'],
  ];
  for (const [l, s] of good) assert.deepEqual(introFaults(s, l), [], s);
  assert.doesNotMatch('JR EAST, KTX, UNESCO, TCDD', LEFTOVER);
});

test('one range mark per language', () => {
  assert.equal(tidyIntro('マドリード~アンダイエ間は2 ~ 3時間、4～5日。', 'ja'), 'マドリード〜アンダイエ間は2〜3時間、4〜5日。');
  assert.equal(tidyIntro('车程约1~1.5小时。', 'zh'), '车程约1～1.5小时。');
  assert.equal(tidyIntro('약 2.5~3시간이 걸립니다.', 'ko'), '약 2.5~3시간이 걸립니다.');
});

test('tidyIntro is finished after one run', () => {
  for (const [l, s] of [['en', 'Plan on ~2-3 days — more in summer.'], ['es', 'Está a ~2 horas.'], ['zh', '机场(MFM),约15分钟'], ['ja', '2~3日ほどです。']]) {
    const once = tidyIntro(s, l);
    assert.equal(tidyIntro(once, l), once);
  }
});

// ── the stores themselves, whichever script or hand writes them next ──
const SRC = new URL('../../src/i18n/', import.meta.url);
const read = (f, base = SRC) => JSON.parse(readFileSync(new URL(f, base), 'utf8'));
function check(rows) {
  const hits = [];
  for (const [id, lang, text] of rows) {
    if (typeof text !== 'string') continue;
    for (const why of introFaults(text, lang)) hits.push(`${id} ${lang}: ${why}`);
    if (tidyIntro(text, lang) !== text) hits.push(`${id} ${lang}: not tidied`);
  }
  assert.deepEqual(hits.slice(0, 10), [], `${hits.length} field(s) to repair; tidyIntro() in scripts/lib/region-intro-prose.mjs does the mechanical ones`);
}

test('regions.json: every city intro reads as one voice', () => {
  const rows = [];
  for (const [city, v] of Object.entries(read('regions.json'))) for (const [l, f] of Object.entries(v)) for (const [k, t] of Object.entries(f ?? {})) rows.push([`${city}.${k}`, l, t]);
  assert.ok(rows.length > 10_000, `only ${rows.length} fields read`);
  check(rows);
});

test('esim-i18n.json and country-blurbs.json: the same', () => {
  const rows = [];
  for (const [slug, v] of Object.entries(read('esim-i18n.json'))) for (const l of ['ko', 'ja', 'es', 'zh']) for (const [k, t] of [['intro', v[l]?.intro], ['coverage', v[l]?.coverage], ...(v[l]?.tips ?? []).map((x, i) => [`tips.${i}`, x])]) rows.push([`${slug}.${k}`, l, t]);
  for (const [slug, v] of Object.entries(read('country-blurbs.json'))) for (const l of ['ko', 'ja', 'es', 'zh']) rows.push([slug, l, v[l]]);
  assert.ok(rows.length > 800, `only ${rows.length} fields read`);
  check(rows);
});
