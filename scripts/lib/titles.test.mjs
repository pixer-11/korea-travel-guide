import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanVenueName, latinTitleName, makeTitle } from './titles.mjs';

test('latinTitleName drops only a bracket holding non-Latin letters', () => {
  assert.equal(latinTitleName('MandoWave Festival (曼波祭)'), 'MandoWave Festival');
  assert.equal(latinTitleName('Busan Festival（부산축제）2026'), 'Busan Festival 2026');
  assert.equal(latinTitleName('Fête de la Musique (Lyon)'), 'Fête de la Musique (Lyon)');
  assert.equal(latinTitleName('World Cup (Group A)'), 'World Cup (Group A)');
  assert.equal(latinTitleName('Merrie Monarch Festival (Hawaiʻi)'), 'Merrie Monarch Festival (Hawaiʻi)');
});

test('latinTitleName never empties a name written wholly in another script', () => {
  assert.equal(latinTitleName('(曼波祭)'), '(曼波祭)');
  assert.equal(latinTitleName('曼波祭'), '曼波祭');
});

// 2026-12-10: "SCPC Chilly Chase 5K/10K/Half Marathon: Dates, Tickets & Venue"
// was born failing QUERY-LIKE (two or more "/"). Both directions.
test('a slash list of three or more parts becomes words; one slash stays', async () => {
  const { slashListToWords } = await import('./titles.mjs');
  assert.equal(latinTitleName('SCPC Chilly Chase 5K/10K/Half Marathon'), 'SCPC Chilly Chase 5K, 10K & Half Marathon');
  assert.equal(slashListToWords('K-Pop/J-Pop/C-Pop Night'), 'K-Pop, J-Pop & C-Pop Night');
  for (const s of ['AC/DC Power Up Tour', 'Open 24/7 Night Market', 'Run 3K/5K', 'Seoul Marathon']) assert.equal(slashListToWords(s), s);
  // what the gate counts: no title built from such a name keeps two slashes
  assert.ok((latinTitleName('Fun Run 1K/3K/5K/10K').match(/\//g) || []).length < 2);
});

test('현지 글자를 뺀 자리에 빈 괄호를 남기지 않는다', () => {
  assert.equal(cleanVenueName('Jumunjin Lighthouse (주문진등대)'), 'Jumunjin Lighthouse');
  assert.equal(cleanVenueName('Bar Mood Taipei (吧沐)'), 'Bar Mood Taipei');
  assert.equal(cleanVenueName('Museum of Art (MoA)'), 'Museum of Art (MoA)');
});

// 2026-12-26: 라이브 영어 제목 셋이 찌꺼기를 달고 있었다 — "Kok-Saray ( - )",
// "Shri Nageshi Temple,: Goa …", "… San Francisco |: Lima …".
test('현지 글자를 뺀 자리에 구두점만 든 괄호도 남기지 않는다', () => {
  assert.equal(cleanVenueName('Kok-Saray (Кок-Сарай) Плов и Шашлык в Шымкенте'), 'Kok-Saray');
  assert.equal(cleanVenueName('Cafe Nova [노바, 카페]'), 'Cafe Nova');
  assert.equal(cleanVenueName('Altyn (Алтын-Shashlik)'), 'Altyn (Shashlik)');
  assert.equal(cleanVenueName('Cafe 카페, Annex'), 'Cafe, Annex');
  assert.equal(cleanVenueName('Al Khayma | مطعم | Heritage House'), 'Al Khayma | Heritage House');
  // 원래 라틴 글자뿐인 이름의 괄호는 건드리지 않는다
  for (const s of ['Museum of Art (MoA)', 'Bar (-1)', 'Studio (A/B)', '&Team House', 'Wat Pho (Temple of the Reclining Buddha)']) assert.equal(cleanVenueName(s), s);
});

test('이름 끝의 쉼표와 도시를 뺀 자리의 세로줄이 콜론 앞에 남지 않는다', () => {
  assert.equal(makeTitle('Shri Nageshi Temple,', { region: 'Goa', category: 'attraction' }), 'Shri Nageshi Temple: Goa Travel Guide');
  assert.equal(makeTitle('Basílica and Convent of San Francisco | Lima', { region: 'Lima', category: 'attraction' }), 'Basílica and Convent of San Francisco: Lima Travel Guide');
  assert.equal(makeTitle('Kok-Saray (Кок-Сарай) Плов', { region: 'Shymkent', category: 'restaurant' }), 'Kok-Saray: Where to Eat in Shymkent');
  // 반대 방향: 도시 없이는 말이 안 되는 이름은 그대로 두고, 마침표·느낌표로 끝나는 이름도 그대로
  assert.equal(makeTitle('Classical Gardens of Suzhou', { region: 'Suzhou', category: 'attraction' }), 'Classical Gardens of Suzhou: Travel Guide');
  assert.equal(makeTitle('Eat Me!', { region: 'Bangkok', category: 'restaurant' }), 'Eat Me!: Where to Eat in Bangkok');
  assert.equal(makeTitle('Smith & Co.', { region: 'London', category: 'attraction' }), 'Smith & Co.: London Travel Guide');
});
