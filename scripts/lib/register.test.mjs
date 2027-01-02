// The register rule: what counts as the plain style, and that no translator goes without the rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { REGISTER, registerRule, rudeSentences, plainSentences, plainShare, wrongRegister } from './register.mjs';

test('Korean: plain endings are found, polite ones and nouns pass', () => {
  for (const s of ['라이프치히 중앙역까지 약 15분이 걸린다.', '걷기 좋은 도시다', '이틀이면 충분하다. ', '성벽이 남아 있었다!', '"가 볼 만하다."']) {
    assert.equal(rudeSentences(s, 'ko').length, 1, s);
  }
  for (const s of ['약 15분이 걸립니다.', '표를 미리 사세요.', '이틀이면 될까요?', '버스를 타십시오.', '공항에서 가까운 바다', '여행지는 캐나다.', '해변과 시장(걸어서 갈 수 있다)이 가깝습니다.', '성과 구시가지']) {
    assert.deepEqual(rudeSentences(s, 'ko'), [], s);
  }
});

test('Korean: a paragraph that switches halfway is caught once per plain sentence', () => {
  assert.equal(rudeSentences('이틀이면 충분합니다. 하지만 섬까지 간다면 하루가 더 필요하다. 배는 자주 다닙니다.', 'ko').length, 1);
});

test('Japanese: dictionary, past, adjective and である endings are found', () => {
  for (const s of ['中央駅まで約15分だ。', '港町である。', '電車で30分かかる。', '街並みが美しい。', '城壁が残っていた。', '空港はない。', '3日あれば十分だろう。']) {
    assert.equal(rudeSentences(s, 'ja').length, 1, s);
  }
  for (const s of ['約15分です。', '電車で30分かかります。', '事前に予約してください。', '3日あれば十分でしょう。', '心のこもったもてなし。', '砂丘と白い断崖', '空港から直通。', '「歩いて回れる」と評判です。']) {
    assert.deepEqual(rudeSentences(s, 'ja'), [], s);
  }
});

test('other languages are never judged', () => {
  assert.deepEqual(rudeSentences('Two days is enough.', 'en'), []);
  assert.deepEqual(rudeSentences('两天就够了。', 'zh'), []);
  assert.deepEqual(plainShare('Bastan dos días.', 'es'), { plain: 0, total: 0, share: 0 });
});

test('a whole guide is refused for its tone, a stray label or quotation is not', () => {
  const polite = '이틀이면 충분합니다.\n\n';
  assert.match(wrongRegister('이틀이면 충분하다. 성벽을 따라 걷는다. 시장은 아침에 연다.', 'ko'), /plain style in 3 of 3/);
  assert.equal(wrongRegister(`${polite.repeat(40)}성벽을 따라 걷는다. 시장은 아침에 연다. 배가 뜬다.`, 'ko'), null);
  assert.equal(wrongRegister(`## 어디서 먹을까\n\n- **국수**: 진하다\n\n${polite}`, 'ko'), null);
});

test('only the language asked for is ever in the prompt line', () => {
  assert.match(registerRule('Korean'), /^Register: .*합니다체/);
  assert.doesNotMatch(registerRule('Spanish'), /[가-힣぀-ヿ一-鿿]/);
  assert.equal(registerRule('Thai'), 'Register: natural written Thai');
  assert.deepEqual(Object.keys(REGISTER), ['Korean', 'Japanese', 'Simplified Chinese', 'Spanish']);
});

// The rule sat in translate-posts.mjs alone, and seven translators guessed (2026-12-25).
test('every script that asks for a translation carries the register rule', () => {
  const dir = new URL('../', import.meta.url);
  const without = [];
  // These two translate names (holidays, halls), never a sentence.
  const names = new Set(['translate-holidays.mjs', 'translate-venue-names.mjs']);
  let seen = 0;
  for (const f of readdirSync(dir)) {
    if (!/^(?:translate-|gen-region-intros).*\.mjs$/.test(f) || f.endsWith('.test.mjs') || names.has(f)) continue;
    const src = readFileSync(new URL(f, dir), 'utf8');
    if (!/messages\.create|runBatch\(/.test(src)) continue;
    seen++;
    if (!/from '\.\/lib\/register\.mjs'/.test(src) && !/^Register: /m.test(src)) without.push(f);
  }
  assert.ok(seen >= 8, `only ${seen} translators found`);
  assert.deepEqual(without, []);
});

test('the plain sentences themselves can be named, from prose and from bullets', () => {
  const md = '## 가는 법\n\n역에서 15분이 걸린다. 표는 현장에서 삽니다.\n\n- **입구**: 강 쪽에 있다.\n- 지하철 2호선';
  assert.deepEqual(plainSentences(md, 'ko'), ['역에서 15분이 걸린다.', '입구: 강 쪽에 있다.']);
  assert.deepEqual(plainSentences('Two days is enough.', 'es'), []);
});

// The sister translators have refused the plain style since 12-25; the one that writes the
// guides only asked for the polite one. One Japanese guide was born in である on 12-30.
test('the guide translator looks at the tone too, and names the sentences when it asks again', () => {
  const src = readFileSync(new URL('../translate-posts.mjs', import.meta.url), 'utf8');
  // The body alone as well: polite FAQ answers thin out a plain body to under a tenth.
  assert.match(src, /const tone = msg\.patched \? null : wrongRegister\(out\.body, langCode\) \?\? wrongRegister\(spoken, langCode\)/);
  assert.match(src, /if \(!data\.toneFeedback && attempt < 3\)/);
  assert.match(src, /toneFeedback: plainSentences\(spoken, langCode\)\.slice\(0, 4\)/);
  assert.match(src, /\$\{data\.toneFeedback\?\.length \?/, 'the retry names the sentences');
});
