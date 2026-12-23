import test from 'node:test';
import assert from 'node:assert/strict';
import { strayAsterisks } from './stray-asterisks.mjs';

test('화면에 그대로 보이는 강조 표시를 잡는다', () => {
  assert.equal(strayAsterisks('<p>카탈루냐어로 *보나 닛(bona nit)*이나 인사합니다</p>').length, 1);
  assert.equal(strayAsterisks('<li>**埃尔·格列柯的<em>《受胎告知**》</em>，常被</li>').length, 2);
  assert.equal(strayAsterisks('<p>「**ハロウィーン（10月31日）**」</p>').length, 1);
});

test('검열된 노래 제목, 별점, 각주 표시, 코드는 그냥 둔다', () => {
  for (const ok of [
    "<p>every word of &quot;F**kin' Problems&quot;</p>",
    '<p>5* hotel, prices from *</p>',
    '<span>Required *</span><span>Optional *</span>',
    '<code>SELECT * FROM a WHERE b LIKE *x*</code>',
    '<script>const a = "**bold**";</script>',
    '<p>2 * 3 * 4</p>',
    '<a title="*x*">plain</a>',
  ]) assert.deepEqual(strayAsterisks(ok), [], ok);
});
