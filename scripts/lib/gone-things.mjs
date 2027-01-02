// 이미 없어진 것들 — 끊긴 버스, 닫은 놀이터·전망대·역. 한 글이 "2023년에 끊겼다"고 바로 적어 두어도, 같은 도시의
// 다른 글이 그 버스를 지금 다니는 것처럼 알려 주는 일이 있었다(2027-01-02: 프리맨틀 무료 순환버스 네 편, 싱가포르
// 차이나타운 푸드 스트리트 한 편). 새 글도 기억으로 쓰기 때문에 같은 잘못이 다시 태어난다. 이름이 정해진 것만
// 여기에 적고, 그 이름이 나오는 문장 둘레에 "닫았다·끝났다"는 말이 없으면 알린다. 모델도 웹도 부르지 않는다.
//
// 한 줄의 뜻: where = 글의 도시(region) 또는 나라(country), name = 그것을 부르는 말, since = 없어진 날,
// until = 다시 문을 열 것으로 본 날(지나면 이 줄은 쉬고, 다시 확인한다), from = 그 사실을 적어 둔 우리 글(또는 공개된 쪽의 주소),
// mark = 그 글에서 이것을 부르는 말이 name 과 다를 때의 말.
export const GONE = [
  { where: 'Fremantle', name: /\bCAT\b/, what: '무료 CAT 순환버스', since: '2023-10-01', from: 'fremantle-fremantle-prison' },
  { where: 'Singapore', name: /Chinatown Food Street/, what: '차이나타운 푸드 스트리트(스미스 스트리트)', since: '2021-10-31', from: 'chinatown-chinatown-street-market' },
  { where: 'Tokyo', name: /One Piece.{0,80}Tokyo Tower|Tokyo Tower.{0,80}One Piece/, what: '도쿄타워 원피스 놀이 시설', since: '2020-07-31', from: 'https://en.wikipedia.org/wiki/Tokyo_One_Piece_Tower' },
  { where: 'Tokyo', name: /(?:Ueno|zoo).{0,80}monorail|monorail.{0,80}(?:Ueno|zoo)/i, what: '우에노 동물원 모노레일', since: '2019-11-01', from: 'tokyo-ueno-park', mark: /monorail/i },
  { where: 'Sapporo', name: /Shiroi Koibito.{0,80}(?:mini-?train|train ride|railway)/i, what: '시로이 코이비토 파크 꼬마 기차', since: '2021-10-31', from: 'sapporo-shiroi-koibito-park', mark: /train|railway/i },
  { where: 'Kyoto', name: /(?:one|1)-day bus pass|bus (?:one|1)-day pass|bus-only (?:day )?pass/i, unless: /subway/i, what: '교토 버스 전용 1일권', since: '2024-04-01', from: 'kyoto-kinkaku-ji' },
  { where: 'Seoul', name: /Aqua ?Planet 63|63 (?:Building|Square).{0,60}aquarium|aquarium.{0,60}63 (?:Building|Square)/i, what: '여의도 63빌딩 수족관', since: '2024-07-01', from: 'seoul-yeouido-park' },
  { where: 'Washington DC', name: /Circulator/, what: 'DC 서큘레이터 버스', since: '2025-01-01', from: 'washington-dc-lincoln-memorial' },
  { where: 'Washington DC', name: /Butterfly Pavilion/, what: '자연사박물관 나비관', since: '2025-01-01', from: 'washington-dc-smithsonian-national-museum-of-natural-history' },
  { where: 'Las Vegas', name: /The Mirage\b|Mirage volcano/, what: '미라지 리조트와 화산 쇼', since: '2024-07-17', from: 'las-vegas-las-vegas-strip' },
  { where: 'Nashville', name: /Patsy Cline Museum/, what: '팻시 클라인 박물관', since: '2025-05-01', from: 'nashville-johnny-cash-museum' },
  { where: 'Los Angeles', name: /Tar Pits.{0,30}[Mm]useum|[Mm]useum.{0,30}Tar Pits/, what: '라브레아 타르 피츠 박물관(공사)', since: '2026-07-01', until: '2028-07-01', from: 'los-angeles-los-angeles-county-museum-of-art' },
  { where: 'Portland', name: /Skidmore Fountain.{0,60}(?:MAX|stop|station)|(?:MAX|light rail).{0,80}Skidmore Fountain/, what: '스키드모어 파운틴 전철 정류장', since: '2025-08-01', from: 'portland-portland-saturday-market' },
  { where: 'Montreal', name: /Old Port.{0,60}(?:skating|rink)|(?:skating|rink).{0,60}Old Port/i, what: '구항구 야외 스케이트장', since: '2025-12-01', from: 'montreal-igloofest-montreal' },
  { where: 'Montreal', name: /horse-drawn|cal[eè]che/i, what: '관광 마차', since: '2020-01-01', from: 'montreal-le-vieux-montreal' },
  { where: 'Merida', name: /Xlacah|Dzibilchalt[uú]n.{0,120}cenote|cenote.{0,120}Dzibilchalt[uú]n/i, what: '지빌찰툰 세노테 수영', since: '2022-01-01', from: 'merida-dzibilchaltun' },
  { where: 'Madrid', name: /Sorolla Museum|Museo Sorolla/, what: '소로야 미술관(복원 공사)', since: '2024-10-01', until: '2028-10-01', from: 'madrid-sorolla-museum' },
  { where: 'Antalya', name: /Antalya (?:Archaeolog(?:y|ical) )?Museum/, what: '안탈리아 박물관 옛 건물', since: '2025-07-01', until: '2027-12-31', from: 'antalya-antalya-ultra-by-passtiming' },
  { where: 'Jakarta', name: /Snow ?Bay/, what: '스노베이 물놀이장', since: '2022-01-01', from: 'jakarta-taman-mini-indonesia-indah' },
  { where: 'Medan', name: /Merdeka Walk/, what: '므르데카 워크', since: '2022-01-01', from: 'medan-tjong-a-fie-mansion' },
  { where: 'Yogyakarta', name: /Sumur Gumuling/i, what: '지하 모스크 수무르 구물링', since: '2020-03-01', from: 'yogyakarta-taman-sari-tourist-village' },
  { where: 'Bali', name: /Bingin.{0,80}warungs?|warungs?.{0,80}Bingin/i, what: '빙인 절벽 와룽', since: '2025-07-21', from: 'bali-bingin-uluwatu-pak-gula', mark: /warungs/ },
  { where: 'Manila', name: /relief map/i, what: '리살 공원 대형 지형 모형', since: '2023-01-01', from: 'manila-rizal-park' },
  { where: 'Siem Reap', name: /elephant rides?/i, what: '프놈바켕 코끼리 타기', since: '2020-01-01', from: 'siem-reap-phnom-bakheng-temple' },
  { where: 'Beijing', name: /Foreign Languages? Bookstore/, what: '왕푸징 외문서점', since: '2023-12-01', from: 'beijing-wangfujing-bookstore' },
  { where: 'Hong Kong', name: /Symphony of Lights/, what: '심포니 오브 라이트 빛 공연', since: '2026-11-18', from: 'tsim-sha-tsui-tsim-sha-tsui-promenade' },
  { where: 'Osaka', name: /Glico/, what: '도톤보리 글리코 간판(새 간판 공사)', since: '2026-12-01', until: '2027-05-31', from: 'osaka-dotonbori' },
  { where: 'Perth', name: /Arthur Fairall/, what: '아서 페어럴 놀이터', since: '2025-01-01', from: 'perth-kings-park-and-botanic-garden' },
  { where: 'Luxor', name: /tomb of Nefertari|Nefertari['’]s tomb|QV ?66/i, what: '네페르타리 무덤(QV66)', since: '2024-03-05', from: 'luxor-valley-of-the-queens' },
  // 2027-01-02: 행사·식당 글이 권하던 "근처 명소"가 글을 쓴 뒤에 닫힌 것들
  { where: 'London', name: /Royal Observatory/, what: '그리니치 왕립 천문대(공사)', since: '2026-11-02', until: '2028-04-30', from: 'london-enhypen-world-tour-blood-saga-in-london' },
  { where: 'Singapore', name: /Satay by the Bay/, what: '사테 바이 더 베이', since: '2026-10-01', from: 'singapore-evo-singapore-2027-with-tekken-world-tour-global-finals' },
  { where: 'San Francisco', name: /Hyde Street Pier/, what: '하이드 스트리트 부두(재건축)', since: '2026-06-01', from: 'san-francisco-the-buena-vista' },
  { where: 'Makassar', name: /Fort Rotterdam|La Galigo/, unless: /(?:walk from|toward|compared to|same as|straight to|passing through for) Fort Rotterdam|Fort Rotterdam is downtown/, what: '로테르담 요새와 라 갈리고 박물관(복원 공사)', since: '2026-11-05', from: 'makassar-pantai-losari' },
  { where: 'Medan', name: /Maimun Palace|Istana Maimun/, what: '마이문 궁전(복원 공사)', since: '2026-11-07', until: '2027-02-28', from: 'medan-rahmat-international-wildlife-museum-gallery' },
  { where: 'South Korea', name: /\bSRT\b/, unless: /under the name SRT/, what: 'SRT 열차(KTX 로 합침)', since: '2026-09-01', from: 'seoul-korea-seoul-marathon-for-wildfire-prevention' },
  { where: 'Tashkent', name: /Museum of (?:Fine )?Arts of Uzbekistan|Uzbekistan State Museum of Arts?/, what: '우즈베키스탄 국립미술관(공사)', since: '2023-07-03', from: 'tashkent-savitsky-s-diaries-multimedia-art-exhibition' },
  { where: 'Calgary', name: /Glenbow/, what: '글렌보 미술관(재건축)', since: '2021-08-30', until: '2027-08-31', from: 'calgary-devonian-gardens' },
  // 닫는 날이 아직 오지 않은 것: 그날이 오면 저절로 잡는다
  { where: 'Singapore', name: /Marina Square/, what: '마리나 스퀘어 쇼핑몰', since: '2027-04-01', from: 'singapore-eoy-j-culture-festival-cosplay-festival' },
  { where: 'Sapporo', name: /Hitsujigaoka/, what: '히쓰지가오카 전망대(재건축)', since: '2027-04-01', until: '2028-06-30', from: 'https://www.hitsujigaoka.jp/wp-content/uploads/2026/05/kyugyo_release.pdf' },
  { where: 'Kanazawa', name: /21st Century Museum/, what: '가나자와 21세기 미술관(대규모 보수)', since: '2027-05-06', until: '2028-03-31', from: 'https://kumanichi.com/articles/2000270' },
  { where: 'Tokyo', name: /Mori Art Museum/, what: '모리미술관(공사)', since: '2027-09-24', until: '2028-04-30', from: 'tokyo-oxomoco' },
];

// "없어졌다"고 말하는 낱말. 같은 문장이나 바로 앞뒤 문장에 하나라도 있으면 글은 이미 사실을 말하고 있다.
const SAYS_SO = /\b(?:clos(?:ed|es|ing|ure)|shut|ended|stopped|no longer|demolish(?:ed)?|discontinued|gone|banned|removed|replaced|former(?:ly)?|used to|older guide\w*|torn down|ceased|defunct|cleared|retired|renovation|restoration|reopen\w*|being rebuilt|switched off|older photos|final (?:performance|show))\b/i;

const sentences = (text) => String(text).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

/** 글 한 편에서, 이미 없어진 것을 지금 있는 것처럼 말하는 문장. end = 행사 글이면 끝나는 날(그 전에 있던 것은 맞다). */
export function goneMentions({ region, country, text, today, end = null }, rows = GONE) {
  const hits = [];
  const list = sentences(text);
  for (const row of rows) {
    if (row.where !== region && row.where !== country) continue;
    if (row.until && today > row.until) continue;
    if (end && end < row.since) continue;
    // 아직 닫지 않은 것은 닫는 날까지 맞는 말이다. 다만 그 뒤에 열리는 행사 글이면 지금부터 틀린 안내다.
    if (row.since > today && !end) continue;
    list.forEach((s, i) => {
      if (!row.name.test(s) || row.unless?.test(s)) return;
      if ([list[i - 1], s, list[i + 1]].some((x) => x && SAYS_SO.test(x))) return;
      hits.push({ row, sentence: s });
    });
  }
  return hits;
}
