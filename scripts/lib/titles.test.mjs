import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanVenueName, latinTitleName } from './titles.mjs';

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
