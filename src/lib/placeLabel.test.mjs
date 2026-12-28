// 목록은 장소를 보여주는 자리인데 기사 제목이 새어 나왔다 (2026-09-10 실측:
// zh 는 when-to-go 120개 중 80개, 일정표 50개 중 42개). 영어·스페인어는 0건이라
// 아무도 몰랐다 — ASCII 콜론만 나누고 있었고 CJK 는 전각 ：를 쓰거나 구분자 없이
// 접미사를 붙이기 때문이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardHeading, shortPlaceLabel } from './placeLabel.mjs';

test('구분자 없이 붙은 접미사를 뗀다', () => {
  assert.equal(shortPlaceLabel('東京タワー旅行ガイド', 'ja'), '東京タワー');
  assert.equal(shortPlaceLabel('东京塔旅行指南', 'zh'), '东京塔');
  assert.equal(shortPlaceLabel('나라 공원(Nara Park) 여행 가이드', 'ko'), '나라 공원(Nara Park)');
});

test('전각 구분자에서 나눈다 — ASCII 콜론만 보면 이걸 놓친다', () => {
  assert.equal(shortPlaceLabel('巴戎寺：暹粒旅行指南（4.8星）', 'zh'), '巴戎寺');
});

test('뒤에 붙은 평점은 폭이 달라도 뗀다', () => {
  assert.equal(shortPlaceLabel('카통 파크 여행 가이드 (4.1★)', 'ko'), '카통 파크');
  assert.equal(shortPlaceLabel('スーパーツリー・グローブ完全ガイド：マリーナベイ観光(評価4.7★)', 'ja'), 'スーパーツリー・グローブ');
});

test('영어와 스페인어는 전과 같이 동작한다 (회귀 방지)', () => {
  assert.equal(shortPlaceLabel('Tokyo Tower: Tokyo Travel Guide (4.5★)', 'en'), 'Tokyo Tower');
  assert.equal(shortPlaceLabel('Torre de Tokio: Guía de viaje', 'es'), 'Torre de Tokio');
});

test('🛑 이름 전체를 지우지 않는다 — 접미사만으로 이루어진 이름', () => {
  assert.equal(shortPlaceLabel('가이드', 'ko'), '가이드');
  assert.equal(shortPlaceLabel('ガイド', 'ja'), 'ガイド');
});

test('🛑 접미사가 없으면 그대로 둔다', () => {
  assert.equal(shortPlaceLabel('東京タワー', 'ja'), '東京タワー');
  assert.equal(shortPlaceLabel('Bayon Temple', 'en'), 'Bayon Temple');
});

test('빈 값에도 죽지 않는다', () => {
  assert.equal(shortPlaceLabel(undefined, 'ko'), '');
  assert.equal(shortPlaceLabel('', 'ja'), '');
});

test('攻略 접미사와 접미사 뒤 (도시) 괄호를 뗀다 — 이름 안의 괄호는 남긴다 (2026-09-24)', () => {
  assert.equal(shortPlaceLabel('契迪龙寺完全攻略', 'zh'), '契迪龙寺');
  assert.equal(shortPlaceLabel('曼谷国际舞蹈与音乐节全攻略(曼谷)', 'zh'), '曼谷国际舞蹈与音乐节');
  assert.equal(shortPlaceLabel('大相撲九月場所(秋場所)完全ガイド(東京)', 'ja'), '大相撲九月場所(秋場所)');
  // 접미사가 앞에 없으면 끝 괄호도 이름이다.
  assert.equal(shortPlaceLabel('清迈夜市（Night Bazaar）', 'zh'), '清迈夜市（Night Bazaar）');
  assert.equal(shortPlaceLabel('나라 공원(Nara Park) 여행 가이드', 'ko'), '나라 공원(Nara Park)');
});

// 2026-12-28: 첫 화면의 하루 그림이 장소 이름을 「東京スカイツリー観光」「卢克索神庙旅行」로 불렀다.
test('観光ガイド·旅行攻略 처럼 앞에 붙은 말까지 함께 뗀다', () => {
  assert.equal(shortPlaceLabel('東京スカイツリー観光ガイド（4.4★）', 'ja'), '東京スカイツリー');
  assert.equal(shortPlaceLabel('名古屋城 観光ガイド', 'ja'), '名古屋城');
  assert.equal(shortPlaceLabel('トビリシ・平和橋の観光ガイド', 'ja'), 'トビリシ・平和橋');
  assert.equal(shortPlaceLabel('卢克索神庙旅行攻略', 'zh'), '卢克索神庙');
  assert.equal(shortPlaceLabel('Hikiniku To Come 上海探店指南', 'zh'), 'Hikiniku To Come 上海');
  assert.equal(shortPlaceLabel('서울 런던베이글뮤지엄 방문 가이드', 'ko'), '서울 런던베이글뮤지엄');
});

test('🛑 이름의 일부이거나, 떼면 도시만 남는 말은 두고 온다', () => {
  assert.equal(shortPlaceLabel('瀑布后之旅：尼亚加拉瀑布旅行指南', 'zh'), '瀑布后之旅');
  assert.equal(shortPlaceLabel('巴厘岛美食指南', 'zh'), '巴厘岛美食');
});

// 2026-09-28: 글 페이지 Klook 상자가 「スルタンアフメット広場：イスタンブール旅行ガイド（4.7★）の
// ツアー・チケット」 로 떴다. 이 헬퍼는 있었는데 PostArticle 이 쓰지 않고 split(/[:—]/) 을 따로 했다.
test('실제 글 제목 4개 언어 — 이스탄불 술탄아흐메트 광장', () => {
  assert.equal(shortPlaceLabel('スルタンアフメット広場：イスタンブール旅行ガイド（4.7★）', 'ja'), 'スルタンアフメット広場');
  assert.equal(shortPlaceLabel('苏丹艾哈迈德广场：伊斯坦布尔旅行指南（4.7★）', 'zh'), '苏丹艾哈迈德广场');
  assert.equal(shortPlaceLabel('술탄아흐메트 광장: 이스탄불 여행 가이드 (4.7★)', 'ko'), '술탄아흐메트 광장');
  assert.equal(shortPlaceLabel('Plaza de Sultanahmet: guía de viaje de Estambul (4.7★)', 'es'), 'Plaza de Sultanahmet');
});

// 부류 가드: 번역 제목을 ASCII 콜론으로만 자르는 코드가 src/ 에 다시 생기면 막는다.
// 전각 콜론을 함께 넣은 split(/[:：]/) 은 통과한다 (WhenToGo 의 번역 문자열 자르기).
test('🛑 src/ 에 전각 콜론을 모르는 제목 자르기가 없다', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const hits = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { if (name !== 'content') walk(full); continue; }
      if (!/\.(astro|mjs|ts|js)$/.test(name) || name.endsWith('.test.mjs') || name === 'placeLabel.mjs') continue;
      readFileSync(full, 'utf8').split(/\r?\n/).forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return;
        for (const m of line.matchAll(/split\(\/\[([^\]]*)\]/g)) {
          const cls = m[1];
          if (cls.includes(':') && !cls.includes('：') && !cls.includes('\\uff1a')) hits.push(`${full}:${i + 1}`);
        }
      });
    }
  };
  walk(root);
  assert.deepEqual(hits, [], '번역 제목에서 장소 이름을 뽑을 땐 shortPlaceLabel 을 쓴다');
});

// 2026-10-20: 「호찌민 여행 가이드: 야키우오 이시카와」 — 도시가 콜론 앞에 오자 모든
// 베트남 한국어 글의 첫 "호찌민"이 스시집으로 링크됐다. 57개 제목이 그 모양이었다.
import { guideTitleRegion, regionNamesFor, unreverseGuideTitle, isAboutCity } from './placeLabel.mjs';

test('정상 제목에서 도시 부분을 읽는다 — 장소표(호치민)와 글(호찌민)이 다르다', () => {
  assert.equal(guideTitleRegion('더 러닝 빈(The Running Bean): 호찌민 여행 가이드', 'ko'), '호찌민');
  assert.equal(guideTitleRegion('勃兰登堡门：柏林旅行指南（4.7★）', 'zh'), '柏林');
  assert.equal(guideTitleRegion('Alexanderplatz: guía de viaje de Berlín (4.3★)', 'es'), 'Berlín');
  assert.equal(guideTitleRegion('카통 파크 여행 가이드 (4.1★)', 'ko'), '');
});

test('도시가 앞에 온 제목을 돌려놓는다', () => {
  const hcmc = regionNamesFor(['Ho Chi Minh City', '호치민', '호찌민']);
  assert.equal(unreverseGuideTitle('호찌민 여행 가이드: 야키우오 이시카와(Yakiuo Ishikawa)', 'ko', hcmc),
    '야키우오 이시카와(Yakiuo Ishikawa): 호찌민 여행 가이드');
  assert.equal(unreverseGuideTitle('图卢姆旅行指南：卡斯蒂略神庙（El Castillo，4.7★）', 'zh', regionNamesFor(['图卢姆'])),
    '卡斯蒂略神庙（El Castillo）：图卢姆旅行指南（4.7★）');
  assert.equal(unreverseGuideTitle('ナントの旅行ガイド:ブルターニュ公爵城(4.5★)', 'ja', regionNamesFor(['ナント'])),
    'ブルターニュ公爵城：ナント旅行ガイド(4.5★)');
  assert.equal(unreverseGuideTitle('Guía de viaje: la Reggia di Monza', 'es', new Set(), 'Monza'),
    'la Reggia di Monza: guía de viaje de Monza');
  assert.equal(shortPlaceLabel(unreverseGuideTitle('호찌민 여행 가이드: 야키우오 이시카와', 'ko', hcmc), 'ko'), '야키우오 이시카와');
});

test('장소가 앞에 있는 정상 제목은 건드리지 않는다 (역방향)', () => {
  const penang = regionNamesFor(['Penang', '페낭']);
  assert.equal(unreverseGuideTitle('페낭 식물원 여행 가이드: 현지인들이 "폭포 정원"이라 부르는 이유 (4.5★)', 'ko', penang), null);
  assert.equal(unreverseGuideTitle('알렉산더플라츠: 베를린 여행 가이드 (4.3★)', 'ko', regionNamesFor(['베를린'])), null);
  // 그 도시 자체가 주제인 글: 꼬리는 부제다 — 영어 원문으로 판정한다
  assert.equal(isAboutCity('Halong Bay: Ha Long Bay Travel Guide', 'Ha Long Bay'), true);
  assert.equal(isAboutCity('Phi Phi Islands: Koh Phi Phi Travel Guide', 'Koh Phi Phi'), true);
  assert.equal(unreverseGuideTitle('下龙湾旅行指南：如何游览越南下龙湾', 'zh', regionNamesFor(['下龙湾']), '', { aboutCity: true }), null);
  // 도시 이름이 장소 이름 안에 들어 있어도 다른 장소다
  assert.equal(isAboutCity('The Roman Baths: Bath Travel Guide (4.6★)', 'Bath'), false);
  assert.equal(unreverseGuideTitle('바스 여행 가이드: 로만 바스(The Roman Baths) (4.6★)', 'ko', regionNamesFor(['바스'])),
    '로만 바스(The Roman Baths): 바스 여행 가이드 (4.6★)');
  // 맛집 가이드는 도시 표시가 아니다
  assert.equal(unreverseGuideTitle('巴厘岛美食指南：SANA Uluwatu餐厅怎么吃', 'zh', regionNamesFor(['巴厘岛'])), null);
});

test('a card never shows the city where the title was turned round', async () => {
  const { cardPlaceLabel } = await import('./placeLabel.mjs');
  assert.equal(cardPlaceLabel('호찌민 여행 가이드: 야키우오 이시카와(Yakiuo Ishikawa)', 'ko'), '호찌민 여행 가이드: 야키우오 이시카와(Yakiuo Ishikawa)');
  assert.equal(cardPlaceLabel('Guía de viaje: Mercado Central', 'es'), 'Guía de viaje: Mercado Central');
  assert.equal(cardPlaceLabel('야키우오 이시카와: 호찌민 여행 가이드', 'ko'), '야키우오 이시카와');
  assert.equal(cardPlaceLabel('WTT Champions Shanghai: Dates, Tickets & Venue (Shanghai)', 'en'), 'WTT Champions Shanghai');
});

test('a card says the name once and keeps names that carry a dash or a colon', () => {
  const same = (t, lang = 'en') => assert.equal(cardHeading(t, lang), t);
  assert.equal(cardHeading('Temple Of Literature: Hanoi Travel Guide (4.6★)', 'en'), 'Temple Of Literature');
  assert.equal(cardHeading('CIPUTRA HANOI – YONEX SUNRISE Vietnam International Challenge: Dates, Tickets & Venue (Hanoi)', 'en'), 'CIPUTRA HANOI – YONEX SUNRISE Vietnam International Challenge');
  assert.equal(cardHeading('Westlife 25: The Anniversary World Tour: Dates, Tickets & Venue', 'en'), 'Westlife 25: The Anniversary World Tour');
  assert.equal(cardHeading('문묘: 하노이 여행 가이드 (4.6★)', 'ko'), '문묘');
  assert.equal(cardHeading('芦笛岩:桂林旅行ガイド', 'ja'), '芦笛岩');
  assert.equal(cardHeading('PMQ: guía de viaje de Central (4.2★)', 'es'), 'PMQ');
  assert.equal(cardHeading('独立宫：费城旅行指南（4.7星）', 'zh'), '独立宫');
  same('Smash Street Singapore: Burgers, Hours & Walk-In Tips');
  same('호찌민 여행 가이드: 야키우오 이시카와', 'ko');
  same('웨스트라이프 25: 더 애니버서리 월드 투어 방콕 공연 일정, 티켓, 공연장 안내', 'ko');
  same("엔믹스 월드 투어 '에피소드 1: 제로 프론티어' 스페인 공연 일정·티켓·공연장 안내", 'ko');
  same('오노 요코: 인사운드 앤드 인스트럭처, 일정·티켓·장소 안내', 'ko');
  same('NMIXX en Madrid: la gira mundial Episode 1: Zero Frontier en España, con fechas, entradas y recinto', 'es');
  assert.equal(cardHeading("Sen'den: Istanbul Travel Guide", 'en'), "Sen'den");
  same('밀리: 스카이 다이닝 & 바 싱가포르 여행 가이드', 'ko');
  same('NTX 2027 Europe Tour X:CONNECT ケルン公演の日程・チケット・会場ガイド（ケルン）', 'ja');
  same('NMIXX「Episode 1: Zero Frontier World Tour - Spain」マドリード公演の日程・チケット・会場ガイド', 'ja');
});
