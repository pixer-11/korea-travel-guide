import test from 'node:test';
import assert from 'node:assert/strict';
import { headlineWords } from './word-breaks.mjs';

test('Chinese headlines break between words and keep their marks', () => {
  const t = 'WTT冠军赛上海站：日程、门票与场馆（上海）';
  const w = headlineWords(t, 'zh');
  assert.equal(w.join(''), t);
  assert.ok(w.includes('日程、'), w.join('|'));
  assert.ok(!w.some((x) => /门$|^票|场$|^馆/.test(x)), w.join('|')); // Codex, 12-22
  assert.ok(!w.some((x) => /^[：、）]/.test(x)), w.join('|'));
  assert.equal(headlineWords('豫园:上海旅行指南(4.5★)', 'zh').join(''), '豫园:上海旅行指南(4.5★)');
});
test('other languages are left alone', () => { assert.equal(headlineWords('日程', 'ja'), null); });
