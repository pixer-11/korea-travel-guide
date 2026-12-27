import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shownEscape, strayAsterisks, unstar, unstarFields } from './stray-asterisks.mjs';

test('화면에 그대로 보이는 강조 표시를 잡는다', () => {
  assert.equal(strayAsterisks('<p>카탈루냐어로 *보나 닛(bona nit)*이나 인사합니다</p>').length, 1);
  assert.equal(strayAsterisks('<li>**埃尔·格列柯的<em>《受胎告知**》</em>，常被</li>').length, 2);
  assert.equal(strayAsterisks('<p>「**ハロウィーン（10月31日）**」</p>').length, 1);
  assert.equal(strayAsterisks('<p>축제는 *2026*년에도 열립니다</p>').length, 1);
  assert.equal(strayAsterisks('<p>**2026**</p><p>*2026*</p>').length, 2);
  assert.equal(strayAsterisks('<p>「**10月31日**」</p>').length, 1);
});

test('검열된 노래 제목, 별점, 각주 표시, 코드는 그냥 둔다', () => {
  for (const ok of [
    "<p>every word of &quot;F**kin' Problems&quot;</p>",
    '<p>5* hotel, prices from *</p>',
    '<span>Required *</span><span>Optional *</span>',
    '<code>SELECT * FROM a WHERE b LIKE *x*</code>',
    '<script>const a = "**bold**";</script>',
    '<p>2 * 3 * 4</p>',
    '<p>5*-rated and 4*-rated hotels</p>',
    '<a title="*x*">plain</a>',
    '<p>Dial *123# or *456# to check your balance.</p>',
    '<figcaption>Photo: *angys* / Wikimedia Commons (CC BY-SA 4.0)</figcaption>', // that is their name
    '<p>잔액은 *101#, 데이터는 *100*4#을 누르세요. 음성 사서함은 *86 또는 *611입니다.</p>',
  ]) assert.deepEqual(strayAsterisks(ok), [], ok);
});

test('평문 칸: 작품 이름은 그 언어의 따옴표로, 외국어 낱말은 맨글자로', () => {
  assert.equal(unstar('Entre sus obras figura *El caminante sobre el mar de nubes*, de Friedrich.', 'es'), 'Entre sus obras figura «El caminante sobre el mar de nubes», de Friedrich.');
  assert.equal(unstar('la víspera (*yoimiya*), en un *diner*', 'es'), 'la víspera (yoimiya), en un diner');
  assert.equal(unstar("*체인소 맨* 오프닝 주제가, *강*을", 'ko'), "'체인소 맨' 오프닝 주제가, '강'을");
  assert.equal(unstar('鸡排（*dak-galbi*）、烤到*a punto*（五分熟）', 'zh'), '鸡排（dak-galbi）、烤到a punto（五分熟）');
  assert.equal(unstar('**Free** entry, see *The Night Watch* first', 'en'), 'Free entry, see "The Night Watch" first');
});

test('평문 칸: 누르는 번호, 별점, 검열된 제목은 그대로', () => {
  for (const s of ['Dial *123# or *456#.', '*100*4# shows data', 'a 5* hotel, 2 * 3 * 4', 'a 5*-rated and a 4*-rated hotel', "F**kin' Problems", 'plain']) assert.equal(unstar(s, 'en'), s);
  assert.equal(unstar('*123#または*456#', 'ja'), '*123#または*456#');
  assert.equal(unstar('**2026** and *2027*', 'en'), '2026 and 2027');
  assert.equal(unstar(undefined, 'ko'), undefined);
});

test('평문 칸: 물결표·따옴표 앞의 역슬래시는 화면에 그대로 보이므로 뺀다', () => {
  assert.equal(unstar('출발 15\\~20분 전에 도착하세요.', 'ko'), '출발 15~20분 전에 도착하세요.');
  assert.equal(unstar('**무료** 입장, 45\\~90분', 'ko'), '무료 입장, 45~90분');
  assert.equal(unstar('打车时说\\"Parque del Amor\\"', 'zh'), '打车时说"Parque del Amor"');
  assert.equal(unstar('a literal \\*star\\* stays', 'en'), 'a literal *star* stays');
  for (const s of ['15~20분', 'a plain "quote"', 'back\\slash in a word']) assert.equal(unstar(s, 'en'), s);
  assert.deepEqual(unstarFields({ quickAnswer: 'x', faq: [{ q: 'Q?', a: '15\\~20분' }] }, 'ko'), { faq: [{ q: 'Q?', a: '15~20분' }] });
  assert.deepEqual(shownEscape({ title: 'T', quickAnswer: 'x', faq: [{ q: 'Q?', a: 'ok' }, { q: 'Q?', a: '도보 15\\~20분' }] }), { field: 'faq 2 a', text: '도보 15\\~20분' });
  assert.equal(shownEscape({ title: 'T', description: '15~20분', faq: [] }), null);
  assert.equal(shownEscape(null), null);
  // 정규식의 자리 기억(lastIndex) 때문에 두 번째 호출이 놓치면 안 된다
  const bad = { title: 'T', description: '1\\~2' };
  assert.deepEqual([shownEscape(bad)?.field, shownEscape(bad)?.field], ['description', 'description']);
  assert.ok(readFileSync(new URL('../validate-content.mjs', import.meta.url), 'utf8').includes('shownEscape(readFrontmatter(raw))'), '발행 전 검사가 부른다');
});

test('바뀐 칸만 돌려주고, 글과 번역을 쓰는 두 자리가 실제로 부른다', () => {
  assert.deepEqual(unstarFields({ title: '*A*', description: 'x', quickAnswer: 'a *word* here', faq: [{ q: 'Q?', a: 'plain' }] }, 'en'), { quickAnswer: 'a word here' });
  for (const [f, call] of [['../translate-posts.mjs', 'unstarFields(out, langCode)'], ['./writer.mjs', 'unstar(']]) assert.ok(readFileSync(new URL(f, import.meta.url), 'utf8').includes(call), f);
});
