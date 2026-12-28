// 주간 점검의 사진 질문: 물을 것은 묻고, 답이 쓰이지 않는 것은 묻지 않는다.
//   node --test scripts/lib/audit-photo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { judgePhoto, photoFindingNow, wearsCityPhoto } from './audit-photo.mjs';

const U = (f) => ({ url: `https://upload.wikimedia.org/wikipedia/commons/1/11/${f}` });
const cityEvent = { category: 'event', region: 'Tokyo', title: 'Some Tour', heroImage: U('Odaiba_Tokyo_Japan.jpg') };
const actEvent = { category: 'event', region: 'Tokyo', title: 'Some Tour', heroImage: U('Some_Singer_2025.jpg') };
const place = { category: 'attraction', region: 'Tokyo', title: 'Tokyo Tower', heroImage: U('Tokyo_Tower_night.jpg') };

/** A paid question that counts how often it was asked. */
const asker = (answer) => {
  const f = async () => { f.asked++; return answer; };
  f.asked = 0;
  return f;
};
const WRONG = { ok: false, reason: 'a harbour, not a concert' };
const DOWN = { ok: false, reason: 'vision unavailable (image fetch 429) — not measured' };

test('도시 사진을 단 행사 글은 무슨 답이 나와도 같으므로 묻지 않는다', async () => {
  for (const answer of [{ ok: true }, WRONG, DOWN]) {
    const ask = asker(answer);
    assert.deepEqual(await judgePhoto({ data: cityEvent, ask }), { cityPhoto: true });
    assert.equal(ask.asked, 0);
  }
});

test('도시 사진이 아닌 행사 글은 여전히 묻고, 답을 그대로 쓴다', async () => {
  let ask = asker({ ok: true });
  assert.deepEqual(await judgePhoto({ data: actEvent, ask }), {});
  assert.equal(ask.asked, 1);
  ask = asker(WRONG);
  assert.deepEqual(await judgePhoto({ data: actEvent, ask }), { image: WRONG.reason });
  assert.equal(ask.asked, 1);
});

test('장소 글은 파일 이름에 도시가 들어 있어도 반드시 묻는다', async () => {
  assert.equal(wearsCityPhoto(place), false);
  const ask = asker(WRONG);
  assert.deepEqual(await judgePhoto({ data: place, ask }), { image: WRONG.reason });
  assert.equal(ask.asked, 1);
});

test('사진을 못 받은 것은 틀린 사진이 아니다', async () => {
  const got = await judgePhoto({ data: place, ask: asker(DOWN) });
  assert.equal(got.image, undefined);
  assert.match(got.imageError, /vision unavailable/);
});

test('이미 판정한 사진과 사진 없는 글은 묻지 않는다', async () => {
  const ask = asker(WRONG);
  assert.deepEqual(await judgePhoto({ data: place, verdict: { verdict: 'MATCH' }, ask }), {});
  assert.deepEqual(await judgePhoto({ data: place, verdict: { verdict: 'CITY-TIER' }, ask }), {});
  assert.deepEqual(await judgePhoto({ data: place, verdict: { verdict: 'MISMATCH', reason: 'other tower' }, ask }), { image: 'other tower' });
  assert.deepEqual(await judgePhoto({ data: { category: 'event' }, ask }), { image: 'NO HERO' });
  assert.equal(ask.asked, 0);
});

test('옛 지적: 사진이 생겼으면 "사진 없음"을 내리고, 아직 없으면 남긴다', () => {
  assert.equal(photoFindingNow('NO HERO', { data: cityEvent }), undefined);
  assert.equal(photoFindingNow('NO HERO', { data: place }), undefined);
  assert.equal(photoFindingNow('NO HERO', { data: { category: 'event' } }), 'NO HERO');
});

test('옛 지적: 다시 봐서 맞다고 한 사진만 내린다. 틀렸다고 한 것과 아직 안 본 것은 남는다', () => {
  const said = 'a sign, not the place';
  assert.equal(photoFindingNow(said, { data: place, verdict: { verdict: 'MATCH' } }), undefined);
  assert.equal(photoFindingNow(said, { data: place, verdict: { verdict: 'MISMATCH' } }), said);
  assert.equal(photoFindingNow(said, { data: place }), said);
  assert.equal(photoFindingNow(said, { data: cityEvent }), undefined);
  assert.equal(photoFindingNow(said, { data: actEvent }), said);
  assert.equal(photoFindingNow(undefined, { data: place }), undefined);
});

test('옛 지적: 틀린 사진을 떼어 냈으면 그 사진 얘기 대신 "사진 없음"이라고 한다', () => {
  assert.equal(photoFindingNow('a sign, not the place', { data: { category: 'attraction' } }), 'NO HERO');
});

// The rule only saves anything if the audit goes through it.
test('주간 점검은 이 판정을 거쳐서만 사진을 묻는다', () => {
  const src = readFileSync(new URL('../full-content-audit.mjs', import.meta.url), 'utf8');
  assert.equal((src.match(/verifyHeroImage\(/g) || []).length, 1);
  assert.match(src, /ask: \(\) => verifyHeroImage\(/);
  assert.match(src, /photoFindingNow\(rest\.image/);
});
