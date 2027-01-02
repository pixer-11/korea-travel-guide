import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { GONE, goneMentions } from './gone-things.mjs';

const ask = (region, country, text, more = {}) => goneMentions({ region, country, text, today: '2027-01-02', ...more }).map((h) => h.row.what);

test('없어진 것을 지금 있다고 쓰면 잡는다', () => {
  assert.deepEqual(ask('Fremantle', 'Australia', 'Ride the free CAT bus from the station. It loops past the prison.'), ['무료 CAT 순환버스']);
  // 싱가포르 글은 도시 자리에 동네 이름이 온다 → 나라로 잡는다
  assert.deepEqual(ask('Chinatown', 'Singapore', 'Finish with satay on Chinatown Food Street.'), ['차이나타운 푸드 스트리트(스미스 스트리트)']);
});

test('없어졌다고 말하는 문장, 다른 도시, 아직 있는 것은 잡지 않는다', () => {
  assert.deepEqual(ask('Fremantle', 'Australia', 'The free CAT bus stopped running in 2023.'), []);
  assert.deepEqual(ask('Fremantle', 'Australia', 'Older maps show the CAT bus. It no longer runs.'), []);
  assert.deepEqual(ask('Perth', 'Australia', 'The free CAT bus runs every few minutes.'), []);
  // 바로 다음 문장이 "새로 만드는 중"이라고 말하면 사실을 말한 것이다(2026-12 오사카 글리코 간판)
  assert.deepEqual(ask('Osaka', 'Japan', 'Famous above all for the Glico billboard. The Glico sign is being rebuilt: the sixth was switched off in 2026.'), []);
  assert.equal(ask('Osaka', 'Japan', 'Eat under the glowing Glico sign.').length, 1);
  assert.deepEqual(ask('Kyoto', 'Japan', 'A subway and bus one-day pass covers it.'), []);
});

test('그것이 없어지기 전에 끝난 행사 글은 잡지 않는다', () => {
  const text = 'The Skidmore Fountain MAX stop is beside the market.';
  assert.deepEqual(ask('Portland', 'United States', text, { end: '2025-07-04' }), []);
  assert.equal(ask('Portland', 'United States', text, { end: '2026-07-04' }).length, 1);
});

test('닫는 날이 아직 오지 않은 것은 그날부터 잡는다', () => {
  const text = 'The Mori Art Museum is upstairs.';
  const at = (today, end = null) => goneMentions({ region: 'Tokyo', country: 'Japan', text, today, end }).length;
  assert.equal(at('2027-01-02'), 0); // 아직 열려 있다
  assert.equal(at('2027-09-24'), 1); // 닫는 날
  assert.equal(at('2027-01-02', '2027-10-10'), 1); // 닫은 뒤에 열리는 행사 글은 미리 잡는다
  assert.equal(at('2027-01-02', '2027-05-01'), 0); // 닫기 전에 끝나는 행사
});

test('다시 열 것으로 본 날이 지나면 그 줄은 쉰다', () => {
  const text = 'Pair it with the Sorolla Museum.';
  assert.equal(ask('Madrid', 'Spain', text).length, 1);
  assert.deepEqual(goneMentions({ region: 'Madrid', country: 'Spain', text, today: '2029-01-01' }), []);
});

test('표의 모든 줄에 근거가 되는 우리 글이 있고, 날짜가 바르다', () => {
  assert.ok(GONE.length >= 20);
  for (const r of GONE) {
    assert.match(r.since, /^\d{4}-\d{2}-\d{2}$/, r.what);
    if (/^https:\/\//.test(r.from)) continue;
    const f = `src/content/posts/${r.from}.md`;
    assert.ok(existsSync(f), `${r.what}: ${r.from} 글이 없다`);
    assert.match(readFileSync(f, 'utf8'), r.mark ?? r.name, `${r.what}: ${r.from} 에 그 이름이 없다`);
  }
});
