import test from 'node:test';
import assert from 'node:assert/strict';
import { firstSentences } from './first-sentences.mjs';

test('a decimal point does not end a sentence or lose the number', () => {
  assert.equal(firstSentences('장소는 마에바시입니다. 총 100.0km의 도로를 달립니다. 끝입니다.', 38), '장소는 마에바시입니다. 총 100.0km의 도로를 달립니다.');
  assert.equal(firstSentences('Tickets at chinaopen.com open in May. Go early.', 40), 'Tickets at chinaopen.com open in May.');
});
test('"vs." is not the end of a sentence', () => {
  assert.equal(firstSentences('Davis Cup: Argentina vs. Korea is in Neuquén. Go.', 48), 'Davis Cup: Argentina vs. Korea is in Neuquén.');
});
test('CJK stops need no space, and nothing is dropped', () => {
  assert.equal(firstSentences('日程は1月です。会場は東京です。', 9), '日程は1月です。');
  const t = 'He said "go now." Then he left! Why? No stop at the end';
  assert.equal(firstSentences(t, 999), t);
  assert.equal(firstSentences('', 9), '');
});
