import test from 'node:test';
import assert from 'node:assert/strict';
import { needsPlace, sortPlaceless } from './placeless.mjs';

const post = (slug, data) => ({ slug, data });
const cafe = { category: 'trendy', draft: false };

test('장소 번호가 없는 공개 장소 글만 고른다', () => {
  assert.equal(needsPlace(cafe), true);
  assert.equal(needsPlace({ ...cafe, place: { name: 'Cafe', address: '1 Road' } }), true, '이름과 주소만 있고 번호가 없으면 재확인이 못 본다');
  assert.equal(needsPlace({ ...cafe, place: { id: 'ChIJx' } }), false);
  assert.equal(needsPlace({ ...cafe, draft: true }), false);
  assert.equal(needsPlace({ category: 'event' }), false);
  assert.equal(needsPlace({ category: 'essentials' }), false);
});

test('새로 생긴 글과 이미 아는 글을 가른다', () => {
  const posts = [
    post('osaka-new-bar', cafe),
    post('osaka-old-bar', cafe),
    post('osaka-fixed-bar', { ...cafe, place: { id: 'ChIJx' } }),
  ];
  assert.deepEqual(sortPlaceless(posts, ['osaka-old-bar', 'osaka-fixed-bar', 'osaka-gone-bar']), {
    fresh: ['osaka-new-bar'],
    waiting: ['osaka-old-bar'],
    settled: ['osaka-fixed-bar', 'osaka-gone-bar'],
  });
});

test('목록에 있던 글이 번호를 얻은 뒤 다시 잃어도 새 글로 세지 않는다', () => {
  assert.deepEqual(sortPlaceless([post('a', cafe)], ['a']).fresh, []);
});
