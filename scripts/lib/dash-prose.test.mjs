import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dashLine, dashBody, dashFields, dashDeep, wordsOf } from './dash-prose.mjs';

const same = (lang, list) => { for (const s of list) assert.equal(dashLine(s, lang), s, s); };
const turns = (lang, list) => { for (const [a, b] of list) { assert.equal(dashLine(a, lang), b); assert.equal(wordsOf(a), wordsOf(b)); } };

test('English: a finished half ends, an answer takes a comma, an aside takes brackets', () => {
  turns('en', [
    ['The park closes at dusk — bring a torch for the walk back.', 'The park closes at dusk. Bring a torch for the walk back.'],
    ['Yes — the main hall is free.', 'Yes, the main hall is free.'],
    ['Rated 4.6★ (1,234 reviews) — what visitors say, hours, and tips.', 'Rated 4.6★ (1,234 reviews). What visitors say, hours, and tips.'],
    ['The upper hall — rebuilt in 1998 — opens at nine.', 'The upper hall (rebuilt in 1998) opens at nine.'],
  ]);
});

test('English: where a comma or a stop could be wrong the dash stays', () => {
  same('en', [
    'Head to Phase 1, Shop 112 — the mall\'s older wing, not the newer towers.',
    'Go between 9am and 10am — after 11am it gets busy through closing.',
    'Dodamsambong is in Danyang-gun — not Damyang — a cluster of three limestone rocks.',
    'The I AM WHAT I AM World Tour — Penang was set for November 28.',
  ]);
});

test('Korean: only a finished sentence is closed', () => {
  turns('ko', [
    ['주말에는 오전 10시 전에 가세요 — 11시가 넘으면 주차장이 찹니다.', '주말에는 오전 10시 전에 가세요. 11시가 넘으면 주차장이 찹니다.'],
    ['네 — 본관은 무료입니다.', '네, 본관은 무료입니다.'],
    ['- **구시가지** — 걸어서 10분 거리', '- **구시가지**: 걸어서 10분 거리'],
  ]);
  same('ko', [
    '일출은 이곳의 대표적인 경험이며 — 이름부터가 그 증거다 — 새벽에 일찍 도착하면 한산하다.',
    '겨울 바다 — 사람이 없는 풍경.',
  ]);
});

test('Japanese: a phrase that only links is not a sentence', () => {
  turns('ja', [['週末は朝10時前がおすすめです——11時を過ぎると混みます。', '週末は朝10時前がおすすめです。11時を過ぎると混みます。']]);
  same('ja', [
    '知られていない秘境というわけではなく——多くの評価を得ている場所です——しかし静かです。',
    '写真を撮るだけで十分です——半日かける目的地としてではなく。',
    '『夜――その先へ』は上演中です',
  ]);
});

test('an aside after a link or a bold subject gets brackets of its own', () => {
  assert.equal(dashLine('The [museum](https://museum.example/) — rebuilt in 1998 — opens at nine.', 'en'), 'The [museum](https://museum.example/) (rebuilt in 1998) opens at nine.');
  assert.equal(dashLine('**The museum** — rebuilt in 1998 — opens at nine.', 'en'), '**The museum** (rebuilt in 1998) opens at nine.');
  assert.equal(dashLine('**Best time** — early morning, before the buses arrive.', 'en'), '**Best time**: early morning, before the buses arrive.');
  assert.equal(dashLine('The old town (Altstadt) — the part inside the walls — opens at nine.', 'en'), 'The old town (Altstadt, the part inside the walls) opens at nine.');
});

test('a clause that goes on after the aside is not closed in the middle', () => {
  assert.equal(dashLine('来場者数の多いスポットです——レビュー数は今も増え続けています——ので、混雑を賢く避けましょう。', 'ja'), '来場者数の多いスポットです（レビュー数は今も増え続けています）ので、混雑を賢く避けましょう。');
  assert.equal(dashLine('更适合慢慢逛，而不是直奔一件杰作了事——尽管大多数人正是冲着那件杰作而来。', 'zh'), '更适合慢慢逛，而不是直奔一件杰作了事，尽管大多数人正是冲着那件杰作而来。');
});

test('Spanish keeps its inciso, Chinese its long dash and its joined names', () => {
  same('es', ['La torre —la más alta— cierra a las 18.']);
  turns('es', [['Reserva con antelación — evita los fines de semana y los festivos.', 'Reserva con antelación. Evita los fines de semana y los festivos.']]);
  same('zh', ['尼斯—戛纳之间的火车很多。', '班奇长廊正对着比萨市政厅——甘巴科尔蒂宫。', '街道——狭窄而安静——通向广场。']);
  turns('zh', [['是的——正门全年免费。', '是的，正门全年免费。']]);
});

test('titles, code, links, tables and headings are left as they are', () => {
  same('en', ['| Hall — east | 9am |', '`a — b`', '[Hall](https://example.org/a—b)']);
  const body = '## Getting there — by train\n\nThe park closes at dusk — bring a torch.\n\n```\na — b\n```\n';
  assert.equal(dashBody(body, 'en'), '## Getting there — by train\n\nThe park closes at dusk. Bring a torch.\n\n```\na — b\n```\n');
  assert.equal(dashBody('One line —\nand the next.', 'en'), 'One line —\nand the next.');
  assert.equal(dashBody('Come early — bring water.\r\nThen rest.', 'en'), 'Come early. Bring water.\r\nThen rest.');
});

test('dashFields returns only what changed', () => {
  assert.deepEqual(dashFields({ title: 'A — B', description: 'Plain.', quickAnswer: 'Yes — it is free.', faq: [{ q: 'Is it free?', a: 'Yes.' }] }, 'en'), { quickAnswer: 'Yes, it is free.' });
  assert.deepEqual(dashFields({ faq: [{ q: 'Q?', a: 'Yes — it is.' }] }, 'en'), { faq: [{ q: 'Q?', a: 'Yes, it is.' }] });
  assert.deepEqual(dashFields({}, 'ko'), {});
});

test('dashDeep reaches every prose field and leaves names alone', () => {
  assert.deepEqual(
    dashDeep({ lang: 'ko', title: '서울 — 3일', days: [{ label: '1일차 — 강북', intro: '아침에 가세요 — 낮에는 붐빕니다.' }], whys: { a: '네 — 무료입니다.' } }, 'ko'),
    { lang: 'ko', title: '서울 — 3일', days: [{ label: '1일차 — 강북', intro: '아침에 가세요. 낮에는 붐빕니다.' }], whys: { a: '네, 무료입니다.' } });
});

// The tool is worth nothing if a writer forgets it (translate-essentials did, with cjk-bold).
test('every translator and the guide writer run it before the file is written', () => {
  const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  for (const f of ['translate-posts.mjs', 'translate-essentials.mjs', 'translate-topics.mjs', 'translate-static.mjs', 'translate-itineraries.mjs', 'lib/writer.mjs']) {
    assert.match(src(f), /dash(?:Deep|Fields|Body)\(/, f);
  }
  assert.doesNotMatch(src('lib/serp.mjs'), /badge\} —/, 'the rating tail every description carries');
});
