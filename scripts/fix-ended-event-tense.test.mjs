// fix-ended-event-tense 회귀 테스트 — "예측을 결과로 바꾸지 않는다".
//
// 2026-09-02 밤, 시제 수리 도구가 끝난 이벤트 41편의 미래 약속을 지우면서
// 예정·안내였던 문장을 "실제로 일어난 일"로 바꿔 썼다. 걸프 전역에서 팬이
// 날아왔고, 셔틀이 달렸고, 특별열차가 운행됐고, 펠로톤이 파리로 굴러들어갔다
// — 아무도 확인한 적 없는 것들이다. 도구의 가드는 길이·제목·약속 정규식만
// 봤고 "결과 주장"은 볼 줄 몰랐다. 이 테스트는 그 가드(inventedOutcomes)가
// 원문에 없던 결과를 잡고, 원문이 이미 말한 사실과 중립 표현은 놓아주는지
// 양방향으로 확인한다.
//
// 09-03 2차: 원문 어딘가에 같은 동사만 있으면 통과시키던 구멍 — "The 2025
// edition sold out"이 새로 쓴 "The 2026 edition sold out"을 허가했다 — 을
// 막는다. 허가하는 원문 문장은 같은 판(연도·"last year"·"previous edition")을
// 가리켜야 한다. 그리고 기사 전체를 읽는 ownEditionOutcomes 가 이번 판의 결과
// 주장만 잡고 지난 판·관례·역사는 놓아주는지 확인한다.
//
//   node scripts/fix-ended-event-tense.test.mjs
import { inventedOutcomes, ownEditionOutcomes, editionMarkers, OUTCOME_VERB, splitSentences } from './lib/invented-outcomes.mjs';

const cases = [];
const t = (name, fn) => cases.push([name, fn]);

// 09-02 실제 사례 — 전부 잡혀야 한다.
const invented = [
  ['abu-dhabi-sonu-nigam',
    "For the region's large South Asian diaspora, this is a big deal. Expect fans to fly in from across the Gulf, not just locals.",
    "For the region's large South Asian diaspora, that was a big deal. Fans flew in from across the Gulf, not just locals."],
  ['bangkok-f4 shuttle',
    'The easiest approach is the free IMPACT shuttle bus, which runs from Mo Chit BTS station direct to the venue on event days.',
    'The most common approach was the free IMPACT shuttle bus, which ran from Mo Chit BTS station direct to the venue on event days — this was the option most concertgoers used.'],
  ['east-rutherford-bruno-mars trains',
    "NJ Transit's dedicated Meadowlands Rail Line runs special event trains from New York Penn Station.",
    "NJ Transit's dedicated Meadowlands Rail Line, which ran special event trains from New York Penn Station."],
  ['foxborough-bts four states',
    'Expect BTS to draw fans from four states.',
    'BTS played Gillette Stadium, drawing fans from four states. Merchandise lines sold out early.'],
  ['george-town festival after dark',
    'Early evening is calmer; expect the crush to build after dark as multiple shows let out.',
    'Early evening was generally calmer; the crush built after dark as multiple shows let out.'],
  ['incheon-one-universe stages',
    'Expect the festival to offer a mix of open-air stages and indoor areas.',
    'The festival offered a mix of open-air stages and indoor/covered areas.'],
  ['singapore-mamamoo pickup zones',
    'Expect designated pickup/drop-off zones around the Sports Hub.',
    'Designated pickup/drop-off zones around the Sports Hub applied, since roads are often restricted.'],
  ['tokyo-formula-e programming',
    'Expect the Tokyo edition to lean into local flavor — food vendors and tech exhibitors.',
    'The Tokyo edition leaned into local flavor — food vendors, tech and mobility exhibitors.'],
  ['paris-tour-de-france peloton',
    'The peloton will roll into Paris on July 26 for the closing sprint.',
    'The peloton rolled into Paris on July 26 for the closing sprint.'],
  ['dubai-def-leppard took place',
    'The show is on August 2, 2026, at Coca-Cola Arena.',
    'The show took place on August 2, 2026, at Coca-Cola Arena.'],
  // 09-03 2차 — 다른 판의 같은 동사는 허가가 아니다.
  ['2025 edition licenses nothing about 2026',
    'The 2025 edition sold out in two days.',
    'The 2026 edition sold out in two days.'],
  ['"last year" licenses nothing about "this year"',
    'Last year the race ran on a Sunday.',
    'This year the race ran on a Saturday.'],
  ['"previous edition" licenses nothing about a dated edition',
    'The previous edition drew 50,000 visitors.',
    'The 2026 edition drew 60,000 visitors.'],
];
for (const [name, before, after] of invented) {
  t(`잡는다: ${name}`, () => {
    const hits = inventedOutcomes(before, after);
    return hits.length ? null : `원문에 없던 결과를 놓침: "${after}"`;
  });
}

// 중립 표현 — 놓아줘야 한다.
const neutral = [
  ['was scheduled to run',
    'The free IMPACT shuttle runs from Mo Chit BTS station on event days.',
    'The free IMPACT shuttle was scheduled to run from Mo Chit BTS station on event days.'],
  ['organisers planned / was announced as',
    'Expect the festival to offer a mix of open-air stages.',
    'Organisers planned a mix of open-air stages; the published plan was announced as indoor and outdoor.'],
  ['deleted sentence',
    'The show is on August 2. Expect fans to fly in from across the Gulf.',
    'The show was on August 2.'],
  ['plain tense shift of a stated fact',
    'Doors open at 6pm and the venue is in Pasay.',
    'Doors opened at 6pm and the venue is in Pasay.'],
  ['same edition, same verb — the 2025 fact stays licensed',
    'The 2025 edition sold out in two days; tickets go on sale in June.',
    'The 2025 edition sold out in two days.'],
  ['no edition marker on either side — licensed',
    'Last edition\'s shuttle ran late. The shuttle ran every ten minutes.',
    'The shuttle ran every ten minutes.'],
];
for (const [name, before, after] of neutral) {
  t(`놓아준다: ${name}`, () => {
    const hits = inventedOutcomes(before, after);
    return hits.length ? `중립 표현을 결과로 오인: ${JSON.stringify(hits)}` : null;
  });
}

t('원문의 "ran"은 통과시키되 새로 등장한 "took place"는 잡는다', () => {
  const before = 'Last year the race ran on a Sunday.';
  const after = 'Last year the race ran on a Sunday. The 2026 race took place on Saturday.';
  const hits = inventedOutcomes(before, after);
  if (hits.length !== 1) return `1건이어야 하는데 ${hits.length}건: ${JSON.stringify(hits)}`;
  return hits[0].verb === 'took place' ? null : `잘못된 동사: ${hits[0].verb}`;
});

t('보고에는 문장과 동사가 함께 온다', () => {
  const [hit] = inventedOutcomes('Fans will fly in.', 'Fans flew in from across the Gulf.');
  if (!hit) return '잡지 못함';
  if (!/flew in/i.test(hit.verb)) return `동사 누락: ${hit.verb}`;
  return /Gulf/.test(hit.sentence) ? null : `문장 누락: ${hit.sentence}`;
});

t('OUTCOME_VERB 는 단어 경계를 지킨다 ("Iran", "granted" 는 ran 이 아니다)', () => {
  const hits = inventedOutcomes('x', 'Fans from Iran were granted entry.');
  return hits.length ? `오탐: ${JSON.stringify(hits)}` : null;
});

t('OUTCOME_VERB 는 전역 플래그라 matchAll 에 쓸 수 있다', () =>
  OUTCOME_VERB.global ? null : 'g 플래그 없음');

t('editionMarkers: 연도와 상대 표현을 모두 읽는다', () => {
  const m = editionMarkers('Last year and in 2025 the previous editions ran late; 2026 too.');
  for (const k of ['2025', '2026', 'last year', 'previous edition']) if (!m.has(k)) return `${k} 누락: ${[...m]}`;
  return null;
});

// ownEditionOutcomes — 기사 전체 읽기.
t('own: 이번 판의 "took place / was held / ran" 을 잡는다', () => {
  const text = 'The festival took place July 25–26, 2026. It was held at Paradise City. The shuttle ran every ten minutes.';
  const hits = ownEditionOutcomes(text, 2026);
  return hits.length === 3 ? null : `3건이어야 하는데 ${hits.length}: ${JSON.stringify(hits)}`;
});

t('own: 지난 판·역사·관례는 놓아준다', () => {
  const text = 'The 2025 edition sold out. Last year the race ran on a Sunday. The venue has hosted the Commonwealth Games. Crowds typically arrive early. Past editions drew big crowds. Their productions on this tour have leaned into elaborate lighting.';
  const hits = ownEditionOutcomes(text, 2026);
  return hits.length ? `오탐: ${JSON.stringify(hits)}` : null;
});

t('own: 이번 판 연도가 함께 있으면 잡는다', () => {
  const hits = ownEditionOutcomes('Unlike 2025, the 2026 edition sold out in an hour.', 2026);
  return hits.length === 1 ? null : `1건이어야 하는데 ${hits.length}`;
});

t('own: "was scheduled to run" 은 결과가 아니다', () => {
  const hits = ownEditionOutcomes('The festival was scheduled to run July 25–26, 2026, at Paradise City.', 2026);
  return hits.length ? `오탐: ${JSON.stringify(hits)}` : null;
});

// 코덱스 3차: 역사 면제가 문장 전체를 읽어서, 역사 절 하나가 이번 판의 결과 주장을
// 통째로 데리고 나갔다.
t('own: 역사 절이 같은 문장에 있어도 이번 판 연도를 대면 잡는다', () => {
  const hits = ownEditionOutcomes('The venue has hosted the festival since 2011, and the 2026 festival sold out in under an hour.', 2026);
  return hits.length === 1 ? null : `1건이어야 하는데 ${hits.length}: ${JSON.stringify(hits)}`;
});

t('own: 이번 판을 대지 않는 역사·관례는 그대로 면제', () => {
  const text = 'The venue has hosted the Commonwealth Games. Past editions drew big crowds. Crowds typically arrive early.';
  const hits = ownEditionOutcomes(text, 2026);
  return hits.length ? `오탐: ${JSON.stringify(hits)}` : null;
});

// 11-30 프리마베라 사운드 부에노스아이레스: 마침표 없는 목록이 아래 문단과
// 한 문장으로 붙어, 목록의 "2026"이 역사 문장 "were held"를 이번 판 결과로
// 만들었다 → 올바른 고쳐쓰기가 거절됐다. 줄바꿈은 문장 경계다.
const PRIMAVERA = '## Dates, tickets and the venue\r\n\r\nHere are the core facts for this edition:\r\n\r\n- **Dates:** Saturday 28 and Sunday 29 November 2026\r\n- **Organiser:** Primavera Sound, which publishes the lineup on its official site\r\n\r\nEarlier Buenos Aires editions were held at large open-air sites within the city.';
t('own: 목록의 연도가 아래 문단 역사 문장에 붙지 않는다 (11-30)', () => {
  const hits = ownEditionOutcomes(PRIMAVERA, 2026);
  return hits.length ? `오탐: ${JSON.stringify(hits)}` : null;
});
t('own: 같은 줄에 이번 판이 결과로 서면 줄을 나눠도 잡는다', () => {
  const hits = ownEditionOutcomes('- **Dates:** 28 and 29 November 2026\r\n- The 2026 edition sold out in an hour', 2026);
  return hits.length === 1 ? null : `놓침: ${JSON.stringify(hits)}`;
});
t('own: "earlier <도시> editions" 처럼 사이에 낀 말이 있어도 역사로 면제', () => {
  const hits = [
    'Earlier Buenos Aires editions were held at large open-air sites.',
    "Diljit's earlier Indian tours drew huge demand.",
    'Earlier winter editions here drew crowds in the tens of thousands.',
  ].flatMap((s) => ownEditionOutcomes(s, 2026));
  return hits.length ? `오탐: ${JSON.stringify(hits)}` : null;
});
t('own: 역사 표현이 있어도 같은 문장이 이번 판을 대면 잡는다', () => {
  const hits = ownEditionOutcomes('Earlier Buenos Aires editions were held downtown, and the 2026 edition sold out.', 2026);
  return hits.length === 1 ? null : `놓침: ${JSON.stringify(hits)}`;
});
t('own: 과거 회차가 곁말(쉼표 앞)일 뿐이면 이번 판 결과 주장을 잡는다 (검토 11-30)', () => {
  const missed = [
    'Unlike the past two years, tickets sold out in minutes.',
    'After the past few years of postponements, the festival finally went ahead.',
    'Unlike previous Seoul editions, this one sold out within hours.',
    'Bigger than his earlier Asian tours, the Seoul show drew 50,000 fans.',
    '## 2026 at a glance\r\n\r\nLike past Seoul editions, it sold out in an hour.',
  ].filter((s) => ownEditionOutcomes(s, 2026).length !== 1);
  return missed.length ? `놓침: ${JSON.stringify(missed)}` : null;
});
t('own: "earlier"와 "years"가 멀리 떨어지면 역사가 아니다 (사이 3단어까지)', () => {
  const hits = ['Earlier this month the festival sold out for two years running.', 'Earlier that week three Seoul tours drew crowds.']
    .map((s) => ownEditionOutcomes(s, 2026).length);
  return hits.every((n) => n === 1) ? null : `놓침: ${JSON.stringify(hits)}`;
});
t('splitSentences: 이어 붙이면 원문 그대로 (CRLF 포함)', () => {
  return splitSentences(PRIMAVERA).join('') === PRIMAVERA ? null : '원문이 복원되지 않음';
});
// 12-19: 체인스모커스 멤버 "Drew Taggart"를 동사 drew 로 읽어 맞는 수리를 거부했다.
t('own/invented: 이름 "Drew Taggart"는 동사 drew 가 아니다', () => {
  const name = 'The Chainsmokers are the New York duo of Alex Pall and Drew Taggart, known for singalong hits.';
  const hits = [...ownEditionOutcomes(name, 2026), ...inventedOutcomes('An American duo.', name)];
  return hits.length ? `오탐: ${JSON.stringify(hits)}` : null;
});
t('own/invented: 이름 옆의 진짜 결과 주장은 그대로 잡는다', () => {
  const got = [
    ownEditionOutcomes('The show drew Mumbai crowds.', 2026)[0]?.verb,
    ownEditionOutcomes("Drew Taggart's Mumbai set sold out.", 2026)[0]?.verb,
    inventedOutcomes('Alex Pall and Drew Taggart headline.', 'Alex Pall and Drew Taggart drew fans.')[0]?.verb,
  ].join('|');
  return got === 'drew|sold out|drew' ? null : `놓침: ${got}`;
});

let fail = 0;
for (const [name, fn] of cases) {
  let err;
  try { err = fn(); } catch (e) { err = `threw: ${e.message}`; }
  console.log(`${err ? 'FAIL' : 'PASS'}  ${name}${err ? ' — ' + err : ''}`);
  if (err) fail++;
}
console.log(`\n${cases.length - fail}/${cases.length} passed`);
process.exit(fail ? 1 : 0);
