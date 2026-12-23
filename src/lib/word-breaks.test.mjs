import test from 'node:test';
import assert from 'node:assert/strict';
import { headlineWords, dotPieces } from './word-breaks.mjs';

test('Chinese headlines break between words and keep their marks', () => {
  const t = 'WTT冠军赛上海站：日程、门票与场馆（上海）';
  const w = headlineWords(t, 'zh');
  assert.equal(w.join(''), t);
  assert.ok(w.includes('日程、'), w.join('|'));
  assert.ok(!w.some((x) => /门$|^票|场$|^馆/.test(x)), w.join('|')); // Codex, 12-22
  assert.ok(!w.some((x) => /^[：、）]/.test(x)), w.join('|'));
  assert.equal(headlineWords('豫园:上海旅行指南(4.5★)', 'zh').join(''), '豫园:上海旅行指南(4.5★)');
});

test('Japanese headlines break between words too', () => {
  const cases = {
    'メルボルン博物館 旅行ガイド（4.6★）': ['旅行ガイド'],
    'BWFワールドツアーファイナルズ：日程・チケット・会場（杭州）': ['ワールドツアーファイナルズ：', '日程・', 'チケット・'],
    'ケルティック・コネクションズ（グラスゴー）の日程・チケット・会場ガイド': ['ケルティック・', '（グラスゴー）の', '会場ガイド'],
    'パレ・ブロンニャール200周年：会期・チケット・会場（パリ）': ['200周年：'],
  };
  for (const [t, words] of Object.entries(cases)) {
    const w = headlineWords(t, 'ja');
    assert.equal(w.join(''), t);
    for (const x of words) assert.ok(w.includes(x), `${x} ← ${w.join('|')}`);
    assert.ok(!w.some((x) => /^[・：、。）」ー]/.test(x) || /[（「]$/.test(x)), w.join('|'));
  }
});

test('the other languages are left alone, and a Korean dot stays with its word', () => {
  assert.equal(headlineWords('일정', 'ko'), null);
  assert.equal(headlineWords('Dates', 'en'), null);
  assert.deepEqual(dotPieces('눈축제 일정·입장권·장소'), ['눈축제 일', '정·', '입장', '권·', '장소']);
  assert.deepEqual(dotPieces('경복궁'), ['경복궁']);
  assert.deepEqual(dotPieces('방콕 · 6편'), ['방', '콕 ·', ' 6편'], '줄이 " · "으로 시작하지 않는다');
  for (const l of ['zh', 'ja']) assert.ok(!headlineWords('席琳·迪翁巴黎驻演', l).some((x) => x.startsWith('·')), l);
});
