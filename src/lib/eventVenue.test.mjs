import test from 'node:test';
import assert from 'node:assert/strict';
import { venueLine } from './eventVenue.mjs';

test('one place, in one line', () => {
  assert.equal(venueLine('Suntec Singapore Convention and Exhibition Centre'), 'Suntec Singapore Convention and Exhibition Centre');
  assert.equal(venueLine('Basketball Development Center (Turkcell Basketbol Gelişim Merkezi)'), 'Basketball Development Center');
  assert.equal(venueLine(undefined), '');
});

test('a list of places, a course or a whole city is left to the article', () => {
  for (const v of ['Multiple venues across Perth (including The Pleasure Garden and Subiaco Arts Centre)', 'Citywide (Civic District, Bras Basah)', 'Victoria Harbour and citywide',
    'Presidential Office Square (start) / Dajia Riverside Park (finish)', 'Start: Moena, Finish: Cavalese', 'Greenwich/Blackheath (start); The Mall / Green Park (finish)',
    'Linkou Arena – Multipurpose Gymnasium, National Taiwan Sport University (NTSU Arena)']) assert.equal(venueLine(v), '', v);
  // …while a slash inside one name is one place.
  assert.equal(venueLine('Avenida/Calle Fernando Pérez Ojeda'), 'Avenida/Calle Fernando Pérez Ojeda');
});

test("in the reader's own script when the field or our guides have it", () => {
  assert.equal(venueLine('Pacific Construction Second Parking Lot, Wanli District (太平洋建設第二停車場)', 'zh', 'Taiwan'), '太平洋建設第二停車場');
  assert.equal(venueLine('白川村荻町地区 (Ogimachi district, Shirakawa village)', 'ja', 'Japan'), '白川村荻町地区');
  assert.equal(venueLine('Oriental Sports Center', 'zh', 'China'), '东方体育中心');
  assert.equal(venueLine('Hong Kong Coliseum', 'zh', 'Hong Kong'), '红磡香港体育馆');
  assert.equal(venueLine('Tokyo Dome', 'ja', 'Japan'), '東京ドーム');
  assert.equal(venueLine('KSPO DOME', 'ko', 'South Korea'), 'KSPO 돔');
});

test('the hall stays with the name: two shows a night apart, ten minutes of walking', () => {
  assert.equal(venueLine('AsiaWorld-Expo, Hall 3', 'zh', 'Hong Kong'), '亚洲国际博览馆 3号馆');
  assert.equal(venueLine('AsiaWorld-Expo Hall 10', 'zh', 'Hong Kong'), '亚洲国际博览馆 10号馆');
  assert.equal(venueLine('Kintex 2 Exhibition Hall 10', 'ko', 'South Korea'), '킨텍스 10홀');
  assert.equal(venueLine('Guangzhou Gymnasium Hall 1', 'zh', 'China').endsWith('1号馆'), true);
  assert.equal(venueLine('AsiaWorld-Expo, Hall 3', 'en', 'Hong Kong'), 'AsiaWorld-Expo, Hall 3');
});

test('never in a script the reader may not read', () => {
  const v = '华熙生物·润百颜ECM中心 (Bloomage Biotech BIOHYALUX ECM Center)';
  for (const lang of ['en', 'es', 'ko', 'ja']) assert.equal(venueLine(v, lang, 'China'), 'Bloomage Biotech BIOHYALUX ECM Center', lang);
  assert.equal(venueLine('成都东安湖体育公园', 'en', 'China'), '');
  // "National Stadium" is a different building in every country.
  assert.equal(venueLine('National Stadium', 'zh', 'Singapore'), '新加坡国家体育场');
  assert.equal(venueLine('National Stadium', 'zh', 'Thailand'), 'National Stadium');
});
