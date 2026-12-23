import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withArticle } from './country-article.mjs';

test('문장 안의 네 나라에는 the 가 붙는다', () => {
  assert.equal(withArticle('Planning a trip to United States?'), 'Planning a trip to the United States?');
  assert.equal(withArticle("What's on in Philippines"), "What's on in the Philippines");
  assert.equal(withArticle('When to Visit United Kingdom: Month by Month'), 'When to Visit the United Kingdom: Month by Month');
  assert.equal(withArticle('For most visitors to United Arab Emirates, a travel eSIM'), 'For most visitors to the United Arab Emirates, a travel eSIM');
});
test('이름만 있거나 이미 붙어 있거나 다른 나라면 그대로다', () => {
  for (const s of ['All United States guides', 'United States in January: Weather', 'trips to the United States', 'Places to go in Japan', 'in New York, United States', 'Viajes a Estados Unidos', '미국 언제 갈까']) assert.equal(withArticle(s), s);
});
