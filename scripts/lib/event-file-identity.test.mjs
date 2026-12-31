// 이벤트 히어로 파일명 신원 검사 — 양방향 회귀 테스트.
// 2026-08-22: 장소(venue) 검색이 찾아온 12편 전부가 "다른 출연자"로 버려졌다
// ("remote view", "exterior", "aerial view"가 출연자 이름으로 읽혔다). 반대로
// 진짜 다른 출연자("Mayday … Concert", "Cirque du Soleil")는 계속 막혀야 한다.
//   node scripts/lib/event-file-identity.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foreignInFilename, geoTokens, spelledOutInitials, titleWordsInFile, fileSpellsEventName, fileIdentifiesEvent, isPerformerPhoto } from './event-file-identity.mjs';
import { tokens, keyToken, isCommonAnchor } from './commons.mjs';
import { readFileSync } from 'node:fs';
import { eventProperName } from '../../src/lib/eventName.mjs';

const U = (f) => `https://upload.wikimedia.org/wikipedia/commons/a/b/${encodeURIComponent(f)}`;
const known = (...parts) => new Set(parts.flatMap((p) => tokens(p)));

// 실제 판정 한 번: 제목에서 앵커를 뽑고, 진짜 세계 지명 집합을 쓰고, act 경로로
// 묻는다 — 앵커 검색이 물어온 파일이 지나는 바로 그 경로다.
const WORLD = JSON.parse(readFileSync('data/countries.json', 'utf8'));
const REAL_GEO = geoTokens({
  regions: (WORLD.countries || []).flatMap((c) => c.regions || []),
  countries: (WORLD.countries || []).map((c) => c.name),
});
const actVerdict = (title, region, country, file) => foreignInFilename(U(file), {
  known: known(title, region, country),
  anchor: keyToken(title, `${region} ${country}`),
  via: 'act',
  geo: REAL_GEO,
  name: eventProperName(title),
});

test('venue finds: scene words are not another act', () => {
  const k = known('PLK Stade de France Concerts', 'Paris', 'France', 'Stade de France');
  assert.equal(foreignInFilename(U('Remote_view_of_Stade_de_France_(49445778188).jpg'), { known: k, via: 'venue' }), '');
  const k2 = known('EDC Korea', 'Incheon', 'South Korea', 'INSPIRE Entertainment Resort');
  assert.equal(foreignInFilename(U('3840px-Inspire_Entertainment_Resort_Exterior.jpg'), { known: k2, via: 'venue' }), '');
  const k3 = known('Formula 1 United States Grand Prix', 'Austin', 'United States', 'Circuit of the Americas');
  assert.equal(foreignInFilename(U('3840px-Circuit_of_the_Americas_aerial_view_from_WN4430.jpg'), { known: k3, via: 'venue' }), '');
  const k4 = known('Vietnamese Super Cup', 'Hanoi', 'Vietnam', 'Hàng Đẫy Stadium');
  assert.equal(foreignInFilename(U('Hang_Day.jpg'), { known: k4, via: 'venue' }), '');
});

test('venue finds: another act at the venue is still refused', () => {
  const k = known('Official HIGE DANDism Asia Tour', 'Taipei', 'Taiwan', 'Taipei Dome');
  assert.notEqual(foreignInFilename(U('3840px-Mayday_Taipei_Dome_Concert.jpg'), { known: k, via: 'venue' }), '');
  const k2 = known('PLK Stade de France Concerts', 'Paris', 'France', 'Stade de France');
  assert.notEqual(foreignInFilename(U('Central_Tour_Indochine_Paris_Stade_de_France.jpg'), { known: k2, via: 'venue' }), '');
  const k3 = known('Formula 1 United States Grand Prix', 'Austin', 'United States', 'Circuit of the Americas');
  assert.notEqual(foreignInFilename(U('Cirque_du_Soleil_at_Circuit_of_the_Americas_2015.jpg'), { known: k3, via: 'venue' }), '');
});

test('phrase finds: the event name itself passes, a sibling event does not', () => {
  const k = known('Hue Festival 2026 - Autumn Festival', 'Hue', 'Vietnam');
  assert.equal(foreignInFilename(U('Festival_Huế.jpg'), { known: k, via: 'phrase' }), '');
  const k2 = known('Asian Games 2026', 'Nagoya', 'Japan');
  assert.notEqual(foreignInFilename(U('3840px-Penutupan_Para_Asian_Games_2018.jpg'), { known: k2, via: 'phrase' }), '');
  // A past host city is WHERE, not WHO — but only with the geo set, and only
  // for phrase/venue finds.
  const geo = geoTokens({ regions: ['Hangzhou', 'Nagoya'], countries: ['China', 'Japan'] });
  assert.equal(foreignInFilename(U('Hangzhou_2022_Asian_Games_opening.jpg'), { known: k2, via: 'phrase', geo }), '');
  assert.notEqual(foreignInFilename(U('Hangzhou_2022_Asian_Games_opening.jpg'), { known: k2, via: 'phrase' }), '');
  assert.notEqual(foreignInFilename(U('Hangzhou_2022_Asian_Games_opening.jpg'), { known: k2, anchor: '', geo }), '');
});

test('act finds keep the strict rule (the Post Malone / F1 Rocks case)', () => {
  const k = known('Post Malone – BIG ASS World Tour', 'Singapore', 'Singapore');
  assert.notEqual(foreignInFilename(U('F1_Rocks_Singapore.jpg'), { known: k, anchor: 'malone' }), '');
  assert.equal(foreignInFilename(U('Post_Malone_at_Rolling_Loud_2019.jpg'), { known: k, anchor: 'malone' }), '');
  const k2 = known('F✦FOREVER Tour', 'Seoul', 'South Korea');
  assert.notEqual(foreignInFilename(U('After_Forever_Circo_Voador.jpg'), { known: k2, anchor: 'forever' }), '');
});

// 2026-08-30: 파일 이름이 행사의 이름 전체를 그대로 담고 있는데도 거절됐다.
// Commons의 "Face Piercing Phuket Vegetarian Festival NN.jpg" 약 35장(4912x3264,
// CC BY)이 전부 "다른 출연자(face piercing)"로 버려졌다 — phrase/venue 분기가
// 앵커 포함 규칙보다 먼저 return 해버리기 때문. 반대 방향("Penutupan Para Asian
// Games" = 형제 행사, "Vegetarian Festival Kuala Lumpur" = 다른 도시의 같은 축제)은
// 계속 막혀야 한다. 느슨해진 신원 검사는 남의 사진을 히어로로 올린다.
test('phrase/venue finds: a file that names the whole event tolerates scene leftovers', () => {
  const k = known('Phuket Vegetarian Festival', 'Phuket', 'Thailand');
  const name = 'Phuket Vegetarian Festival';
  const geo = geoTokens({ regions: ['Phuket'], countries: ['Thailand'] });
  for (const via of ['phrase', 'venue']) {
    assert.equal(
      foreignInFilename(U('Face_Piercing_Phuket_Vegetarian_Festival_12.jpg'), { known: k, via, name, geo }), '',
      `${via}: the filename carries the event's whole name`);
  }
  // 연도가 이름 사이에 끼어도 같은 파일이다.
  assert.equal(foreignInFilename(U('Phuket_2015_Vegetarian_Festival_procession.jpg'), { known: k, via: 'phrase', name, geo }), '');
});

test('name containment does not excuse a sibling event or another city', () => {
  // "Asian Games"는 전부 불용어라 형제 행사("Para Asian Games")가 이름을 통째로
  // 품는다 — 이름 포함만으로는 신원이 되지 않는 경우.
  const k = known('Asian Games 2026', 'Nagoya', 'Japan');
  assert.notEqual(
    foreignInFilename(U('3840px-Penutupan_Para_Asian_Games_2018.jpg'), { known: k, via: 'phrase', name: 'Asian Games 2026' }), '');
  // 같은 축제라도 도시가 다르면 다른 행사다 — 이름의 일부만 들어 있다.
  const k2 = known('Phuket Vegetarian Festival', 'Phuket', 'Thailand');
  assert.notEqual(
    foreignInFilename(U('Vegetarian_Festival_Kuala_Lumpur_dragon_dance.jpg'), { known: k2, via: 'phrase', name: 'Phuket Vegetarian Festival' }), '');
});

test('name containment does not reopen the documented venue refusals', () => {
  const k = known('Official HIGE DANDism Asia Tour', 'Taipei', 'Taiwan', 'Taipei Dome');
  assert.notEqual(foreignInFilename(U('3840px-Mayday_Taipei_Dome_Concert.jpg'), { known: k, via: 'venue', name: 'Official HIGE DANDism Asia Tour' }), '');
  const k2 = known('PLK Stade de France Concerts', 'Paris', 'France', 'Stade de France');
  assert.notEqual(foreignInFilename(U('Central_Tour_Indochine_Paris_Stade_de_France.jpg'), { known: k2, via: 'venue', name: 'PLK Stade de France Concerts' }), '');
  const k3 = known('Formula 1 United States Grand Prix', 'Austin', 'United States', 'Circuit of the Americas');
  assert.notEqual(foreignInFilename(U('Cirque_du_Soleil_at_Circuit_of_the_Americas_2015.jpg'), { known: k3, via: 'venue', name: 'Formula 1 United States Grand Prix' }), '');
  // 이름이 한 단어뿐이면 포함 규칙은 켜지지 않는다 — 앵커 한 토큰 통과와 같아진다.
  const k4 = known('F✦FOREVER Tour', 'Seoul', 'South Korea');
  assert.notEqual(foreignInFilename(U('After_Forever_Circo_Voador.jpg'), { known: k4, via: 'phrase', name: 'FOREVER' }), '');
});

// 2026-08-30: 하이픈이 든 앵커는 파일 이름과 영원히 만나지 못했다.
// keyToken은 "U-Know … Yunho"의 앵커를 "u-know"로 통째로 남긴다 — 의미 없는
// "know"로 떨어지지 않게. 그런데 fileTokens는 tokens()를 거치고, tokens()는
// 하이픈을 공백으로 바꾼다 → 파일 토큰에는 하이픈이 든 토큰이 존재할 수 없고,
// ft.includes(anchor)는 하이픈 앵커에 대해 상시 false. 정작 그 출연자를 찍은
// 사진이 "다른 출연자"로 거절된다(오늘 기준 이벤트 1편, 조용하고 영구적).
// 반대 방향이 이 수정의 안전선이다: 짧은 조각("u")을 그냥 버리고 "know"만
// 보면, Commons가 실제로 물어오는 "Do you know? - DPLA" 스캔 도서 페이지가
// 그대로 통과한다.
test('a hyphenated anchor still meets the file that names the act', () => {
  const title = 'U-KNOW Project 26';
  const anchor = keyToken(title, 'Ho Chi Minh City Vietnam');
  assert.equal(anchor, 'u-know', 'keyToken은 하이픈 선두 단어를 통째로 남긴다');
  const k = known(title, 'Ho Chi Minh City', 'Vietnam');
  assert.equal(foreignInFilename(U('U-Know_Yunho_at_SMTOWN_LIVE_2023.jpg'), { known: k, anchor }), '');
  // 하이픈을 밑줄/공백으로 적어도 같은 이름이다(위키미디어는 공백을 _ 로 쓴다).
  assert.equal(foreignInFilename(U('U_Know_Yunho_2019.jpg'), { known: k, anchor }), '');
  // 조각을 흘리면 안 되는 쪽.
  assert.notEqual(foreignInFilename(U('Do_you_know_-_DPLA_-_5f3a9c1.jpg'), { known: k, anchor }), '');
  assert.notEqual(foreignInFilename(U('Knowledge_is_power_mural_Bangkok.jpg'), { known: k, anchor }), '');
});

test('the hyphen escape does not reopen the documented refusals', () => {
  const k = known('Post Malone – BIG ASS World Tour', 'Singapore', 'Singapore');
  assert.notEqual(foreignInFilename(U('F1_Rocks_Singapore.jpg'), { known: k, anchor: 'malone' }), '');
  const k2 = known('F✦FOREVER Tour', 'Seoul', 'South Korea');
  assert.notEqual(foreignInFilename(U('After_Forever_Circo_Voador.jpg'), { known: k2, anchor: 'forever' }), '');
  const k3 = known('Asian Games 2026', 'Nagoya', 'Japan');
  assert.notEqual(foreignInFilename(U('3840px-Penutupan_Para_Asian_Games_2018.jpg'), { known: k3, via: 'phrase' }), '');
});

// 2026-09-10 픽서님: 정기적으로 열리는 행사는 예전 회차 사진이 반드시 있으니 그걸 쓰자.
// 실제로 있었다 — MEFCC 는 2023년 아부다비 회차 군중 사진이 커먼즈 첫 결과인데,
// 우리 검색은 풀네임("Middle East Film & Comic Con")의 앵커 "middle" 로 들어가
// 중동 위성사진·공군 비행·중간자공격 다이어그램 24장을 판정하고 사진 없이 남았다.
// 제목이 괄호로 선언한 약어는 우리가 쓴 이름이므로 신원으로 인정한다.
test('약어로 찾은 파일은 약어가 파일명에 있으면 신원 확인', () => {
  const k = known('Middle East Film & Comic Con (MEFCC) 2026', 'Abu Dhabi', 'United Arab Emirates');
  const o = { known: k, via: 'acronym', acronym: 'MEFCC', name: 'Middle East Film & Comic' };
  assert.equal(foreignInFilename(U('MEFCC AUH 2023 - Crowd Shot.jpg'), o), '');
  assert.equal(foreignInFilename(U('MEFCC AUH 2023 - Meet the Stars.jpg'), o), '');
  const kb = known('Busan International Film Festival (BIFF)', 'Busan', 'South Korea');
  const ob = { known: kb, via: 'acronym', acronym: 'BIFF', name: 'Busan International Film Festival' };
  assert.equal(foreignInFilename(U('Busan Cinema Center BIFF 2023.jpg'), ob), '');
});

// 역방향. 약어 검색이 물어왔다는 사실만으로는 아무것도 증명하지 못한다 —
// 파일명에 약어가 실제로 있어야 하고, 다른 영화제는 계속 막혀야 한다.
test('약어가 파일명에 없으면 계속 거부한다', () => {
  const k = known('Middle East Film & Comic Con (MEFCC) 2026', 'Abu Dhabi', 'United Arab Emirates');
  const o = { known: k, via: 'acronym', acronym: 'MEFCC', name: 'Middle East Film & Comic' };
  assert.notEqual(foreignInFilename(U('Rawdah Mohamed at some gala.jpg'), o), '');
  const kb = known('Busan International Film Festival (BIFF)', 'Busan', 'South Korea');
  const ob = { known: kb, via: 'acronym', acronym: 'BIFF', name: 'Busan International Film Festival' };
  assert.notEqual(foreignInFilename(U('Tokyo International Film Festival 2019.jpg'), ob), '');
});

// 약어가 파일명에 없어도, 행사 이름이 통째로 순서대로 들어 있으면 그 행사다.
// "IU for Broker open talk at Busan International Film Festival" 이 그것인데,
// 이름 네 단어가 전부 불용어·지명이라 신원 단어 규칙에 걸려 거부됐다. 네 단어
// 연속이면 그 자체로 충분히 특정된다 — 두 단어짜리(Asian Games)는 계속 규칙 적용.
test('약어 검색: 이름이 통째로 들어간 파일은 통과, 다른 도시 영화제는 거부', () => {
  const geo = geoTokens({ regions: ['Busan', 'Tokyo'], countries: ['South Korea', 'Japan'] });
  const kb = known('Busan International Film Festival (BIFF)', 'Busan', 'South Korea');
  const ob = { known: kb, via: 'acronym', acronym: 'BIFF', name: 'Busan International Film Festival', geo };
  assert.equal(foreignInFilename(U('IU for "Broker" open talk at Busan International Film Festival.jpg'), ob), '');
  // 같은 단어 세 개를 공유하지만 다른 영화제다. 지명 하나가 남으면 거부한다.
  assert.notEqual(foreignInFilename(U('Tokyo International Film Festival 2019.jpg'), ob), '');
});

// 짧은 이름의 형제 행사 방어는 그대로여야 한다(2026-08-22 에 세운 규칙).
test('네 단어 완화가 Para Asian Games 를 다시 열지 않는다', () => {
  const ka = known('Asian Games 2026', 'Nagoya', 'Japan');
  const geo = geoTokens({ regions: ['Nagoya', 'Hangzhou'], countries: ['Japan'] });
  assert.notEqual(foreignInFilename(U('3840px-Penutupan Para Asian Games 2018.jpg'), { known: ka, via: 'phrase', name: 'Asian Games', geo }), '');
});


// 2026-09-11 픽서님: 앵커 단어 문제도 고쳐라.
// 앵커는 제목에서 고른 단어 하나이고, 한 단어는 신원이 아니었다. 손으로 적은
// COMMON_ANCHOR 목록에 빠진 평범한 단어가 그대로 신원 대접을 받았다:
//   "quick" → 영국 포병대, "one" → 컨테이너선, "surprises" → 에미레이트 여객기.
// 이제 isCommonAnchor 가 우리 글에서 그 단어가 소문자로 쓰이는지를 보고 판단하고
// (scripts/build-common-words.mjs), 그것과 별개로 파일명의 나머지 단어가 다른
// 것을 가리키면 거부한다. 양방향 둘 다 이 파일이 지킨다.
test('앵커가 평범한 단어면 한 단어만으로 통과시키지 않는다', () => {
  const bad = [
    ['Quick Style India Tour 2026: What to Know (Chandigarh)', 'Chandigarh', 'India',
     'Shoeburyness Quick Fire Battery.jpg'],
    ['One Universe Festival 2026: What to Know (Incheon)', 'Incheon', 'South Korea',
     'Tollerort (COSCO Shipping Universe - One Recognition - Elbskipper).jpg'],
    ['Dubai Summer Surprises (DSS) 2026: What to Know (Dubai)', 'Dubai', 'United Arab Emirates',
     'A6-EMO B777-31H Emirates(Summer Surprises) MAN 15FEB03.jpg'],
    ['Grand Mint Festival 2026: Dates, Tickets & Venue (Seoul)', 'Seoul', 'South Korea',
     'Shillings of John II Casimir Vasa, minted in the Vilnius Mint in the middle of the 17th century.jpg'],
    ['Indonesia Comic Con 2026: Dates, Tickets & Venue (Tangerang)', 'Tangerang', 'Indonesia',
     'Cosplayers @ Comic Con Chile 2026.jpg'],
    ['World Athletics Continental Tour Silver Meet (Indian Open): What to Know (Bhubaneswar)', 'Bhubaneswar', 'India',
     'Nadezhda Dubovitskaya at 2022 Belgrade World Athletics Indoor Championships.jpg'],
    // 앵커가 이름이어도(ultra) 파일명 나머지가 통째로 다른 행사면 거부한다.
    ['Ultra Japan 2026: Dates, Tickets & Venue (Tokyo)', 'Tokyo', 'Japan',
     'Lokyii in Drive In Ultra LOVFINITY Vivienne Tam x Leon Lai Fashion Concert 20221218.jpg'],
  ];
  for (const [title, region, country, file] of bad) {
    assert.notEqual(actVerdict(title, region, country, file), '', `통과하면 안 됨: ${file}`);
  }
});

test('진짜 그 출연자·그 행사의 사진은 계속 통과한다', () => {
  const good = [
    ['The Weeknd – Hyundai Card Super Concert 28: Dates, Tickets & Venue (Goyang)', 'Goyang', 'South Korea',
     'The Weeknd at Bumbershoot 2015 (21367628469).jpg'],
    ['Evanescence Madrid 2026: Dates, Tickets & Venue (Madrid)', 'Madrid', 'Spain',
     'Evanescence at concert in San Petersburg.jpg'],
    ['Post Malone – BIG ASS World Tour: What to Know (Singapore)', 'Singapore', 'Singapore',
     'Post Malone at Rolling Loud 2019.jpg'],
    // 이름 전체가 순서대로 들어 있으면 앵커가 평범한 단어("miss")여도 그 행사다.
    ['Miss World 2026: Dates, Host Cities & Tickets (Vietnam)', 'Hanoi', 'Vietnam',
     'Camille Munro at Miss World 2013 Talent Competition.jpg'],
    ['Akbank Jazz Festival: Dates, Tickets & Venue (Istanbul)', 'Istanbul', 'Turkey',
     'Akbank Caz Festivali Kolaj.jpg'],
  ];
  for (const [title, region, country, file] of good) {
    assert.equal(actVerdict(title, region, country, file), '', `거부하면 안 됨: ${file}`);
  }
});

// 2026-10-06 (픽서님 "몇번이나 말했잖아"): 가수·밴드 글은 그 가수의 어떤 사진이든
// 된다(09-07 결정). 그런데 파일명 검사는 공연자 이름을 몰라 제목 첫 단어 하나만 봤고,
// "Guns N' Roses at PreZero Gliwice" 를 "다른 공연"으로 버렸다.
test('a file that names the performer in full is that act, wherever it was shot', async () => {
  const { fileNamesPerformer } = await import('./event-file-identity.mjs');
  const withPerformer = (title, region, country, performer, file) => foreignInFilename(U(file), {
    known: known(title, region, country), anchor: keyToken(title, `${region} ${country}`),
    via: 'act', geo: REAL_GEO, name: eventProperName(title), performer,
  });
  const gnr = ["Guns N' Roses India Tour: Dates, Tickets & Venue (Bengaluru)", 'Bengaluru', 'India', "Guns N' Roses"];
  // 고치기 전엔 거부됐다 — 공연자 이름 없이는 지금도 거부(같은 판정의 다른 절반)
  assert.notEqual(actVerdict(gnr[0], gnr[1], gnr[2], "Guns N' Roses at PreZero Gliwice 2025 (12).jpg"), '');
  for (const f of ["Guns N' Roses at PreZero Gliwice 2025 (12).jpg", "Guns N' Roses in Porto Alegre 2022.jpg", 'Guns and Roses live Tokyo 1992.jpg']) {
    assert.equal(withPerformer(...gnr, f), '', f);
  }
  assert.equal(withPerformer('Jason Mraz Bangkok 2026: Dates (Bangkok)', 'Bangkok', 'Thailand', 'Jason Mraz', 'Jason Mraz Melbourne 2009 03.jpg'), '');
  // 다른 사람은 여전히 막힌다: 이름 일부만 있는 파일, 흔한 이름 하나
  assert.notEqual(withPerformer(...gnr, 'Roses in the Gliwice park.jpg'), '');
  assert.notEqual(withPerformer('Khalid Concert (Goyang)', 'Goyang', 'South Korea', 'Khalid', 'State Minister Khalid Mahmud Chowdhury at Shilpakala Academy Dhaka.jpg'), '');
  // 장소 검사 면제용 판정: 한 단어는 흔하지 않은 이름일 때만
  assert.equal(fileNamesPerformer(U('BABYMONSTER in Seattle.jpg'), 'BABYMONSTER'), true);
  assert.equal(fileNamesPerformer(U('Avenged Sevenfold - Paris 2023 (4).jpg'), 'Avenged Sevenfold'), true);
  assert.equal(fileNamesPerformer(U('Old football in Jakarta.jpg'), 'Avenged Sevenfold'), false);
});

// 2026-10-06: 장소에 묶인 행사(마라톤·컵·축제)는 예전 회차는 되지만, 다른 나라의
// 같은 종류 행사는 다른 행사다. 비전은 "행사 종류"만 봐서 다 통과시켰다.
test('a place-bound event refuses the same kind of event in another country, and another kind', () => {
  const v = (title, region, country, file, via = 'act') => foreignInFilename(U(file), {
    known: known(title.split(':')[0], region, country), anchor: keyToken(title.split(':')[0], `${region} ${country}`),
    via, geo: REAL_GEO, name: eventProperName(title.split(':')[0]), country, region,
  });
  const wrong = [
    ['Florence Marathon: Dates', 'Florence', 'Italy', '2016_London_Marathon_IMGP1634_(27323159926).jpg'],
    ['Kuala Lumpur Standard Chartered Marathon: Dates', 'Kuala Lumpur', 'Malaysia', 'Singapore_Standard_Chartered_Marathon_2013.jpg'],
    ['Rugby League World Cup 2026 Final: Dates', 'Brisbane', 'Australia', 'England_wheelchair_rugby_league_team_celebrating_at_Old_Trafford.jpg'],
    ['Festival Gendang Sarawak (FGS) 2026: Dates', 'Kuching', 'Malaysia', 'Gendang_Minangkabau_Indonesia.jpg'],
    ['ULTRA Taiwan 2026: Dates', 'Taipei', 'Taiwan', 'Wei_Jiahong_@_2023_Taipei_Ultra_Marathon.jpg'],
  ];
  for (const c of wrong) assert.notEqual(v(...c), '', c[3]);
  const right = [
    ['Melbourne Cup: Dates', 'Melbourne', 'Australia', '2013_Melbourne_Cup_(10705853945).jpg'],
    ['Sitges Film Festival: Dates', 'Sitges', 'Spain', 'Peter_Brunner_at_the_Sitges_Film_Festival,_2021.jpg'],
    ['China Open Tennis: Dates', 'Beijing', 'China', 'South_entrance_of_National_Tennis_Center_during_2024_China_Open_(20241005).jpg'],
    // 투어 가수는 다른 도시가 정상 — 공연자 표시가 없어도
    ['Evanescence Madrid 2026: Dates', 'Madrid', 'Spain', 'Evanescence at concert in San Petersburg.jpg'],
  ];
  for (const c of right) assert.equal(v(...c), '', c[3]);
});

// Codex 10-06: 이름 앞에 붙은 고정 지명(부산·항저우) 대신 다른 도시가 있으면 다른 행사,
// 개최지가 바뀌는 대회의 예전 회차와 도시 표기 없는 예전 회차는 그대로 통과.
test('a name that leads with its city refuses another city; travelling events and city-less past editions pass', async () => {
  const { fileNamesPerformer } = await import('./event-file-identity.mjs');
  const v = (title, region, country, file, via = 'act') => foreignInFilename(U(file), {
    known: known(title, region, country), anchor: keyToken(title, `${region} ${country}`),
    via, geo: REAL_GEO, name: eventProperName(title), country, region,
  });
  assert.notEqual(v('Busan International Film Festival (BIFF)', 'Busan', 'South Korea', 'Tokyo International Film Festival 2019.jpg', 'phrase'), '');
  assert.notEqual(v('Hangzhou Marathon', 'Hangzhou', 'China', 'Beijing Marathon 2019.jpg'), '');
  assert.equal(v('Busan International Film Festival (BIFF)', 'Busan', 'South Korea', 'IU for Broker open talk at Busan International Film Festival.jpg', 'phrase'), '');
  assert.equal(v('Rugby League World Cup 2026 Final', 'Brisbane', 'Australia', 'Rugby League World Cup 2013 London.jpg'), '');
  assert.equal(v('Incheon Pentaport Rock Festival 2026', 'Incheon', 'South Korea', '2015 Pentaport Rock Festival.jpg'), '');
  assert.equal(v('PGL Major Singapore 2026', 'Singapore', 'Singapore', 'PGL CS2 Major Copenhagen 2024 stage - 02.jpg'), '');
  // 3글자 대문자 가수 이름(BTS)도 가수 이름으로 인정 — 다른 도시 공연 사진 허용
  assert.equal(fileNamesPerformer(U('BTS_in_Seoul_2019.jpg'), 'BTS'), true);
  assert.equal(fileNamesPerformer(U('Bts_logo_wall.jpg'), 'bts'), false);
});

// 2026-10-09: a view of the event's own city or venue is the third tier, not
// another event's photo — and another act's or another race's photo still is.
test('fileShowsPlace: 도시·행사장 풍경은 통과, 다른 행사·사람 사진은 아니다', async () => {
  const { fileShowsPlace } = await import('./event-file-identity.mjs');
  const C = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/';
  assert.ok(fileShowsPlace(C + 'Bangkok_skytrain_sunset.jpg', { region: 'Bangkok' }));
  assert.ok(fileShowsPlace(C + 'Uber_Arena_Berlin_2024.jpg', { region: 'Berlin', venue: 'Uber Arena' }));
  assert.ok(fileShowsPlace(C + 'HK_AsiaWorld-Expo_2007.jpg', { region: 'Hong Kong', venue: 'AsiaWorld-Expo' }));
  assert.equal(fileShowsPlace(C + 'Oasis_Live_Forever_Concert_In_Taipei.jpg', { region: 'Nonthaburi' }), false);
  assert.equal(fileShowsPlace(C + 'Santander_La_Mezza_di_Torino_2017.jpg', { region: 'Torino' }), false, 'a file that names an event is that event');
  assert.equal(fileShowsPlace(C + 'JAY_(ENHYPEN)_220624.jpg', { region: 'London', venue: 'OVO Arena Wembley' }), false);
  assert.equal(fileShowsPlace(C + 'Vladimir_leonov_motogp.jpg', { region: 'Motegi', venue: 'Mobility Resort Motegi' }), false);
  assert.equal(fileShowsPlace(C + 'Some_Arena_2019.jpg', { region: 'Seoul', venue: 'KSPO Arena' }), false, 'a generic venue word alone is not the venue');
  // 도시의 현지 표기도 그 도시다
  assert.ok(fileShowsPlace(C + 'Köln_bei_Nacht.jpg', { region: 'Cologne' }));
  assert.equal(fileShowsPlace(C + 'Köln_bei_Nacht.jpg', { region: 'Munich' }), false);
});

// ── 2026-11-08 밤 순찰과 낮 심사의 줄다리기 (10-28~11-07, 10편 56회) ──
// 순찰은 "평범한 앵커 + 잔여 1단어"를 통과시켜 다른 밴드를 붙였고, 심사는 약어·외래
// 지명·회차를 몰라 맞는 옛 회차를 뗐다. 양쪽을 각자 고치되 심사의 2단어 규칙을 순찰에
// 복사하지 않는다(그러면 맞는 옛 회차를 순찰이 영영 못 고른다).
const patrol = (title, region, country, file) => {
  const name = title.split(':')[0].trim();
  return foreignInFilename(U(file), {
    known: new Set([...known(name, region, country), ...spelledOutInitials(name)]),
    anchor: keyToken(name, `${region} ${country}`), via: 'act', geo: REAL_GEO,
    name: eventProperName(name), country, region,
  });
};
const LIMA = ['Sound Music Fest: Golden Years Edition: Dates, Tickets & Venue (Lima)', 'Lima', 'Peru'];

test('순찰: 평범한 앵커 앞에 붙은 단어는 그 단어의 주인이다', () => {
  for (const f of ['Atlas_Sound_in_concert_(23685654815).jpg', 'Primavera_Sound_L.A._(52514076139).jpg', 'The_Warning_at_Sound_of_Music_2022-5.jpg']) {
    assert.notEqual(patrol(...LIMA, f), '', f);
  }
  assert.notEqual(patrol('Young Posse Pilot3 World Tour Barcelona', 'Barcelona', 'Spain', 'Brett_Young_in_concert_2015.jpg'), '');
  assert.notEqual(patrol('The Cluster 2026', 'Funes', 'Argentina', 'Beehive_Cluster_October_17_2026.jpg'), '', '연도는 뒷받침이 아니다');
});

test('순찰: 맞는 사진은 2단어 규칙 없이 계속 통과한다', () => {
  const good = [
    // 앵커가 앞이고 뒤에 한 단어 — 이 규칙의 원래 대상
    ['Hong Kong Snooker Master Cup 2026', 'Hong Kong', 'Hong Kong', 'Snooker_on_a_snooker_table.jpg'],
    // 앵커 앞에 단어가 있어도 행사 이름·도시의 다른 단어가 함께 있다
    ['Asia Artist Awards (AAA) 2026', 'Kaohsiung', 'Taiwan', 'YoonA_at_Asia_Artist_Awards_on_November_26,_2019.jpg'],
    ['Rhythm and Vines', 'Gisborne', 'New Zealand', 'Festival-goers_at_the_main_stage_of_Rhythm_&_Vines,_2018.jpg'],
    ['Jakarta International Marathon (BTN Jakarta Marathon)', 'Jakarta', 'Indonesia', 'Peserta_Jakarta_International_Marathon_2024.jpg'],
    // 현지 표기·제목이 풀어 쓴 약어·지난 회차 — 심사의 2단어로는 떨어지던 것들
    ['Cologne Marathon (Carnival Marathon)', 'Cologne', 'Germany', 'Köln_Marathon_2015-10-04_00365_(22430352551).jpg'],
    ['ROUND Festival (ASEAN-Korea Music Festival)', 'Incheon', 'South Korea', 'AKMF_Round_in_Busan_in_2024.jpg'],
    ['113th Grey Cup', 'Calgary', 'Canada', '111th_Grey_Cup,_Trophy.jpg'],
  ];
  for (const c of good) assert.equal(patrol(...c), '', c[3]);
});

test('순찰의 오픈버스 티어는 측정된 흔한 단어 판정을 쓴다', () => {
  const src = readFileSync('scripts/backfill-photos-alt.mjs', 'utf8');
  assert.doesNotMatch(src, /COMMON_ANCHOR\.test\(anchor\)/);
  assert.match(src, /!isCommonAnchor\(anchor\)/);
  assert.equal(isCommonAnchor('sound'), true, '리마의 앵커');
  assert.equal(isCommonAnchor('coldplay'), false);
});

test('심사: 맞는 옛 회차는 이름이 달라 보여도 두 단어다', () => {
  const two = (title, file, region = '') => titleWordsInFile(title, U(file), { region }).length;
  assert.equal(two('Cologne Marathon (Carnival Marathon): Dates, Tickets & Venue (Cologne)', 'Köln_Marathon_2017-10-01_00015_(37501340381).jpg'), 2, '외래 지명');
  assert.equal(two('Nuremberg Christkindlesmarkt: What to Know (Nuremberg)', 'Christkindlesmarkt_Nuernberg.jpg'), 2, '독일어 ASCII 표기');
  assert.equal(two('ROUND Festival (ASEAN-Korea Music Festival): Dates, Tickets & Venue (Incheon)', 'AKMF_Round_Festival_Stage.jpg'), 2, '풀어 쓴 이름의 약어');
  assert.equal(two('ATP Finals: Dates, Tickets & Venue (London)', 'Doubles_at_the_ATP_Finals_(49070105758).jpg'), 2, '세 글자 대문자 약어');
  assert.equal(two('113th Grey Cup: Dates, Tickets & Venue (Calgary)', '111th_Grey_Cup,_Trophy.jpg'), 2, '다른 회차');
  assert.equal(two('11th Da Lat Flower Festival: What to Know (Da Lat)', 'Da_Lat_Flower_Festival_2012_1.JPG', 'Da Lat'), 2, '짧은 단어로 된 도시');
});

test('심사: 다른 행사는 넓혀도 계속 걸린다', () => {
  const ok = (title, file, extra = {}) => fileIdentifiesEvent(U(file), { title, ...extra }, REAL_GEO);
  const lima = LIMA[0];
  for (const f of ['Atlas_Sound_in_concert_(23685658515).jpg', 'Primavera_Sound_L.A._(52514076139).jpg', 'The_Warning_at_Sound_of_Music_2022-5.jpg']) {
    assert.equal(ok(lima, f, { region: 'Lima' }), false, f);
  }
  assert.equal(ok('República Folklore: Dates (Buenos Aires)', 'Festival_de_las_Flores_2024._Jarabacoa,_República_Dominicana.jpg', { region: 'Buenos Aires' }), false, '단어 하나');
  assert.equal(ok('Ironman 70.3 Turkey: Dates (Belek)', 'Bart_Aernouts_Ironman_70.3_Austria_2012.jpg', { region: 'Belek' }), false, '같은 브랜드 다른 대회');
  assert.equal(ok('BWF World Tour Finals: Dates (Hangzhou)', 'TOTAL_BWF_World_Champs_2015_Day_2_Lu_Kai.jpg', { region: 'Hangzhou' }), false, '약어만으로는 부족');
  assert.equal(ok('ROUND Festival (ASEAN-Korea Music Festival): Dates (Incheon)', "Jean_Pack_performs_at_River_Runs_Round_festival_in_Coughlan's,_Cork.jpg", { region: 'Incheon' }), false, '이름의 꼬리만 같은 아일랜드 행사');
  assert.equal(ok('Jayavarman VII Festival: Dates (Siem Reap)', 'Jayavarman_VII_High_School.jpg', { region: 'Siem Reap' }), false, '로마 숫자는 약어가 아니다');
  assert.equal(ok('Maratona di Ragusa: Dates (Ragusa)', 'Maratona_di_Roma_in_2016.01.jpg', { region: 'Ragusa' }), false, '다른 도시의 현지 표기');
  assert.deepEqual(titleWordsInFile('113th Grey Cup: Dates', U('11th_Street_Fair_Boston.jpg')), [], '번호만 있고 이름이 다르면 회차가 아니다');
  // 코덱스 재현: 도시 하나를 두 번 세면 도시 사진이 아닌 남의 행사가 두 단어가 된다
  assert.equal(ok('Airtime Asia 2026: What to Know (Da Nang)', 'Da_Nang_Marathon_2024.jpg', { region: 'Da Nang' }), false, '다낭을 두 번 세지 않는다');
  assert.equal(ok('11th Da Lat Flower Festival: What to Know (Da Lat)', '10th_Da_Lat_Marathon_2024.jpg', { region: 'Da Lat' }), false, '회차 번호 뒤의 도시는 시리즈가 아니다');
});

test('심사: 파일이 행사 이름을 통째로 쓰면 순찰처럼 인정한다', () => {
  assert.equal(fileSpellsEventName(U('.Feast_at_Joyland_Festival,_November_2024.jpg'), 'Joyland Festival: Dates, Tickets & Venue (Jakarta)', REAL_GEO), true);
  assert.equal(fileSpellsEventName(U('Jean_Pack_at_River_Runs_Round_festival.jpg'), 'ROUND Festival (ASEAN-Korea Music Festival): Dates (Incheon)', REAL_GEO), false);
});

// ── 2026-11-08 독립 검토 ──
// 회차 규칙이 서수 뒤의 일반어까지 같은 시리즈로 쳐서 남의 기념 투어와 다른 종목의 컵이
// 심사를 통과했고, 반대로 서수 없는 지난 회차(Grey_Cup,_2022)는 못 알아봤다. grey 도 cup 도
// 흔한 단어라 "일반어면 회차가 아니다"로는 둘을 못 가른다. 가르는 것은 번호의 자리다.
const GREY = { title: '113th Grey Cup: Dates, Tickets & Venue (Calgary)', region: 'Calgary' };

test('심사: 남의 기념 투어와 다른 종목의 컵은 번호가 붙어도 회차가 아니다', () => {
  const pentagon = { title: 'Pentagon 10th Anniversary Tour: Dates, Tickets & Venue (Paris)', region: 'Paris', eventPerformer: { name: 'Pentagon' } };
  for (const f of ['ZEROBASEONE_2nd_Anniversary_Tour_Seoul.jpg', 'ZEROBASEONE_10th_Anniversary_Tour_Seoul.jpg', 'HONNE_Anniversary_Tour_Paris.jpg']) {
    assert.equal(fileIdentifiesEvent(U(f), pentagon, REAL_GEO), false, f);
  }
  const chess = { title: '5th President Cup (Chess): Dates, Tickets & Venue (Tashkent)', region: 'Tashkent' };
  for (const f of ['4th_President_Cup_Golf_Dhaka.jpg', 'President_Cup_Golf_Dhaka_2022.jpg']) {
    assert.equal(fileIdentifiesEvent(U(f), chess, REAL_GEO), false, f);
  }
  const ok = (title, file, region) => fileIdentifiesEvent(U(file), { title, region }, REAL_GEO);
  assert.equal(ok('Biyaheng Bente 20th Anniversary Concert: Dates (Santa Rosa)', 'Bente_Hansen_20th_Birthday.jpg', 'Santa Rosa'), false, '번호가 같아도 증거가 아니다');
  assert.equal(ok('3rd Flower Festival: Dates (Hoi An)', '2nd_Flower_Festival_Boston.jpg', 'Hoi An'), false, '행사 종류 단어가 든 이름은 시리즈가 아니다');
  assert.equal(ok('5th Da Lat: Dates (Da Lat)', '4th_Da_Lat_Marathon_2024.jpg', 'Da Lat'), false, '번호 뒤 두 단어가 도시면 시리즈가 아니다');
});

test('심사: 번호로 시작하는 시리즈는 번호 없는 지난 회차 파일도 알아본다', () => {
  for (const f of ['111th_Grey_Cup,_Trophy.jpg', 'Grey_Cup,_2022.jpg', 'Grey_Cup_Trophy_2017.jpg', '2010_Grey_Cup,_game_action.jpg', 'Grey_Cup!_07122006.jpg',
    'Grey_cup_021_(633569329).jpg', '3840px-Grey_Cup_(67793202).jpg', 'John_Diefenbaker_at_Grey_Cup_Final_(50539908663).jpg',
    'Green_Day_playing_the_half-time_show_at_the_110th_Grey_Cup_in_Hamilton.jpg']) {
    assert.equal(fileIdentifiesEvent(U(f), GREY, REAL_GEO), true, f);
  }
  assert.deepEqual(titleWordsInFile('113th Grey Cup – What to Know (Calgary)', U('Grey_Cup,_2022.jpg'), GREY), ['grey', 'cup'], '콜론 대신 대시로 끝나는 제목');
});

test('심사: 시리즈 이름은 두 단어가 붙어 있어야 하고, 앞에 주인이 있으면 아니다', () => {
  assert.deepEqual(titleWordsInFile(GREY.title, U('111th_Grey_Goose_Party.jpg'), GREY), ['grey'], '둘째 단어가 달라도 회차로 치면 안 된다');
  assert.deepEqual(titleWordsInFile('Royal Grey Cup: Dates', U('Grey_Cup_2022.jpg')), ['grey'], '번호로 시작하지 않는 제목은 시리즈가 아니다');
  for (const f of ['111th_Grey_Goose_Party.jpg', 'Grey_Goose_Cup_2022.jpg', 'Earl_Grey_Cup_of_tea.jpg', 'Miss_Grey_Cup_VPL_42790_(15894815645).jpg']) {
    assert.equal(fileIdentifiesEvent(U(f), GREY, REAL_GEO), false, f);
  }
});

test('공연자 사진: 증거의 분류가 그 공연자의 것일 때만 인정한다', () => {
  const url = U('Stage_show_2009.jpg');
  for (const [act, category] of [
    ['BIGBANG', 'Big Bang (musical group from South Korea)'], ['iKON', 'IKon (musical group)'], ['XG', 'XG'],
    ['aespa', 'Aespa (musical group)'], ['Maria Becerra', 'María Becerra'], ['Jesse & Joy', 'Jesse & Joy'],
  ]) assert.equal(isPerformerPhoto(url, act, { url, category }), true, act);
  assert.equal(isPerformerPhoto(url, '소지섭', { url, category: '소지섭' }), true, '라틴 문자가 없는 이름');
  assert.equal(isPerformerPhoto(url, '소지섭', { url, category: '공유' }), false, '라틴 문자가 없는 다른 사람');
  assert.equal(isPerformerPhoto(url, 'Naomi Osaka', { url, category: '2009 Toray Pan Pacific Open' }), false, '행사 분류');
  assert.equal(isPerformerPhoto(url, 'XG', { url, category: '2009 XG Cup' }), false, '이름이 일부만 같은 행사');
  assert.equal(isPerformerPhoto(url, 'Westlife', { url: U('Other.jpg'), category: 'Westlife' }), false, '다른 사진의 증거');
  assert.equal(isPerformerPhoto(url, 'Westlife', { url }), false, '분류가 없는 증거');
  assert.equal(isPerformerPhoto(url, '', { url, category: 'Westlife' }), false, '공연자가 없으면 묻지 않는다');
  assert.equal(isPerformerPhoto(url, '소지섭', { url }), false, '비교할 글자가 없으면 증거가 아니다');
  assert.equal(isPerformerPhoto(U('Jethro_Tull_-_Warsaw_2009.JPG'), 'Jethro Tull', undefined), true, '파일명이 이름을 쓰면 증거가 없어도 된다');
  // 같은 질문을 하는 다른 경로도 같은 함수를 쓴다
  assert.match(readFileSync('scripts/upgrade-performer-heroes.mjs', 'utf8'), /isPerformerPhoto\(cur, act, proof\[slug\],/);
  assert.match(readFileSync('scripts/audit-new-post-identity.mjs', 'utf8'), /isPerformerPhoto\(hero\.url, data\.eventPerformer\?\.name, categoryProof\[/);
});

// 위 patrol() 도우미는 약어를 손으로 넣는다. 실제 세 경로가 넣는지는 여기서만 본다.
test('풀어 쓴 약어는 세 경로 모두 신원 판정에 넘긴다', () => {
  for (const file of ['scripts/backfill-photos-alt.mjs', 'scripts/discover-events.mjs', 'scripts/upgrade-hero-width.mjs']) {
    const src = readFileSync(file, 'utf8');
    const set = /knownTok = new Set\(\[[\s\S]*?\]\);/.exec(src)?.[0] ?? '';
    assert.match(set, /\.\.\.spelledOutInitials\(/, file);
    assert.match(src, /known: knownTok/, file);
  }
});

// 2026-12-28: 한 단어 이름은 남의 성명 안에도 들어 있다. LISA 마카오 공연에 미국 소프라노
// Lisa Vroman 이, 튀르키예 밴드 Duman 글에 작가 Fatih Duman 이, 멕시코 밴드 Camila 글에
// Camila Cabello 가 붙어 있었다. 비전은 "공연 사진인가"만 보니 통과시키고, 매일 도는
// 심사도 파일에 그 단어가 있으면 그 가수라고 보았다.
const OTHERS = [
  ['LISA', 'Concert with Lisa Vroman (17106830577).jpg'],
  ['Duman', 'Fatih Duman at 42nd Istanbul Book Fair 20251220.jpg'],
  ['Camila', 'Noel Schajris y Camila Cabello.jpg'],
  ['LISA', 'Lisa_Vroman_-_San_Francisco.jpg'],
];
const SAME = [
  ['ITZY', '20240501 ITZY Amsterdam concert 40.jpg'],
  ['Yves', '20260420 Yves Amsterdam concert 3.jpg'],
  ['Yves', 'Yves Rotterdam 2026.jpg'],
  ['KATSEYE', '2025-12-13 Katseye Beautiful Chaos Tour 08.jpg'],
  ['EVNNE', 'EVNNE Hot Mess Splatter Ver.jpg'],
  ['EVNNE', 'EVNNE HMA 2024.jpg'],
  ['Joji', 'Joji Performing Live in 2018.jpg'],
  ['Taemin', 'Taemin at SHINee World V in Jakarta 02.jpg'],
  ['Taemin', 'Taemin Lee and Jonghyun Kim at the SHINee World Concert II in Taiwan 02.jpg'],
  ['Evanescence', 'Evanescence Madrid 2019.jpg'],
  ['Duman', 'Duman Konseri 2012.jpg'],
  ['Duman', 'Duman, Harbiye 2012.jpg'],
  ['BABYMONSTER', 'BABYMONSTER in Seattle.jpg'],
  ['BABYMONSTER', "Babymonster Sep'24.png"],
  ['BABYMONSTER', 'Babymonster Sep 2024.png'],
];
test('한 단어 이름: 남의 성명 안에 든 이름은 그 출연자가 아니다', async () => {
  const { fileNamesPerformer } = await import('./event-file-identity.mjs');
  for (const [act, file] of OTHERS) assert.equal(fileNamesPerformer(U(file), act), false, file);
  for (const [act, file] of SAME) assert.equal(fileNamesPerformer(U(file), act), true, file);
  // 글이 스스로 말하는 이름(그룹 이름, 본명의 성)은 남이 아니다
  const pink = 'Blackpink Lisa (2023).jpg';
  assert.equal(fileNamesPerformer(U(pink), 'LISA'), false, '글을 모르면 남의 이름으로 본다');
  assert.equal(fileNamesPerformer(U(pink), 'LISA', { context: 'LISA is the Thai member of BLACKPINK.' }), true);
  // 분류로 확인된 사진은 파일 이름이 어떻든 그 가수다
  assert.equal(isPerformerPhoto(U(pink), 'LISA', { url: U(pink), category: 'Lisa (rapper)' }), true);
  // 매일 심사도 같은 답을 낸다
  const fm = { title: 'LISA Viva La Lisa Macao: Dates, Tickets & Venue (Macau)', region: 'Macau', eventVenue: 'Galaxy Arena', eventPerformer: { name: 'LISA' } };
  assert.equal(fileIdentifiesEvent(U(OTHERS[0][1]), fm, REAL_GEO), false);
  assert.equal(fileIdentifiesEvent(U(pink), fm, REAL_GEO, 'the Thai member of BLACKPINK'), true);
  // 제목과 두 단어가 겹쳐도(Duman, Istanbul) 남의 성명이면 아니다
  const duman = { title: 'Duman Istanbul: Dates, Tickets & Venue (Istanbul)', region: 'Istanbul', eventPerformer: { name: 'Duman' } };
  assert.equal(fileIdentifiesEvent(U(OTHERS[1][1]), duman, REAL_GEO), false);
  assert.equal(fileIdentifiesEvent(U('Duman at Istanbul 2014.jpg'), duman, REAL_GEO), true);
});

test('순찰: 앵커가 남의 성명 안에 있으면 붙이지 않는다', () => {
  const find = (title, region, country, performer, file, context = '') => foreignInFilename(U(file), {
    known: known(title, region, country), anchor: keyToken(title, `${region} ${country}`),
    via: 'act', geo: REAL_GEO, name: eventProperName(title), performer, context,
  });
  const lisa = ['LISA Viva La Lisa Macao: Dates, Tickets & Venue (Macau)', 'Macau', 'Macau'];
  for (const act of ['LISA', '']) assert.notEqual(find(...lisa, act, 'Concert with Lisa Vroman (17106830577).jpg'), '', `출연자 칸 "${act}"`);
  assert.equal(find(...lisa, 'LISA', 'Blackpink Lisa at Coachella 2023.jpg', 'LISA of BLACKPINK'), '');
  assert.notEqual(find('Duman Istanbul: Dates, Tickets & Venue (Istanbul)', 'Istanbul', 'Turkey', 'Duman', 'Fatih Duman at 42nd Istanbul Book Fair 20251220.jpg'), '');
  assert.equal(find('Duman Istanbul: Dates, Tickets & Venue (Istanbul)', 'Istanbul', 'Turkey', 'Duman', 'Duman Rock Fest 2011.jpg'), '');
});

// Nothing But Thieves 베를린 공연에 다른 밴드 Nothing More 가 붙었다. 평범한 단어 뒤에
// 한 단어까지는 봐주는 예외("Snooker table selby")가 밴드 이름의 첫 단어에도 걸렸다.
test('순찰: 여러 단어 이름의 평범한 한 단어만 든 파일은 그 밴드가 아니다', () => {
  const find = (performer, file) => foreignInFilename(U(file), {
    known: known('Nothing But Thieves: Dates, Tickets & Venue (Berlin)', 'Berlin', 'Germany'), anchor: 'nothing',
    via: 'act', geo: REAL_GEO, name: 'Nothing But Thieves', performer,
  });
  for (const f of ['Nothing More 2014.jpg', 'Nothing 2014.jpg', 'Nothing Live in Berlin.jpg']) assert.notEqual(find('Nothing But Thieves', f), '', f);
  assert.equal(find('Nothing But Thieves', 'Nothing But Thieves Rock am Ring 2018.jpg'), '');
  // 출연자가 없는 종목 행사는 예외가 그대로다
  assert.equal(foreignInFilename(U('Snooker Selby 2019.jpg'), { known: known('Snooker Masters'), anchor: 'snooker', via: 'act', geo: REAL_GEO, name: 'Snooker Masters' }), '');
});

test('사진을 고르고 심사하는 자리마다 글의 말을 함께 넘긴다', () => {
  for (const file of ['scripts/backfill-photos-alt.mjs', 'scripts/discover-events.mjs', 'scripts/upgrade-hero-width.mjs']) {
    const call = /foreignInFilename\(pick\.url, \{[^\n]*/.exec(readFileSync(file, 'utf8'))?.[0] ?? '';
    assert.match(call, /context: /, file);
  }
  for (const file of ['scripts/upgrade-performer-heroes.mjs', 'scripts/audit-new-post-identity.mjs']) {
    assert.match(readFileSync(file, 'utf8'), /isPerformerPhoto\([^\n]*context: guideText\(/, file);
  }
  assert.match(readFileSync('scripts/audit-event-hero-identity.mjs', 'utf8'), /fileIdentifiesEvent\(url, fm, GEO, guideText\(/);
});

// 2026-12-31: 앞으로 열리는 행사 700여 편의 사진을 위키미디어 설명과 대조했더니 다른 나라·다른 도시
// 사진이 스물한 장 나왔다. 여덟은 파일 이름이 제목과 '행사 종류' 낱말 둘만 같아서 통과한 것이었다.
test('심사: 행사 종류를 말하는 낱말만 같은 파일은 그 행사가 아니다', () => {
  const ok = (file, title, region, country) => fileIdentifiesEvent(U(file), { title, region, country }, REAL_GEO);
  for (const [file, title, region, country] of [
    ['Deal_Half_Marathon_2018_FUNK4719_(25357024847).jpg', 'Barcelona Half Marathon: Dates, Tickets & Venue (Barcelona)', 'Barcelona', 'Spain'],
    ['NYC_Lunar_New_Year_parade_(52182).jpg', 'Lunar New Year (Chinese New Year) Phnom Penh: Dates, Tickets & Venue (Phnom Penh)', 'Phnom Penh', 'Cambodia'],
    ['20150422_KCON_2015_Japan_×_M_COUNTDOWN_06.jpg', 'Countdown Japan 26/27: Dates, Tickets & Venue (Chiba)', 'Chiba', 'Japan'],
    ['Grand_2_Grand_Ultra_Marathon_2012_(38052843696).jpg', 'Kaş Ultra Marathon (Kaş Ultra Maratonu): Dates, Tickets & Venue (Kaş)', 'Kas', 'Turkey'],
  ]) assert.equal(ok(file, title, region, country), false, file);
  // 도시 이름이 함께 있거나, 그 행사만의 낱말이 하나라도 있으면 지난 회차다
  for (const [file, title, region, country] of [
    ['Barcelona_Half_Marathon_2019.jpg', 'Barcelona Half Marathon: Dates, Tickets & Venue (Barcelona)', 'Barcelona', 'Spain'],
    ['Mexico_City_Marathon_2018.jpg', "Rock 'n' Roll Mexico City Half Marathon: Dates, Tickets & Venue (Mexico City)", 'Mexico City', 'Mexico'],
    ['25th_Macau_Food_Festival_food_30-11-2025.jpg', '26th Macau Food Festival: Dates, Tickets & Venue (Macau)', 'Macau', 'Macau'],
    ['Köln_Marathon_2017-10-01_00015_(37501340381).jpg', 'Cologne Marathon (Carnival Marathon): Dates, Tickets & Venue (Cologne)', 'Cologne', 'Germany'],
    ['Edinburgh_Jazz_Carnival_Fringe_2014.jpg', 'Edinburgh Fringe Carnival: Dates, Tickets & Venue (Edinburgh)', '', 'United Kingdom'],
  ]) assert.equal(ok(file, title, region, country), true, file);
});
