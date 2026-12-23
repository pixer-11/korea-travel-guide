// node --test src/lib/eventShortName.test.mjs
// Real titles from src/content/posts and src/content/i18n (2026-09-24).
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventShortName, timelessName } from './eventShortName.mjs';

const cases = {
  en: [
    ['Céline Dion Paris Residency: Dates, Tickets & Venue (Paris)', 'Céline Dion Paris Residency'],
    ['Formula E Tokyo E-Prix 2026: Circuit Location, Dates & Access (Tokyo)', 'Formula E Tokyo E-Prix 2026'],
    ['Harry Styles Residency – Madison Square Garden: What to Know (New York)', 'Harry Styles Residency – Madison Square Garden'],
    ['UFC Fight Night: Ankalaev vs Rountree Jr: What to Know (Abu Dhabi)', 'UFC Fight Night: Ankalaev vs Rountree Jr'],
    ['China Open (tennis): Dates, Tickets & Venue (Beijing)', 'China Open (tennis)'],
    ['Lantern Festival in Jinju', 'Lantern Festival in Jinju'],
  ],
  ko: [
    ['셀린 디온 파리 레지던시: 일정, 티켓, 공연장 안내 (파리)', '셀린 디온 파리 레지던시'],
    ['포스트 말론 마닐라 공연 총정리 (보카우에)', '포스트 말론 마닐라 공연'],
    ['어벤지드 세븐폴드 아시아 투어 2026: 방콕 공연 일정, 티켓, 공연장 안내', '어벤지드 세븐폴드 아시아 투어 2026'],
    ['요코 오노: 인사운드 앤 인스트럭처 - 날짜, 티켓 및 전시장 안내 (이스탄불)', '요코 오노: 인사운드 앤 인스트럭처'],
    ['진주 남강 유등 축제', '진주 남강 유등 축제'],
  ],
  ja: [
    ['大相撲九月場所(秋場所)完全ガイド(東京)', '大相撲九月場所(秋場所)'],
    ['時代祭:日程・チケット・会場情報(京都)', '時代祭'],
    ['BTSワールドツアー アーリントン公演で知っておきたいこと(アーリントン)', 'BTSワールドツアー アーリントン公演'],
  ],
  es: [
    ['Residencia de Céline Dion en París: Fechas, Entradas y Recinto (París)', 'Residencia de Céline Dion en París'],
    ['Pestapora 2026: Lo que hay que saber (Yakarta)', 'Pestapora 2026'],
    ['Navidad en Alsacia', 'Navidad en Alsacia'],
  ],
  zh: [
    ['席琳·迪翁巴黎驻演：演出日期、门票与场馆信息（巴黎）', '席琳·迪翁巴黎驻演'],
    ['BTS世界巡演——阿灵顿站须知（阿灵顿）', 'BTS世界巡演'], // the city is in its own column
    ['Stray Kids演唱会指南：首尔站你需要知道的事', 'Stray Kids演唱会'],
    ['2026年亚运会：名古屋赛事日期、门票与场馆指南', '2026年亚运会'],
  ],
};

for (const [lang, list] of Object.entries(cases)) {
  test(`${lang}: boilerplate tail comes off, the name stays`, () => {
    for (const [title, want] of list) assert.equal(eventShortName(title, lang), want, title);
  });
}

test('never cuts at a separator whose tail is part of the name', () => {
  // "The top event besides Roland-Garros: ATP Shanghai Masters …" — cutting at
  // the colon would name the Shanghai Masters "the top event besides Roland-Garros".
  const zh = '罗兰・加洛斯之外的顶级赛事：ATP上海大师赛（网球大师赛）时间、门票与场馆指南（上海）';
  assert.match(eventShortName(zh, 'zh'), /ATP上海大师赛/);
  // A Korean title whose colon tail is the event's own subtitle.
  assert.equal(eventShortName('UFC 파이트 나이트: 안칼라예프 vs 라운트리 주니어, 알아둘 사항 (아부다비)', 'ko'),
    'UFC 파이트 나이트: 안칼라예프 vs 라운트리 주니어');
});

test('empty and degenerate input falls back to the title', () => {
  assert.equal(eventShortName('', 'en'), '');
  assert.equal(eventShortName(undefined, 'ko'), '');
  assert.equal(eventShortName('What to Know', 'en'), 'What to Know');
  // Unknown language uses the English rules rather than throwing.
  assert.equal(eventShortName('Aloha Festivals: Dates, Tickets & Venue (Honolulu)', 'fr'), 'Aloha Festivals');
});

test('a colon inside a quoted tour name is not a cut point (11-02: /ko/events/ showed "엔믹스 월드 투어 \'에피소드 1")', () => {
  assert.equal(
    eventShortName("엔믹스 월드 투어 '에피소드 1: 제로 프론티어' 스페인 공연 일정·티켓·공연장 안내 (마드리드)", 'ko'),
    "엔믹스 월드 투어 '에피소드 1: 제로 프론티어' 스페인 공연",
  );
  // dot-joined boilerplate glued to the end is trimmed like the colon form
  assert.equal(eventShortName('ATP 파이널스 일정·티켓·경기장 안내 (토리노)', 'ko'), 'ATP 파이널스');
});

test('11-03 live check: es "con fechas" is part of the tail; ja dot-joined and 会期 tails; no trailing ｜', () => {
  assert.equal(
    eventShortName('NMIXX en Madrid: la gira mundial Episode 1: Zero Frontier en España, con fechas, entradas y recinto', 'es'),
    'NMIXX en Madrid: la gira mundial Episode 1: Zero Frontier en España',
  );
  assert.equal(eventShortName('グアダラハラ十月祭（Fiestas de Octubre）の開催日程・チケット・会場ガイド（グアダラハラ）', 'ja'), 'グアダラハラ十月祭（Fiestas de Octubre）');
  assert.equal(eventShortName('「イブニング・ミュージアム：社会主義をめぐる旅」の開催日程・チケット・会場（ウランバートル）', 'ja'), '「イブニング・ミュージアム：社会主義をめぐる旅」');
  assert.equal(eventShortName('ウランバートルのラファエロとベルニーニ展:会期・チケット・会場(ウランバートル)', 'ja'), 'ウランバートルのラファエロとベルニーニ展');
  assert.equal(eventShortName('NMIXX「Episode 1: Zero Frontier World Tour - Spain」マドリード公演の日程・チケット・会場', 'ja'), 'NMIXX「Episode 1: Zero Frontier World Tour - Spain」マドリード公演');
  assert.equal(eventShortName('ベトナム・ジャズ・ヘリテージ・フェスティバル2026｜日程・チケット・会場（ダラット）', 'ja'), 'ベトナム・ジャズ・ヘリテージ・フェスティバル2026');
  // The shortest real one: four characters of name left, still a name.
  assert.equal(eventShortName('長崎くんちの日程・チケット・会場', 'ja'), '長崎くんち');
});

test('apostrophes are not quotes — cuts after "Everyone\'s", "Don\'t", "Guns N\' Roses" still happen', () => {
  assert.equal(eventShortName("5SOS 'Everyone's A Star!' 월드투어: 마닐라 공연 일정, 티켓, 공연장 (마닐라)", 'ko'), "5SOS 'Everyone's A Star!' 월드투어");
  assert.equal(eventShortName("Concierto de Guns N' Roses en Yakarta: fechas, entradas y recinto (Yakarta)", 'es'), "Concierto de Guns N' Roses en Yakarta");
  assert.equal(eventShortName('A$AP Rocky "Don\'t Be Dumb"世界巡演（I-Days Milano）：日期、门票与场馆信息（米兰）', 'zh'), 'A$AP Rocky "Don\'t Be Dumb"世界巡演（I-Days Milano）');
});

// 2026-12-24: the month pages print this name beside the date, so a schedule word left at
// its end says the same thing twice. 69 Korean, 54 Japanese, 148 Spanish, 81 Chinese titles.
const scheduleWords = {
  ko: [
    ['삿포로 눈축제 일정·입장권·행사장 총정리 (삿포로)', '삿포로 눈축제'],
    ['월드 그랑프리(스누커): 홍콩 대회 일정, 티켓, 경기장 안내', '월드 그랑프리(스누커): 홍콩 대회'],
    ['폴라베어 마라톤 서울: 대회 일정, 참가 신청, 출발 장소 (서울)', '폴라베어 마라톤 서울'],
    ['도쿠시마 아와오도리 기본 정보 (도쿠시마)', '도쿠시마 아와오도리'],
    ['국제 정보 박람회', '국제 정보 박람회'],
  ],
  ja: [
    ['徳島阿波おどりの基本情報（徳島）', '徳島阿波おどり'],
    ['TAEMIN Berlin 2026 公演日・チケット・会場ガイド(ベルリン)', 'TAEMIN Berlin 2026'],
    ['大埔ハーフマラソンの日程・エントリー・会場ガイド（香港）', '大埔ハーフマラソン'],
  ],
  es: [['Gloria Trevi en Ciudad de México: fecha, boletos y recinto', 'Gloria Trevi en Ciudad de México']],
  zh: [['斯诺克德国大师赛（柏林）：赛期、门票与场馆指南', '斯诺克德国大师赛（柏林）'], ['2026年亚运会：日程表、门票与场馆（名古屋）', '2026年亚运会']],
};
for (const [lang, rows] of Object.entries(scheduleWords)) {
  test(`no schedule word left at the end of a short name (${lang})`, () => {
    for (const [title, name] of rows) assert.equal(eventShortName(title, lang), name);
  });
}

test('a tail after a bar, a tail with no mark, and a head that already ends in one (2026-12-24)', () => {
  for (const [lang, title, name] of [
    ['ja', 'コミック・フィエスタ（Comic Fiesta）の日程・チケット・会場ガイド｜クアラルンプール', 'コミック・フィエスタ（Comic Fiesta）'],
    ['ja', '神戸マラソン｜大会日・チケット・会場（神戸）', '神戸マラソン'],
    ['ja', 'フォーミュラE東京E-Prix 2026:サーキットの場所・開催日程・アクセス', 'フォーミュラE東京E-Prix 2026'],
    // Bars that are part of the name.
    ['ja', '「トイ・ストーリー｜PEACEMINUSONE: THE FIRST FAN」シンガポール展の会期・チケット・会場', '「トイ・ストーリー｜PEACEMINUSONE: THE FIRST FAN」シンガポール展'],
    ['ja', 'GUMMY Tour Concert 2026: Love｜ソウル公演の日程・チケット・会場', 'GUMMY Tour Concert 2026: Love｜ソウル公演'],
    ['zh', '小野洋子：Insound and Instructure｜伊斯坦布尔展期、门票与场馆', '小野洋子：Insound and Instructure'],
    ['zh', 'Sound Music Fest：黄金年代特辑（利马）日期、门票与场馆', 'Sound Music Fest：黄金年代特辑（利马）'],
    ['zh', '2026年越南国际长笛音乐节（VIFF）指南：富国岛不可错过的音乐盛事', '2026年越南国际长笛音乐节（VIFF）'],
    ['ko', '바빌론 사운드가든 2026 총정리: 잭 화이트·웻 레그·더 킬스 헤드라이너 발표 (이스탄불)', '바빌론 사운드가든 2026'],
    ['ko', '페스타포라 2026 한눈에 보기 (자카르타)', '페스타포라 2026'],
    ['es', 'Pestapora 2026: lo esencial del festival de Yakarta', 'Pestapora 2026'],
  ]) assert.equal(eventShortName(title, lang), name, title);
});

test('between two editions a yearly event has no year and no number', () => {
  for (const [lang, name, want] of [
    ['en', 'Middle East Film & Comic Con (MEFCC) 2026', 'Middle East Film & Comic Con (MEFCC)'],
    ['en', '73rd Macau Grand Prix', 'Macau Grand Prix'],
    ['en', 'Tokyo Game Show 2026 (TGS)', 'Tokyo Game Show (TGS)'],
    ['en', 'Melon Music Awards (MMA 2026)', 'Melon Music Awards (MMA)'],
    ['en', 'Argentina Comic Con December 2026', 'Argentina Comic Con'],
    ['en', 'Sturgis Motorcycle Rally (86th Anniversary)', 'Sturgis Motorcycle Rally'],
    ['en', 'XXIII Torneo Internacional Gran Hotel Bali (Chess)', 'Torneo Internacional Gran Hotel Bali (Chess)'],
    ['en', 'VII Elllobregat Open (Chess)', 'Elllobregat Open (Chess)'],
    ['es', 'XXIII Torneo Internacional Gran Hotel Bali (ajedrez)', 'Torneo Internacional Gran Hotel Bali (ajedrez)'],
    ['en', 'LIV Golf Hong Kong 2026', 'LIV Golf Hong Kong'],
    ['en', 'Babylon Soundgarden 2026 featuring Jack White, Wet Leg & The Kills', 'Babylon Soundgarden'],
    ['ko', '제73회 마카오 그랑프리', '마카오 그랑프리'],
    ['ko', "자카르타 '더 사운즈 프로젝트 Vol. 9'", "자카르타 '더 사운즈 프로젝트'"],
    ['ko', '도쿄 게임쇼 2026(TGS)', '도쿄 게임쇼(TGS)'],
    ['ja', 'パークランズ・フェスティバル2026（オークランド）', 'パークランズ・フェスティバル（オークランド）'],
    ['ja', '2026年スヌーカー中国オープン（太原）', 'スヌーカー中国オープン（太原）'],
    ['ja', '第30回イスタンブール演劇祭', 'イスタンブール演劇祭'],
    ['es', '73.º Gran Premio de Macao', 'Gran Premio de Macao'],
    ['es', 'Rally de Motocicletas de Sturgis (86.º aniversario)', 'Rally de Motocicletas de Sturgis'],
    ['zh', '2026赛季F1意大利大奖赛', 'F1意大利大奖赛'],
    ['zh', '第二十六届澳门美食节', '澳门美食节'],
    ['zh', '韩国电竞联赛（KEL）2026总决赛·永恒轮回', '韩国电竞联赛（KEL）总决赛·永恒轮回'],
  ]) assert.equal(timelessName(name, lang), want, name);
  // Numbers that are the name.
  for (const [lang, name] of [['en', '4th of July Fireworks'], ['en', '5th Avenue Easter Parade'], ['en', '808 Festival'], ['en', 'LIV Golf Singapore Open'], ['en', 'VIXX Live in Seoul'], ['en', 'CIX Concert in Tokyo'], ['en', 'CL Live in Bangkok'], ['en', 'Smarang 10K'], ['en', 'Formula 1 Italian Grand Prix'], ['ko', '자야바르만 7세 축제'], ['ja', 'コミックマーケット108(夏コミ)'], ['zh', '劳力士戴托纳24小时耐力赛'], ['es', 'Gira del 25.º aniversario'.replace('25.º ', '')]]) assert.equal(timelessName(name, lang), name);
  assert.equal(timelessName('2026', 'en'), '2026');
});

test('축제에 나오는 가수 이름은 회차가 아니다', () => {
  for (const s of ['VIXX at the Seoul Music Festival', 'CL at the Seoul Music Festival', 'CIX Live in Manila', 'LIV Golf Adelaide']) assert.equal(timelessName(s, 'en'), s);
  assert.equal(timelessName('VII Elllobregat Open (Chess)', 'en'), 'Elllobregat Open (Chess)');
  assert.equal(timelessName('XXIII Torneo Internacional Gran Hotel Bali (Chess)', 'en'), 'Torneo Internacional Gran Hotel Bali (Chess)');
});
