import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { isWrongEve, solarEve, solarEveFields } from './new-years-eve.mjs';

const root = (p) => new URL(`../../${p}`, import.meta.url);
const EN = "New Year's Eve in Seoul: the Bosingak bell is rung at midnight on December 31.";

test('31 December is not the last night of the lunar year', () => {
  for (const [lang, before, after] of [
    ['zh', '每年除夕午夜，普信阁都会敲钟。', '每年跨年夜午夜，普信阁都会敲钟。'],
    ['zh', '除夕夜普信阁有什么活动？', '跨年夜普信阁有什么活动？'],
    ['zh', '除夕之夜，维港两岸挤满了人。', '跨年夜，维港两岸挤满了人。'],
    ['zh', '除夕之际，地铁延长运营。', '跨年夜之际，地铁延长运营。'],
    ['zh', '除夕之所以拥挤，是因为有烟花。', '跨年夜之所以拥挤，是因为有烟花。'],
    ['zh', '详情见 https://example.org/。除夕夜地铁延长运营。', '详情见 https://example.org/。跨年夜地铁延长运营。'],
    ['ko', '섣달그믐에는 바로 근처에서 종을 칩니다.', '12월 31일에는 바로 근처에서 종을 칩니다.'],
    ['ko', '섣달 그믐날 밤에는 지하철이 늦게까지 다닙니다.', '12월 31일 밤에는 지하철이 늦게까지 다닙니다.'],
    ['ko', '마지막 날은 12월 31일 섣달그믐입니다.', '마지막 날은 12월 31일입니다.'],
    ['ko', '마지막 날인 12월 31일은 섣달그믐 자정까지 이어집니다.', '마지막 날인 12월 31일은 한 해의 마지막 날 자정까지 이어집니다.'],
    ['ko', '일정은 섣달그믐인 2026년 12월 31일 목요일입니다. 섣달그믐으로 갈수록 붐빕니다.', '일정은 한 해의 마지막 날인 2026년 12월 31일 목요일입니다. 12월 31일로 갈수록 붐빕니다.'],
    ['ko', '마지막 날은 12월 31일 섣달그믐으로 정했습니다.', '마지막 날은 12월 31일로 정했습니다.'],
    ['ko', '12월31일 섣달그믐 밤에 종을 칩니다.', '12월31일 밤에 종을 칩니다.'],
    ['ko', '12월31일은 섣달그믐 자정까지 엽니다.', '12월31일은 한 해의 마지막 날 자정까지 엽니다.'],
    // where a link goes stays as it is
    ['ko', '[섣달그믐 안내](https://example.com/섣달그믐)를 보세요.', '[12월 31일 안내](https://example.com/섣달그믐)를 보세요.'],
    ['zh', '[除夕](/zh/除夕/)活动，见 https://example.com/除夕 页面', '[跨年夜](/zh/除夕/)活动，见 https://example.com/除夕 页面'],
    ['zh', '[除夕](/zh/除夕/ "除夕活动")当晚见', '[跨年夜](/zh/除夕/ "除夕活动")当晚见'],
    // one sentence means the 31st, the other says it means the lunar one
    ['ko', '섣달그믐에는 종을 칩니다. 설날 전날인 섣달그믐에는 쉽니다.', '12월 31일에는 종을 칩니다. 설날 전날인 섣달그믐에는 쉽니다.'],
    ['zh', '除夕敲钟。农历除夕休息。', '跨年夜敲钟。农历除夕休息。'],
    ['ko', '## 섣달그믐 밤\n\n첫날은 섣달그믐입니다.\n끝.', '## 12월 31일 밤\n\n첫날은 12월 31일입니다.\n끝.'],
  ]) {
    assert.equal(isWrongEve(before, lang, EN), true, before);
    assert.equal(solarEve(before, lang, EN), after);
    assert.equal(solarEve(after, lang, EN), after, 'once is enough');
    assert.equal(isWrongEve(after, lang, EN), false, 'and nothing is left to report');
  }
});

test('the lunar eve keeps its name, and so do the languages whose word means the 31st', () => {
  for (const english of ['The Lunar New Year fair closes after midnight.', 'Chinese New Year in Kuala Lumpur', 'Tết in Saigon', 'The Year of the Goat begins on February 6.', 'Closed on Seollal.', 'The eve of the new lunar year', 'Closed on the eve of Seol-lal.', "New Year's Eve of the lunisolar calendar", 'By the luni-solar calendar', "Korean New Year's Eve in February", 'CNY Eve in Chinatown']) {
    assert.equal(solarEve('除夕夜', 'zh', english), '除夕夜', english);
    assert.equal(solarEve('섣달그믐 밤', 'ko', english), '섣달그믐 밤', english);
  }
  // the translation itself says which one it means
  for (const [lang, text] of [['ko', '설날 전날인 섣달그믐에는 문을 닫습니다.'], ['ko', '음력 섣달그믐'], ['zh', '农历除夕，商店提早关门。'], ['zh', '春节前的除夕夜'], ['zh', '農曆除夕']]) {
    assert.equal(solarEve(text, lang, EN), text);
    assert.equal(isWrongEve(text, lang, EN), false);
  }
  // a link in the sentence does not hide what it says, and two words are not one
  for (const [lang, text] of [['ko', '[설날](/holidays/) 전날인 섣달그믐에는 쉽니다.'], ['zh', '[春节期间](/holidays/)的除夕夜，地铁提前收车。'], ['zh', '用偏光镜可以消除夕阳在水面上的反光。'], ['zh', '去除夕照'], ['zh', '除夕陽外']]) assert.equal(solarEve(text, lang, EN), text);
  assert.equal(solarEve('除夕照常营业。', 'zh', EN), '跨年夜照常营业。');
  assert.equal(solarEve('大晦日の夜', 'ja', EN), '大晦日の夜');
  assert.equal(solarEve('Nochevieja', 'es', EN), 'Nochevieja');
  assert.equal(solarEve(undefined, 'zh', EN), undefined);
  // a dog show is not the Year of the Dog
  assert.equal(isWrongEve('除夕', 'zh', 'It was the year of the comeback.'), true);
});

test('only the fields that change come back', () => {
  const d = { title: '首尔跨年', description: '除夕敲钟', quickAnswer: '12月31日', body: '正文', faq: [{ q: '除夕几点？', a: '午夜' }, { q: '在哪？', a: '普信阁' }] };
  assert.deepEqual(solarEveFields(d, 'zh', EN), { description: '跨年夜敲钟', faq: [{ q: '跨年夜几点？', a: '午夜' }, { q: '在哪？', a: '普信阁' }] });
  assert.deepEqual(solarEveFields({ title: 'x' }, 'zh', EN), {});
});

test('the translator applies it to what it writes, and the publish check looks for it', () => {
  const src = readFileSync(root('scripts/translate-posts.mjs'), 'utf8');
  assert.match(src, /Object\.assign\(out, solarEveFields\(out, langCode, \[data\.title, data\.description, data\.quickAnswer, JSON\.stringify\(data\.faq \?\? \[\]\), data\.body\]\.join\('\\n'\)\)\);/);
  assert.match(readFileSync(root('scripts/validate-content.mjs'), 'utf8'), /issues\.push\(\.\.\.translationEveProblems\(files, /);
});

test('no essentials page, itinerary, static page or holiday name calls 31 December the lunar eve', () => {
  const wrong = [];
  for (const [there, here] of [['essentials-i18n', 'essentials'], ['essentials-topics-i18n', 'essentials-topics'], ['itineraries-i18n', 'itineraries'], ['static-pages-i18n', 'static-pages']]) {
    for (const lang of ['ko', 'zh']) {
      const dir = root(`src/content/${there}/${lang}/`);
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir)) {
        const text = readFileSync(new URL(f, dir), 'utf8'), en = root(`src/content/${here}/${f}`);
        if (isWrongEve(text, lang, existsSync(en) ? readFileSync(en, 'utf8') : '')) wrong.push(`${there}/${lang}/${f}`);
      }
    }
  }
  const holidays = JSON.parse(readFileSync(root('src/i18n/holidays.json'), 'utf8'));
  assert.ok(Object.keys(holidays).length > 100);
  for (const [name, by] of Object.entries(holidays)) for (const lang of ['ko', 'zh']) if (isWrongEve(by[lang], lang, name)) wrong.push(name);
  assert.deepEqual(wrong, []);
});
