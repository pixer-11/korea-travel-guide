// The two scripts that look alike to a reader of neither: a Japanese or Traditional letter
// in a Simplified guide, a Simplified one in a Japanese guide, and the letter that is almost
// the right one. Found in about 70 guides on 2026-12-25 (筑地 written 築地, 槟榔屿 with a
// broken letter, 雰囲気 with the wrong first one).
import test from 'node:test';
import assert from 'node:assert/strict';
import { oddLetters, strangeLetters } from './odd-letters.mjs';

const letters = (list) => list.map((o) => o.letter).join('');

test('a letter from the other script is named', () => {
  assert.equal(letters(strangeLetters('築地场外市场从早上开始热闹', 'zh')), '築');
  assert.equal(letters(strangeLetters('夜市里的炭火烤肉和場内的小吃', 'zh')), '場');
  assert.equal(letters(strangeLetters('市场内の通りを歩きます', 'ja')), '场');
  assert.equal(letters(strangeLetters('海滨の遊歩道', 'ja')), '滨');
});

test('ordinary prose in either language is left alone', () => {
  assert.deepEqual(oddLetters('槟榔屿的老街上有许多咖啡馆，傍晚的氛围最好。', 'zh'), []);
  assert.deepEqual(oddLetters('夕方の雰囲気がよく、観光客も地元の人も集まります。人々は〆の一杯へ。', 'ja'), []);
});

test('names that are written with a rare letter are known', () => {
  assert.deepEqual(strangeLetters('登上瞭望塔，可以看到潟湖和村里供奉的神祇。', 'zh'), []);
  assert.deepEqual(strangeLetters('荃湾線で九份行きのバスに乗り換えます。', 'ja'), []);
  assert.equal(letters(oddLetters('登上瞭望塔', 'zh')), '瞭');
});

test('a name the English guide quotes in its own writing is kept', () => {
  const en = 'Follow the signs for 老地方看飛機觀景台.';
  assert.deepEqual(oddLetters('跟着“老地方看飛機觀景台”的路牌走。', 'zh', en), []);
  assert.equal(letters(oddLetters('跟着“老地方看飛機觀景台”的路牌走。', 'zh')), '飛機觀');
});

test('each letter is reported once, with the words around it', () => {
  const [one, ...rest] = oddLetters('築地。再去築地。', 'zh');
  assert.equal(rest.length, 0);
  assert.equal(one.letter, '築');
  assert.match(one.around, /築地/);
});

test('Korean and Spanish are not judged', () => {
  assert.deepEqual(oddLetters('築地 시장(築地場外市場)', 'ko'), []);
  assert.deepEqual(oddLetters('el mercado de 築地', 'es'), []);
});
