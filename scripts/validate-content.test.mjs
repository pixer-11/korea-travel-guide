// validate-content 회귀 테스트.
//
// 이 검사기는 사이트에서 가장 많이 돌아가는 검사기인데 테스트가 하나도 없었다.
// 여기서 오탐이 나면 멀쩡한 글이 조용히 문제로 보고되고, 미탐이 나면 결함이
// 그대로 발행된다 — 둘 다 실제로 겪었다. 그래서 규칙마다 "걸려야 하는 것(TP)"과
// "절대 걸리면 안 되는 것(FP)"을 쌍으로 고정한다.
//
//   node scripts/validate-content.test.mjs
import { readFileSync } from 'node:fs';
import { postProblems, parsePost, photoVerificationProblems, stubBodyProblems, STUB_BODY_FLOOR, parseFailures, translationDisclosureProblems, translationEveProblems } from './validate-content.mjs';

// 아무 규칙에도 걸리지 않는 건강한 글. 모든 케이스는 여기서 한 필드만 바꾼다 —
// 그래야 실패했을 때 원인이 그 필드 하나로 좁혀진다.
const base = (over = {}) => ({
  f: 'test-post.md',
  region: 'Seoul',
  category: 'attraction',
  title: 'Bukchon Hanok Village: What to See in Seoul',
  url: 'https://images.unsplash.com/photo-1500000000000',
  credit: 'Photo by Someone',
  license: 'unsplash',
  placeId: 'ChIJ_test',
  placeName: 'Bukchon Hanok Village',
  country: 'South Korea',
  description: 'A hillside of tiled roofs between two palaces, best walked early.',
  quickAnswer: 'Go before 10am on a weekday.',
  eventStart: '',
  eventEnd: '',
  gallery: [],
  heroCredit: 'Photo by Someone',
  rating: 0,
  phone: '',
  busyness: null,
  openingHours: null,
  pubDate: '2026-08-01',
  updatedDate: '',
  body: 'The lanes are residential, so keep your voice down.',
  ...over,
});

const TODAY = '2026-08-04';   // 고정 — 달력이 흘러도 결과가 변하지 않도록
const run = (over, opts) => postProblems(base(over), { today: TODAY, ...opts });
const has = (out, tag) => out.some((i) => i.startsWith(tag));

const cases = [];
const clean = (name, over) => cases.push([name, () => {
  const out = run(over);
  return out.length === 0 ? null : `expected clean, got: ${out.join(' | ')}`;
}]);
const flags = (name, tag, over) => cases.push([name, () => {
  const out = run(over);
  return has(out, tag) ? null : `expected ${tag}, got: ${out.join(' | ') || '(clean)'}`;
}]);

// ── 기준: 건강한 글은 조용해야 한다 ──────────────────────────
clean('baseline post is clean', {});

// ── 끝나는 날이 시작일보다 앞 (tashkent-van-gogh, 11-08) ─────────
const eventDates = (eventStart, eventEnd) => run({ category: 'event', eventStart, eventEnd });
flags('an event that ends before it starts', 'EVENT-DATES-REVERSED', { category: 'event', eventStart: '2026-10-08', eventEnd: '2026-06-09' });
flags('the same when YAML parsed an unquoted date', 'EVENT-DATES-REVERSED', { category: 'event', eventStart: new Date('2026-10-08'), eventEnd: '2026-06-09' });
cases.push(['a later end or a one-day event is fine', () => (has(eventDates('2026-06-09', '2026-10-08'), 'EVENT-DATES-REVERSED') || has(eventDates('2026-06-09', '2026-06-09'), 'EVENT-DATES-REVERSED') ? 'flagged a valid range' : null)]);
cases.push(['the gate holds a post for it', () => (/EVENT-DATES-REVERSED/.test(readFileSync(new URL('./gate-new-posts.mjs', import.meta.url), 'utf8')) ? null : 'a code the gate list does not name never holds a post')]);

// ── 잘린 description (2026-08-01에 825건 수리한 결함) ────────
clean('description ending in a quote is complete', { description: 'They call it "the quiet quarter."' });
clean('description with balanced parens', { description: 'Open early (before the tour buses).' });
flags('mid-clause description', 'TRUNCATED-DESCRIPTION', { description: 'A hillside of tiled roofs and best experienced' });
flags('unbalanced paren', 'TRUNCATED-DESCRIPTION', { description: 'Open early (before the tour buses.' });

// ── 도구 마크업 유출 (ipoh-han-chin-pet-soo 사고) ────────────
flags('closing tag in quickAnswer', 'TOOL-SPILL', { quickAnswer: 'Go early.</quickAnswer><parameter name="body">You almost walk past it' });
clean('an ordinary angle bracket is not a spill', { description: 'Rooms under 20 m2 feel snug.' });

// ── 제목 규칙 ────────────────────────────────────────────────
flags('Hangul leaked into the English H1', 'NON-LATIN', { title: '북촌한옥마을 Bukchon: Seoul' });
flags('city echoed in name AND suffix', 'CITY', { title: 'Seoul Tower: The Best Views in Seoul' });
clean('city only in the suffix half', { title: 'Namsan Tower: The Best Views in Seoul' });
clean('city repeated inside the raw place name only', { title: 'Gyukatsu Kyoto Katsugyu Kyoto: Where to Eat in Seoul' });
flags('dangling connector before colon', 'BROKEN TITLE', { title: 'Classical Gardens of: Suzhou Highlights' });
// 반대 방향: 악센트 글자 뒤 'on' 은 접속사가 아니다(paris-pantheon, 2026-09-28 오탐).
clean('accented name ending in a connector-looking syllable', { title: 'Panthéon: Paris Travel Guide (4.6★)' });
flags('dangling connector after an accented word', 'BROKEN TITLE', { title: 'Musée de: Paris Travel Guide' });
flags('empty brackets where the local name was', 'BROKEN TITLE', { title: 'Kurarie ( ): Seoul Travel Guide' });
flags('a hyphen left in the brackets', 'BROKEN TITLE', { title: 'Kok-Saray ( - ): Where to Eat in Shymkent' });
flags('a comma left before the colon', 'BROKEN TITLE', { title: 'Shri Nageshi Temple,: Goa Travel Guide' });
flags('a bar left before the colon', 'BROKEN TITLE', { title: 'Convent of San Francisco |: Lima Travel Guide' });
clean('brackets that hold a word, a bar between two names', { title: 'Museum of Art (MoA) | Annex: Seoul Travel Guide' });
clean('a tour that spells its name with empty brackets', { title: "wave to earth 'the () pieces tour' Seoul: Dates, Tickets & Venue" });
flags('filler subtitle regression', 'FILLER', { title: "Bukchon Hanok Village: A Visitor's Guide" });

// ── 프롬프트 서문 유출 (bukhara-bolo-hauz-mosque, 2026-08-31 라이브에서 발견) ──
flags('model scaffolding as the first line', 'PROMPT-LEAK', {
  body: 'Below is the markdown body of a published travel guide, "X".\n\nThe lanes are quiet.',
});
flags('assistant preamble as the first line', 'PROMPT-LEAK', { body: 'Sure, here you go.\n\nThe lanes are quiet.' });
// 반대 방향: 멀쩡한 산문까지 잡으면 매 실행이 가짜 경고로 시작한다.
clean('a sentence that merely starts with "Below" is not a leak', {
  body: 'Below the mosque, a stepped tank holds the reflection that gives it its name.',
});
clean('"Here is" mid-paragraph is not a leak', {
  body: 'The lanes are residential. Here is where most visitors turn back.',
});
clean('"Here is the market" is a sentence, not scaffolding', { body: 'Here is the market at dawn, before the buses.' });

// ── 중복 AI 고지 (컴포넌트가 이미 렌더한다, 2026-08-31 감사) ──
flags('disclosure repeated in the body', 'DOUBLE-DISCLOSURE', {
  body: '> **How this guide was made:** AI-assisted. See our [editorial policy](/about).\n\nThe lanes are quiet.',
});
flags('the Korean disclosure counts too', 'DOUBLE-DISCLOSURE', {
  body: '> **이 가이드는 이렇게 만들어졌습니다:** AI의 도움으로 작성했습니다. [편집 정책](/about)을 참고하세요.\n\n조용한 골목.',
});
clean('an /about link in prose is not a duplicate disclosure', {
  body: 'The lanes are residential. See our [editorial policy](/about) if you like.',
});
clean('a pull-quote is not a disclosure', { body: '> The queue moves faster than it looks.\n\nThe lanes are quiet.' });

// ── 장소 데이터 ──────────────────────────────────────────────
flags('search-query dump as place.name', 'GARBLED', { placeName: 'x / y restaurant / z vegan /' });
flags('missing country', 'MISSING-COUNTRY', { country: '' });
flags('national-format phone breaks tel: abroad', 'LOCAL-PHONE', { phone: '054-853-0109' });
clean('international phone', { phone: '+82 54-853-0109' });

// ── 본문 별점이 팩트박스와 어긋남 ────────────────────────────
flags('prose rating drifted from live rating', 'STALE-RATING', { rating: 4.2, body: 'It holds a 4.3 rating on Google.' });
clean('prose rating matches', { rating: 4.3, body: 'It holds a 4.3 rating on Google.' });
clean('a number that is not a rating', { rating: 4.3, body: 'The walk is 4.5 km end to end.' });

// ── 사진 ─────────────────────────────────────────────────────
flags('in-body photo is the hero', 'SAME-PHOTO-TWICE', { gallery: ['https://images.unsplash.com/photo-1500000000000'] });
flags('foursquare photo credits another business', 'PHOTO-WRONG-VENUE', {
  placeName: 'Dallas Pizza', credit: 'Foursquare', heroCredit: 'Foursquare (California Pizza Kitchen)',
});
clean('same venue, different spelling', {
  placeName: 'Sansan Bistro', credit: 'Foursquare', heroCredit: 'Foursquare (Sansan)',
});
clean('generic business word alone is not a match', {
  placeName: 'Bukchon Hanok Village', credit: 'Foursquare', heroCredit: 'Foursquare (Bukchon Hanok Village Cafe)',
});
flags('placeholder image', 'PLACEHOLDER', { url: '/images/placeholder-market.svg' });
// 행사 글은 사진 없이도 발행한다. 독자가 "comiket 108" 을 검색해 원하는 것은
// 날짜·장소·티켓이고 그건 페이지에 있다. 사진을 강제하느라 132편(16.6%)이
// 묶여 있었고 그중 68편이 자동 삭제 직전이었다 — 그런데 행사 글이야말로
// 검색 성과 1위였다. 바뀌지 않는 규칙: **틀린 사진은 여전히 금지**.
clean('an event may ship with no photo at all', { category: 'event', url: '', eventStart: '2026-09-01', eventEnd: '2026-09-02' });
flags('an event still may NOT wear a placeholder', 'PLACEHOLDER', { category: 'event', url: '/images/placeholder-market.svg', eventStart: '2026-09-01', eventEnd: '2026-09-02' });
flags('a venue guide with no photo is still held', 'PLACEHOLDER', { category: 'restaurant', url: '' });

// ── 종료된 행사가 아직 미래형으로 말하는 경우 ────────────────
flags('ended event still promising tickets', 'ENDED-EVENT-FUTURE-TENSE', {
  category: 'event', eventStart: '2026-07-01', eventEnd: '2026-07-03',
  body: 'Tickets go on sale in March through the official site.',
});
clean('ended event with only descriptive future', {
  category: 'event', eventStart: '2026-07-01', eventEnd: '2026-07-03',
  body: 'Street circuits mean the cars will run through the city centre.',
});
clean('FUTURE event may promise anything', {
  category: 'event', eventStart: '2026-09-01', eventEnd: '2026-09-03',
  body: 'The full lineup will be announced in August.',
});
// 따옴표 없는 YAML 날짜는 Date 객체로 들어온다. 문자열과 Date를 그냥 비교하면
// 항상 false가 되어 이 규칙이 통째로 잠들어 있었다 — 두 표기 모두 같아야 한다.
flags('ended event whose date arrived as a Date object', 'ENDED-EVENT-FUTURE-TENSE', {
  category: 'event', eventStart: '2026-07-01', eventEnd: new Date('2026-07-03T00:00:00Z'),
  body: 'Tickets go on sale in March through the official site.',
});
flags('event with no start date', 'EVENT missing', { category: 'event', eventStart: '', eventEnd: '' });

// 보고만 하는 실행(이벤트 발굴)은 어제 끝난 행사를 건너뛴다 — 수리는 그날
// 07:19 UTC 발행이 하고, 못 고친 것은 발행이 경보한다(2026-10-05, 13줄 헛경보).
// 수리 목록·관문은 유예 없이 끝나는 즉시 봐야 하므로 기본값은 0.
const endedYesterday = { category: 'event', eventStart: '2026-08-01', eventEnd: '2026-08-03', body: 'Confirm timing and tickets on the official site before you go.' };
cases.push(['유예 1일: 어제 끝난 행사는 보고하지 않는다', () => {
  const out = run(endedYesterday, { endedGraceDays: 1 });
  return has(out, 'ENDED-EVENT') ? `유예가 안 먹었다: ${out.join(' | ')}` : null;
}]);
cases.push(['유예 1일: 그저께 끝난 행사는 여전히 보고한다', () => {
  const out = run({ ...endedYesterday, eventEnd: '2026-08-02' }, { endedGraceDays: 1 });
  return has(out, 'ENDED-EVENT-ADVICE') ? null : `수리 뒤에도 남은 것을 놓쳤다: ${out.join(' | ') || '(clean)'}`;
}]);
flags('유예 없음(기본): 어제 끝난 행사를 바로 잡는다', 'ENDED-EVENT-ADVICE', endedYesterday);
// 걸린 문구에 문단 바꿈이 들어가면 경보가 두 줄로 쪼개져 "대상 미상" 이 됐다.
cases.push(['걸린 문구의 줄바꿈은 한 줄로 접는다', () => {
  const out = run({ ...endedYesterday, body: 'The ring sits in the park.\n\nConfirm the day-by-day schedule on the official site.' });
  const hit = out.find((i) => i.startsWith('ENDED-EVENT-ADVICE'));
  return hit && !/\n/.test(hit) ? null : `줄바꿈이 남았다: ${JSON.stringify(out)}`;
}]);

// ── 낡은 가격 주장 ───────────────────────────────────────────
clean('a fresh price claim is fine', { pubDate: '2026-06-01', body: 'A plate runs about 80 baht.' });
flags('a price claim older than a year', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'A plate runs about 80 baht.' });
flags('an aged free-entry promise', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is free, so just walk in.' });
clean('an updatedDate resets the clock', { pubDate: '2025-01-01', updatedDate: '2026-07-20', body: 'A plate runs about 80 baht.' });
clean('a number that is not money', { pubDate: '2024-01-01', body: 'The hall seats 500 and opens at 9.' });
// 통화가 빠져 있으면 그 나라 글은 낡음 검사 자체가 걸리지 않는다 — 검사기가
// 조용한 것과 콘텐츠가 깨끗한 것을 구별할 수 없게 된다.
flags('an aged dirham price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry runs AED 50 per adult.' });
flags('an aged Egyptian pound price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry runs 700 Egyptian pounds.' });
clean('a suitcase weight is not a price', { pubDate: '2025-01-01', body: 'Keep your bag below 50 pounds.' });
flags('an aged rupee price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Tickets are ₹200 at the gate.' });
flags('an aged yuan price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'A bowl costs 元35 near the station.' });
flags('an aged lira price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Admission is ₺150.' });
flags('an aged ISO-coded price written after the number', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Expect 300 THB for the set menu.' });
// "TRY" 는 영어 동사이기도 하다. 대소문자를 구분하지 않으면 모든 맛집 글이 걸린다.
clean('the verb "try" before a number is not a price', { pubDate: '2024-01-01', body: 'Try 2 dishes and share them.' });
// 11-09: 이집트 통화가 세 검사 어디에도 없었다. 코드는 앞에 적든 뒤에 적든 잡는다.
flags('an aged EGP price after the number', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Admission is 700 EGP.' });
flags('an aged EGP price before the number', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Tickets cost EGP 700.' });
flags('an aged price in Egyptian pounds', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Budget about 700 Egyptian pounds.' });
flags('an aged price in bare pounds', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Budget about 700 pounds.' });
flags('an aged price in LE', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is LE 200 per person.' });
flags('an aged Argentine price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Budget ARS 5,000 for lunch.' });
flags('an aged Peruvian price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is S/ 20 at the gate.' });
flags('an aged price in soles', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is 20 soles at the gate.' });
flags('an aged Georgian price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is ₾10 at the gate.' });
flags('an aged Mexican price', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Tacos run 80 MXN.' });
flags('an aged Kazakh price by symbol', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is ₸2,000 at the gate.' });
flags('an aged Kazakh price by code', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is KZT 2,000 at the gate.' });
flags('an aged Kazakh price in tenge', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is 2,000 tenge at the gate.' });
flags('an aged price with the symbol after it', 'STALE-PRICE-CLAIM', { pubDate: '2025-01-01', body: 'Entry is 2,000 ₸ at the gate.' });
clean('a Kazakh athlete who won is not a price', { pubDate: '2024-01-01', body: 'The No. 2 Kazakh won gold here.' });
clean('the tenge as a currency is not a price', { pubDate: '2024-01-01', body: 'The tenge is the only currency, and 2 banks sit by the gate.' });
clean('lowercase pen and gel are not currencies', { pubDate: '2024-01-01', body: 'Bring a pen 2 days ahead and hair gel 3 times over.' });
clean('a year before LE SSERAFIM is not a price', { pubDate: '2024-01-01', body: 'The 2026 LE SSERAFIM tour stops here.' });
clean('the Madrid metro station Sol is not a sol', { pubDate: '2024-01-01', body: 'Take Line 1 Sol to the square.' });

// ── 낡은 "새로 문 열었다" 주장 ───────────────────────────────
clean('a fresh newness claim is fine', { pubDate: '2026-06-01', body: 'This newly opened cafe sits by the river.' });
flags('a newness claim older than a year', 'STALE-NEW-CLAIM', { pubDate: '2025-01-01', body: 'This newly opened cafe sits by the river.' });
flags('an aged "opened in 2024"', 'STALE-NEW-CLAIM', { pubDate: '2025-01-01', body: 'The museum opened in 2024 on the waterfront.' });
flags('an aged "brand-new"', 'STALE-NEW-CLAIM', { pubDate: '2025-01-01', body: 'A brand-new rooftop bar tops the tower.' });
// 갱신은 구글 필드만 다시 읽을 뿐 문장을 다시 읽지 않는다 — 시계를 되돌리면
// 주장이 영원히 살아남는다.
flags('an updatedDate does NOT reset the newness clock', 'STALE-NEW-CLAIM', { pubDate: '2025-01-01', updatedDate: '2026-07-20', body: 'This newly opened cafe sits by the river.' });
clean('an old post that claims nothing about newness', { pubDate: '2024-01-01', body: 'The market has traded here for decades.' });

// ── region 슬래시 (라우트를 깨뜨림) ──────────────────────────
flags('slash in region', 'SLASH', { region: 'Seoul/Gyeonggi' });

// ── 사진 판정과 공개 상태의 어긋남 ───────────────────────────
{
  const SEP = String.fromCharCode(1);
  const post = (over) => base({ f: 'cafe.md', category: 'trendy', url: 'https://x/p.jpg', ...over });
  const key = `cafe${SEP}https://x/p.jpg`;

  cases.push(['MISMATCH 판정인데 공개 중이면 잡는다', () => {
    const out = photoVerificationProblems([post()], { [key]: { verdict: 'MISMATCH', at: '2026-08-03T12:46:00Z', reasonKo: '뷰티 제품 진열' } }, { today: TODAY });
    return has(out, 'UNQUARANTINED-MISMATCH') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
  }]);
  cases.push(['MATCH 판정이면 조용하다', () => {
    const out = photoVerificationProblems([post()], { [key]: { verdict: 'MATCH', at: '2026-08-03T12:46:00Z' } }, { today: TODAY });
    return out.length === 0 ? null : `오탐: ${out.join(' | ')}`;
  }]);
  cases.push(['갓 발행된 글은 미판정이어도 조용하다', () => {
    const out = photoVerificationProblems([post({ pubDate: '2026-08-03' })], {}, { today: TODAY });
    return out.length === 0 ? null : `오탐: ${out.join(' | ')}`;
  }]);
  cases.push(['며칠 지나도 미판정이면 잡는다', () => {
    const out = photoVerificationProblems([post({ pubDate: '2026-07-24' })], {}, { today: TODAY });
    return has(out, 'UNVERIFIED-PHOTO') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
  }]);
  cases.push(['장소형이 아닌 글은 사진검증 대상이 아니다', () => {
    const out = photoVerificationProblems([post({ category: 'event', pubDate: '2026-07-01' })], {}, { today: TODAY });
    return out.length === 0 ? null : `오탐: ${out.join(' | ')}`;
  }]);
  // 2026-10-22: 픽서님이 직접 찍은 방콕 야오와랏 사진 — 고정돼 있어 밤 감사가
  // 건너뛰니 판정이 영영 안 생기고, 검사기는 "검증 안 됨"이라 경고했다.
  cases.push(['직접 찍은 사진은 미판정이어도 조용하다', () => {
    const out = photoVerificationProblems([post({ url: '/editor-photos/cafe-1.jpg', license: 'editor', pubDate: '2026-07-01' })], {}, { today: TODAY });
    return out.length === 0 ? null : `오탐: ${out.join(' | ')}`;
  }]);
  cases.push(['editor 표시만 있고 우리 사진 폴더가 아니면 여전히 잡는다', () => {
    const out = photoVerificationProblems([post({ url: 'https://x/p.jpg', license: 'editor', pubDate: '2026-07-01' })], {}, { today: TODAY });
    return has(out, 'UNVERIFIED-PHOTO') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
  }]);
  cases.push(['미판정이 많으면 총계도 함께 보고한다', () => {
    const many = Array.from({ length: 9 }, (_, i) => post({ f: `c${i}.md`, url: `https://x/${i}.jpg`, pubDate: '2026-07-01' }));
    const out = photoVerificationProblems(many, {}, { today: TODAY });
    return out.some((i) => i.includes('9건')) ? null : `총계 누락: ${out.join(' | ')}`;
  }]);
}

// ── 번역본 중복 AI 고지 (English 전용이던 게이트가 6,044개 번역을 못 보던 문제,
// 2026-09-07) ──────────────────────────────────────────────
// translate-posts.mjs 가 모델로 번역 파일을 새로 쓰기 때문에, 재번역이 오늘
// 지운 고지문을 도로 집어넣어도 postProblems() 는 en 만 걸으니 못 잡는다.
// translationDisclosureProblems 는 그 한 가지 규칙만 돈다.
cases.push(['번역본에 고지문이 있으면 잡는다', () => {
  const out = translationDisclosureProblems([{
    f: 'i18n/ko/test-post.md',
    body: '> **이 가이드는 이렇게 만들어졌습니다:** AI의 도움으로 작성했습니다. [편집 정책](/about)을 참고하세요.\n\n조용한 골목.',
  }]);
  return has(out, 'DOUBLE-DISCLOSURE') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
}]);
cases.push(['깨끗한 번역본은 조용하다', () => {
  const out = translationDisclosureProblems([{ f: 'i18n/ja/test-post.md', body: '静かな路地。' }]);
  return out.length === 0 ? null : `오탐: ${out.join(' | ')}`;
}]);

// ── parsePost: 프론트매터 읽기 ───────────────────────────────
cases.push(['parsePost skips drafts', () => {
  const raw = '---\ntitle: T\ndraft: true\ncountry: South Korea\n---\nbody';
  return parsePost('x.md', raw) === null ? null : 'draft post should not be returned';
}]);
cases.push(['parsePost reads an unquoted date without slipping to 2001', () => {
  const raw = '---\ntitle: T\ncountry: South Korea\npubDate: 2026-07-21\n---\nbody';
  const p = parsePost('x.md', raw);
  return p && p.pubDate === '2026-07-21' ? null : `pubDate read as "${p && p.pubDate}"`;
}]);
cases.push(['parsePost survives broken YAML instead of throwing', () => {
  const raw = '---\ntitle: "unclosed\n---\nbody';
  return parsePost('x.md', raw) === null ? null : 'broken frontmatter should yield null';
}]);

// ── 여러 날 행사가 하루로 저장된 경우 ────────────────────────
// US Open 이 "8월 23일–9월 13일"이라 써놓고 하루짜리로 저장돼, 구독 캘린더에
// 마지막 날만 들어갔다. 구독자는 대회 전체를 놓친다(2026-08-06).
const ev = (over) => base({ category: 'event', eventStart: '2026-09-13', eventEnd: '2026-09-13', ...over });
cases.push(['범위를 말하는데 하루로 저장되면 잡는다', () => {
  const out = run({ ...ev({ quickAnswer: 'The 2026 US Open runs August 23–September 13 at the USTA center.' }) });
  return has(out, 'EVENT-SINGLE-DAY-RANGE') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
}]);
cases.push(['같은 달 범위도 잡는다', () => {
  const out = run({ ...ev({ eventStart: '2026-08-02', eventEnd: '2026-08-02', quickAnswer: 'The festival runs August 1–2 in Songdo.' }) });
  return has(out, 'EVENT-SINGLE-DAY-RANGE') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
}]);
cases.push(['진짜 하루짜리 행사는 조용하다', () => {
  const out = run({ ...ev({ quickAnswer: 'The concert takes place on September 13 at the arena.' }) });
  return out.some((i) => i.startsWith('EVENT-SINGLE-DAY-RANGE')) ? `오탐: ${out.join(' | ')}` : null;
}]);
cases.push(['시작·종료가 다르면 검사하지 않는다', () => {
  const out = run({ ...ev({ eventStart: '2026-08-23', eventEnd: '2026-09-13', quickAnswer: 'runs August 23–September 13' }) });
  return out.some((i) => i.startsWith('EVENT-SINGLE-DAY-RANGE')) ? `오탐: ${out.join(' | ')}` : null;
}]);

// ── 껍데기 글 ──────────────────────────────────────────────
// 2026-08-05 에 수리 도구가 4,300자 글 2편을 50자·298자로 깎아놨고 12일간
// 라이브였다. 길이 하한은 postProblems 밖에 있다 — 여기 픽스처들은 일부러
// 한 문장짜리다. 사이트에서 가장 짧은 건강한 글이 3,358자.
const stub = (body) => stubBodyProblems([{ f: 'test-post.md', body }]);
cases.push(['한 문장짜리 본문을 잡는다', () => {
  const out = stub("\n## Why this show matters\n\nDef Leppard don't need\n");
  return has(out, 'STUB-BODY') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
}]);
cases.push(['정상 길이 글은 조용하다', () => {
  const out = stub('가'.repeat(10) + 'x'.repeat(STUB_BODY_FLOOR));
  return out.length ? `오탐: ${out.join(' | ')}` : null;
}]);
cases.push(['본문이 아예 없는 항목은 이 검사가 건드리지 않는다', () => {
  // 사진·frontmatter 검사가 볼 일이지 길이 검사가 볼 일이 아니다.
  const out = stubBodyProblems([{ f: 'test-post.md', body: '' }]);
  return out.length ? `오탐: ${out.join(' | ')}` : null;
}]);

// ── off-topic 히어로: 비전이 이미 MATCH 준 사진은 조용해야 한다 ──
// 2026-08-11: 툴루즈 자연사박물관 글의 히어로가 "Grand_carré_MHNT.jpg"였다.
// MHNT는 그 박물관 자신의 약어(Muséum d'Histoire Naturelle de Toulouse)라
// 토큰 대조로는 알 수 없고, 순찰은 이미 MATCH("코끼리·익룡 골격이 있는
// 자연사박물관 내부")를 기록해둔 상태였다. 그래도 매번 경고가 나오면 목록을
// 대충 넘기게 되고, 그때 진짜 경고가 묻힌다.
const SEP = String.fromCharCode(1);
const OFFTOPIC = {
  f: 'toulouse-museum-de-toulouse.md', category: 'attraction',
  title: 'Muséum de Toulouse: Travel Guide', placeName: 'Muséum de Toulouse', region: 'Toulouse',
  license: 'wikimedia', url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/x/y/Grand_carr%C3%A9_MHNT.jpg/1920px-Grand_carr%C3%A9_MHNT.jpg',
  credit: 'Photo: Didier Descouens / Wikimedia Commons (CC BY-SA 4.0)',
};
cases.push(['판정 없는 off-topic 히어로는 여전히 경고한다', () => {
  const out = run(OFFTOPIC, { verdicts: {} });
  return has(out, 'IMAGE MISMATCH') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
}]);
cases.push(['MATCH 판정이 있으면 조용하다', () => {
  const key = `toulouse-museum-de-toulouse${SEP}${OFFTOPIC.url}`;
  const out = run(OFFTOPIC, { verdicts: { [key]: { verdict: 'MATCH', reason: 'natural history museum interior' } } });
  return has(out, 'IMAGE MISMATCH') ? `오탐: ${out.join(' | ')}` : null;
}]);
// 2026-10-26: 런던 공연 글에 도시 사진 단계(9-11 픽서님 규칙)가 대영박물관
// 중정 사진을 넣었고, 금지어 "British Museum" 이 그것을 무관 사진으로 경고했다.
const CITY_HERO = {
  f: 'london-can-t-be-blue-european-tour.md', category: 'event',
  title: "can't be blue European Tour: Dates, Tickets & Venue (London)", placeName: "can't be blue", region: 'London',
  license: 'wikimedia', url: 'https://upload.wikimedia.org/wikipedia/commons/5/5a/British_Museum_Great_Court%2C_London%2C_UK_-_Diliff.jpg',
  credit: 'Photo: Diliff / Wikimedia Commons (CC BY-SA 3.0)',
};
cases.push(['행사 글의 도시 사진(파일명에 그 도시)은 무관 사진이 아니다', () => {
  const out = run(CITY_HERO, { verdicts: {} });
  return has(out, 'IMAGE MISMATCH') ? `오탐: ${out.join(' | ')}` : null;
}]);
cases.push(['장소 글이면 같은 사진이어도 여전히 경고한다', () => {
  const out = run({ ...CITY_HERO, f: 'london-some-cafe.md', category: 'restaurant', title: 'Some Cafe: London Travel Guide', placeName: 'Some Cafe' }, { verdicts: {} });
  return has(out, 'IMAGE MISMATCH') ? null : `놓침: ${out.join(' | ') || '(clean)'}`;
}]);
cases.push(['MISMATCH 판정은 침묵시키지 않는다', () => {
  const key = `toulouse-museum-de-toulouse${SEP}${OFFTOPIC.url}`;
  const out = run(OFFTOPIC, { verdicts: { [key]: { verdict: 'MISMATCH', reason: 'wrong building' } } });
  return has(out, 'IMAGE MISMATCH') ? null : `놓침: MISMATCH인데 경고가 사라졌다`;
}]);

// ── 읽을 수 없는 파일은 조용히 건너뛰지 않는다 ─────────────────
// 2026-08-31: 한 글에 `draft:` 키가 두 번 들어가 YAML 이 깨졌는데, 파서가
// 던진 예외를 catch 가 삼키고 그 파일을 건너뛰었다. 게이트는 "깨끗하다"고
// 보고했고, 40분 뒤 빌드가 죽었고, 배포가 멈춰서 그 커밋이 싣고 있던
// "잘못된 도시" 수정이 독자에게 한 명도 닿지 못했다. 잡으라고 만든 검사기가
// 돌고도 아무 말을 안 한 것이 사고의 절반이었다.
//
// parsePost 는 여전히 null 을 준다(호출부가 그걸 전제로 짜여 있다). 달라진
// 것은 그 사실이 parseFailures 에 기록돼 보고된다는 점이다.
cases.push(['깨진 프론트매터를 parseFailures 에 기록한다', () => {
  const before = parseFailures.length;
  const dup = '---\ntitle: "x"\ndraft: false\ndraft: true\n---\nbody';
  const out = parsePost('dup.md', dup);
  if (out !== null) return 'parsePost 는 계속 null 을 줘야 한다(호출부 전제)';
  if (parseFailures.length !== before + 1) return '기록되지 않았다 — 예전처럼 조용히 삼킨 것';
  const last = parseFailures[parseFailures.length - 1];
  if (!/UNPARSEABLE FRONTMATTER/.test(last)) return `머리말이 다르다: ${last}`;
  if (!/dup\.md/.test(last)) return `파일명이 없다: ${last}`;
  if (!/duplicated mapping key/.test(last)) return `원인이 없다: ${last}`;
  return null;
}]);

// 반대 방향: 멀쩡한 글은 기록되면 안 된다. 여기가 오탐이면 매 실행이
// 🚨 로 시작해 진짜 고장을 덮는다.
cases.push(['정상 글은 parseFailures 를 늘리지 않는다', () => {
  const before = parseFailures.length;
  const ok = '---\ntitle: "x"\nregion: "Seoul"\ncategory: "attraction"\n---\nbody';
  parsePost('ok.md', ok);
  return parseFailures.length === before ? null : '멀쩡한 글이 파싱 실패로 기록됐다';
}]);

// 수리기가 문장을 고치는 대신 "이 문장은 삭제되어야 한다"는 자기 메모를 본문에
// 남긴 채 발행된 실제 사례(2026-09-01 LaLaLa Festival FAQ). TOOL-SPILL 은 세 필드만
// 보고 있었고 FAQ 는 그중에 없었다.
cases.push(['수리기 메모가 FAQ 에 남으면 잡는다', () => {
  const faq = [{ q: 'When is it?', a: 'It took place August 22-23, 2026 at JIExpo. [This sentence should be deleted, as it contains only forward-looking guidance to check for information, with no concrete fact to preserve.]' }];
  const out = postProblems(base({ faq }), { today: TODAY });
  return out.some((i) => /^EDITOR-NOTE in faq/.test(i)) ? null : `못 잡았다: ${out.join(' | ')}`;
}]);

// 반대 방향: 대괄호가 있다고 다 메모가 아니다. 마크다운 링크와 인용 표기는
// 본문에 흔해서, 여기서 오탐이 나면 멀쩡한 글 수백 편이 매일 경고로 뜬다.
cases.push(['본문의 마크다운 링크·대괄호는 메모가 아니다', () => {
  const body = 'See the [official festival site](https://example.com) and the [2026 lineup]. The paragraph below removed my doubts.';
  const out = postProblems(base({ body }), { today: TODAY });
  return out.some((i) => /EDITOR-NOTE/.test(i)) ? `오탐: ${out.join(' | ')}` : null;
}]);

// 12-24: 12월 31일을 음력 섣달그믐(除夕)으로 적은 번역이 중국어 7편·한국어 11편 있었다.
cases.push(['12월 31일을 음력 섣달그믐으로 적은 번역만 잡는다', () => {
  const english = { 'bell.md': "New Year's Eve, December 31", 'fair.md': 'The Lunar New Year fair' };
  const out = translationEveProblems([
    { f: 'i18n/zh/bell.md', raw: '除夕夜敲钟' }, { f: 'i18n/ko/bell.md', raw: '섣달그믐 밤 타종' },
    { f: 'i18n/zh/fair.md', raw: '除夕夜花市' }, { f: 'i18n/ko/fair.md', raw: '섣달그믐 꽃시장' },
    { f: 'i18n/ja/bell.md', raw: '大晦日の夜' }, { f: 'i18n/zh/fixed.md', raw: '跨年夜敲钟' },
  ], (name) => english[name] ?? '');
  const got = out.map((s) => s.split(' ')[1]).join(',');
  return got === 'i18n/zh/bell.md,i18n/ko/bell.md' ? null : `다르게 잡았다: ${got || '(없음)'}`;
}]);

let fail = 0;
for (const [name, fn] of cases) {
  let err;
  try { err = fn(); } catch (e) { err = `threw: ${e.message}`; }
  console.log(`${err ? 'FAIL' : 'PASS'}  ${name}${err ? ' — ' + err : ''}`);
  if (err) fail++;
}
console.log(`\n${cases.length - fail}/${cases.length} passed`);
process.exit(fail ? 1 : 0);
