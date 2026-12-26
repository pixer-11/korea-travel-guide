import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanVenueName, latinTitleName, lostApostrophe, makeTitle } from './titles.mjs';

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

// 2026-12-26: 굽은 아포스트로피가 라틴 글자가 아니라고 지워져 "The Devil s Roast", "Saint Peter
// s Basilica" 같은 영어 제목 여덟이 라이브였다.
test('이름의 아포스트로피는 제목에 남는다, 어떤 모양으로 적혔든', () => {
  const at = { region: 'Rome', category: 'attraction' };
  assert.equal(makeTitle('Saint Peter\u2019s Basilica', at), "Saint Peter's Basilica: Rome Travel Guide");
  assert.equal(makeTitle('The Devil\u2019s Roast', { region: 'Glasgow', category: 'trendy' }), "The Devil's Roast: Glasgow Travel Guide");
  assert.equal(cleanVenueName('Galleria dell\u2019Accademia di Firenze'), "Galleria dell'Accademia di Firenze");
  assert.equal(cleanVenueName('Museu d\u2019Art Contemporani'), "Museu d'Art Contemporani");
  assert.equal(cleanVenueName('Hawai\u02bbi Museum'), "Hawai'i Museum");
  assert.equal(cleanVenueName('Trader Joe\u2032s'), "Trader Joe's");
  assert.equal(cleanVenueName('Cafe\u0301 Nova'), 'Caf\u00e9 Nova');
  // 반대 방향: 곧은 것은 그대로, 따옴표로 쓰인 것은 전처럼 빠진다
  assert.equal(cleanVenueName("Harry's Bar"), "Harry's Bar");
  assert.equal(cleanVenueName('\u2018Nova\u2019 Cafe'), 'Nova Cafe');
});

test('아포스트로피가 빠진 제목을 찾고, 멀쩡한 제목은 건드리지 않는다', () => {
  assert.equal(lostApostrophe('The Devil s Roast: Glasgow Travel Guide (4.3\u2605)', 'The Devil\u2019s Roast'), 'Devil s');
  assert.equal(lostApostrophe('Museu d Art Contemporani de Barcelona: Travel Guide', 'Museu d\u2019Art Contemporani de Barcelona'), 'd Art');
  assert.equal(lostApostrophe('Hai s Restaurant: Where to Eat in Ho Chi Minh City'), 'Hai s');
  for (const [t, n] of [["The Devil's Roast: Glasgow Travel Guide", 'The Devil\u2019s Roast'], ['Tokyo Tower: Travel Guide', 'Tokyo Tower'], ['Plan S Gallery: Seoul Travel Guide', 'Plan S Gallery'], ['Vitamin D Bar: Lima Travel Guide', 'Vitamin D Bar'], ["Tecate Pa'l Norte 2027: Dates, Tickets & Venue", 'OCESA'], ['St Peter and Paul: Vilnius Travel Guide', 'St. Peter\u2019s and Paul\u2019s']]) assert.equal(lostApostrophe(t, n), '', t);
});

// 2026-12-26: 러시아어 이름 「Музей "Ertis"」가 라틴 글자만 남아 «"Ertis": Pavlodar Travel Guide» 로 라이브였다.
test('통째로 따옴표에 든 이름은 따옴표를 벗고, 옆의 현지 낱말이 말한 종류를 영어로 되돌린다', () => {
  const at = { region: 'Pavlodar', category: 'attraction' };
  assert.equal(makeTitle('Музей "Ertis"', at), 'Ertis Museum: Pavlodar Travel Guide');
  assert.equal(cleanVenueName('Музей «Ertis»'), 'Ertis Museum');
  assert.equal(cleanVenueName('Мұражайы "Abai"'), 'Abai Museum');
  assert.equal(cleanVenueName('Кафе "Nomad"'), 'Nomad Cafe');
  assert.equal(cleanVenueName('Кафедральный собор "Voznesensky"'), 'Voznesensky Cathedral');
  assert.equal(cleanVenueName('"Trophy" Restaurant мейрамхана'), '"Trophy" Restaurant');
  // 이미 종류를 말하면 두 번 붙이지 않는다
  assert.equal(cleanVenueName('Музей "Ertis Museum"'), 'Ertis Museum');
  // 반대 방향: 이름 일부만 따옴표에 든 것, 따옴표가 없는 것은 그대로
  assert.equal(cleanVenueName('Cake "Bumer"'), 'Cake "Bumer"');
  assert.equal(cleanVenueName('Музей Ertis'), 'Ertis');
  assert.equal(cleanVenueName("Harry's Bar"), "Harry's Bar");
  assert.equal(cleanVenueName('"Nova"'), 'Nova');
});
