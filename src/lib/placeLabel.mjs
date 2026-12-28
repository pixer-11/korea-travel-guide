// ─────────────────────────────────────────────────────────────
//  A PLACE NAME, NOT AN ARTICLE HEADLINE.
//
//  The when-to-go quiet lists and the itinerary stop lists show places. The
//  post title is "<place>: <region> Travel Guide (4.7★)", so both trimmed it
//  with `.split(/[:—]/)[0]` — which works in English and Spanish and fails in
//  ko/ja/zh for two reasons at once:
//
//    · the separator is FULL-WIDTH there — 「巴戎寺：暹粒旅行指南（4.8星）」 —
//      and U+FF1A is not U+003A.
//    · often there is no separator at all: 「東京タワー旅行ガイド」,
//      「나라 공원(Nara Park) 여행 가이드」.
//
//  Measured 2026-09-10, before this existed: zh printed the whole headline on
//  80 of 120 when-to-go entries and 42 of 50 itinerary stops; ja 39 and 16; ko
//  16 and 12; en and es zero, which is why it went unnoticed. One stop even
//  contradicted the rating chip beside it — 「카통 파크 여행 가이드 (4.1★)」
//  next to ★4.2, because the leaked headline carried an older snapshot.
// ─────────────────────────────────────────────────────────────

// Half- and full-width separators, in the order a title uses them.
const SEPARATORS = /[:\uff1a\u2014\u2013\uff5c|]/;

// What each language appends to a place name to make an article title. Longest
// first: 완전 가이드 must be tried before 가이드.
const SUFFIXES = {
  // The sightseeing forms added 2026-12-28: with only ガイド and 攻略 cut off, the home's
  // picture of a day named its places 「東京スカイツリー観光」 and 「卢克索神庙旅行」, and
  // so did about 190 chips, stops and cards. Not グルメ or 美食: what is left of
  // 「巴厘岛美食指南」 would be the island.
  ko: ['여행 가이드', '방문 가이드', '완전 가이드', '완벽 가이드', '가이드'],
  ja: ['の旅行ガイド', '旅行ガイド', 'の観光ガイド', '観光ガイド', '訪問ガイド', '完全ガイド', '徹底ガイド', 'ガイド'],
  // 攻略 forms added 2026-09-24: 「契迪龙寺完全攻略」「曼谷国际舞蹈与音乐节全攻略(曼谷)」
  // printed whole on the country hub's city cards and event list.
  zh: ['完全旅行指南', '旅行指南', '旅游指南', '游览指南', '游玩指南', '参观指南', '观光指南', '探店指南', '完全指南', '完整指南',
    '旅行攻略', '旅游攻略', '游玩攻略', '完全攻略', '全攻略', '攻略', '指南'],
  es: ['Guía de viaje', 'Guía'],
  en: ['Travel Guide', 'Guide'],
};

// A trailing rating, in either width: (4.7★) （評価4.7★） （4.8星）
const TRAILING_RATING = /[(\uff08][^)\uff09]*[\u2605\u661f][^)\uff09]*[)\uff09]\s*$/;

/**
 * The place name a list should show, given a post title.
 * @param {string} title  the post title, already localized
 * @param {string} lang   en | ko | ja | es | zh
 */
// A trailing "(City)" AFTER the suffix: 「大相撲九月場所(秋場所)完全ガイド(東京)」.
// Only removed when a known suffix sits right in front of it — 「(秋場所)」 in
// the middle of that same title is part of the event's name and stays.
const TRAILING_PAREN = /\s*[(（][^()（）]*[)）]\s*$/;

export function shortPlaceLabel(title, lang) {
  let out = String(title ?? '').split(SEPARATORS)[0].trim();
  out = out.replace(TRAILING_RATING, '').trim();
  const bare = out.replace(TRAILING_PAREN, '').trim();
  if (bare !== out && (SUFFIXES[lang] ?? []).some((s) => bare.endsWith(s) && bare.length > s.length)) out = bare;
  for (const suffix of SUFFIXES[lang] ?? []) {
    if (!out.endsWith(suffix)) continue;
    const cut = out.slice(0, -suffix.length).trim();
    // Never trim away the whole label: a place actually called "가이드" keeps it.
    if (cut) out = cut;
    break;
  }
  return out.replace(TRAILING_RATING, '').trim();
}

// ─────────────────────────────────────────────────────────────
//  THE CITY IN FRONT OF THE COLON.
//
//  A translation now and then turns "Yakiuo Ishikawa: Ho Chi Minh City Travel
//  Guide" round into 「호찌민 여행 가이드: 야키우오 이시카와」. shortPlaceLabel
//  then reads the city as the place, and the in-body linker (body-links.mjs)
//  sent the first "호찌민" on every Korean page in Vietnam to a sushi bar
//  (found 2026-10-20 by the owner on a fresh guide). 57 titles across ko, ja,
//  zh and es had the city in front.
//
//  The city cannot be told from the title alone — 「페낭 식물원 여행 가이드:
//  …」 puts the PLACE in front and is fine — so both helpers below take the
//  set of names this region goes by (regionNamesFor).
// ─────────────────────────────────────────────────────────────

// Only the long travel-guide suffix marks a reversed title: 「巴厘岛美食指南：…」
// is a food guide with a subtitle, not a city.
const TRAVEL_GUIDE = { ko: ['여행 가이드'], ja: ['旅行ガイド'], zh: ['旅行指南', '旅游指南'] };

const RATING_INSIDE = /^(.*?)\s*[(（]([^()（）]*?)[,，、]\s*([0-9][.,][0-9]\s*[★星])\s*[)）]\s*$/u;

/**
 * The city part of a normal "<place>: <city> Travel Guide" title, or ''.
 * Siblings' titles are where the translated city name actually lives: the
 * place table says 호치민 while the guides say 호찌민.
 */
export function guideTitleRegion(title, lang) {
  const t = String(title ?? '').replace(TRAILING_RATING, '').trim();
  const m = t.match(SEPARATORS);
  if (!m) return '';
  const tail = t.slice(m.index + 1).trim();
  for (const suffix of SUFFIXES[lang] ?? []) {
    const low = tail.toLowerCase(), s = suffix.toLowerCase();
    if (!low.endsWith(s)) continue;
    let city = tail.slice(0, -suffix.length).trim();
    if (lang === 'es') city = city.replace(/^de\s+/i, '').trim();
    return city;
  }
  // es reads "guía de viaje de Berlín": the suffix comes first.
  if (lang === 'es') {
    const es = tail.match(/^gu[ií]a(?: de viaje)?\s+de\s+(.+)$/i);
    if (es) return es[1].trim();
  }
  return '';
}

/**
 * The name for a card. Same as shortPlaceLabel, except that a title turned
 * round by its translation keeps its full length: 「호찌민 여행 가이드: 야키우오
 * 이시카와」 cut at the colon names the city instead of the restaurant.
 */
export function cardPlaceLabel(title, lang) {
  const full = String(title ?? '').trim();
  const head = full.split(SEPARATORS)[0].trim();
  const turned = (TRAVEL_GUIDE[lang] ?? []).some((s) => head.endsWith(s)) || (lang === 'es' && /^gu[ií]a\b/i.test(head));
  return turned && head !== full ? full : shortPlaceLabel(full, lang) || full;
}

// The half of a title that says "this is a guide", in each language. Matched on
// the text after the last colon, with its "(City)" and rating taken off.
const STOCK_TAIL = {
  en: /(?:travel guide|\bguide|tickets?(?: & |, | and )venue|where to eat(?: in .+)?|what to know(?: .+)?)$/i,
  ko: /(?:가이드|안내|일정|티켓|입장권|공연장|경기장|장소|개최지|맛집|식사할 곳|먹을 곳|알아둘 (?:것|점|사항)|총정리|탐방|(?:알아 ?두면 좋은|알아야 할) .{1,6})$/,
  ja: /(?:ガイド|案内|まとめ|日程|チケット|会場|開催地|情報|グルメ|レストラン|食べる|知っておきたいこと)$/,
  zh: /(?:指南|攻略|场地|场馆|会场|起点|门票|地点|须知|信息(?:一览)?|哪里吃|餐厅推荐|美食推荐)$/,
  es: /(?:^\s*gu[ií]a\b.*|entradas y (?:recinto|sede|lugar)|(?:sedes?|recinto|lugar|circuito|sala|estadio)|d[oó]nde comer(?: en .+)?|lo esencial|lo que (?:hay|hab[ií]a|conviene|debes|necesitas) .+)$/i,
};
// Everything a stock tail says besides the city. What is left once these are gone is
// the city, or part of the guide's own name: 「밀리: 스카이 다이닝 & 바 싱가포르 여행 가이드」.
const STOCK_WORDS = {
  en: /travel guide|\bguide\b|dates|tickets?|venue|registration|where to eat|what to know|\bin\b|\band\b|[&,]/gi,
  ko: /여행|완전|맛집|가이드|안내|일정|날짜|티켓|입장권|예매|참가 ?신청|공연장?|경기장|행사장|장소|개최지?|식사할 곳|먹을 곳|알아둘 (?:것|점|사항)|알아 ?두면 좋은.*|알아야 할.*|총정리|정보|탐방|에서|및|[·,&]/g,
  ja: /旅行|完全|グルメ|ガイド|案内|まとめ|開催|日程|日時|チケット|会場|開催地|情報|参加方法|申込み?|エントリー|公演|レストラン|食べる|基本|知っておきたいこと|で|の|と|[・、,＆&]/g,
  zh: /旅行|旅游|美食|完全|完整|餐厅|推荐|指南|攻略|日期|赛期|时间|日程|报名|门票|场地|场馆|会场|地点|赛事|起点|须知|信息|一览|哪里吃|与|和|及|、|[,，&]/g,
  es: /gu[ií]a(?: de viaje| gastron[oó]mica| completa)?|fechas|entradas|inscripci[oó]n|sedes?|recinto|lugar|circuito|sala|estadio|d[oó]nde comer|lo esencial|lo que .*|\b(?:de|del|en|y)\b|[,&]/gi,
};
const onlyACity = (tail, lang, head) => {
  const left = tail.replace(STOCK_WORDS[lang], ' ').replace(/\s+/g, ' ').trim();
  if (/[A-Za-z]/.test(left) && !['en', 'es'].includes(lang)) return false;
  if (/[^\p{L}\p{M}\s'’.\-－ー=＝・]/u.test(left)) return false;
  // A name with a colon of its own may run past the last one: "… Episode 1: Zero Frontier en España".
  if (left && /[:\uff1a]/.test(head)) return false;
  const words = left ? left.split(' ').length : 0;
  // A dates-and-tickets tail names one city at most; more words are the show's own subtitle.
  const event = /일정|티켓|공연|dates|tickets|fechas|entradas/i.test(tail);
  if (/\bgira\b|\btour\b/i.test(tail)) return false;
  if (lang === 'ko' && event) return words <= 1;
  return lang === 'ja' || lang === 'zh' ? left.length <= 10 : words <= (lang === 'ko' ? 3 : 5);
};
const LAST_COLON = /^(.*\S)\s*[:\uff1a](?!.*[:\uff1a])\s*(.+)$/su;

/**
 * What a card calls its guide. The page's own title is written for a search
 * result ("Temple Of Literature: Hanoi Travel Guide (4.6★)"); under a photo,
 * beside the city and the rating, half of it is said twice (2026-12-23).
 * Unlike shortPlaceLabel it never cuts at a dash or an earlier colon, so
 * 「CIPUTRA HANOI – YONEX SUNRISE …」 and 「UFC Fight Night: A vs B」 stay whole,
 * and a tail that says something of its own stays too.
 */
export function cardHeading(title, lang) {
  const full = String(title ?? '').trim();
  const plain = full.replace(TRAILING_RATING, '').trim() || full;
  const m = plain.match(LAST_COLON);
  if (!m) {
    const bare = plain.replace(TRAILING_PAREN, '').trim();
    const base = (SUFFIXES[lang] ?? []).some((s) => bare.endsWith(s)) ? bare : plain;
    const suffix = (SUFFIXES[lang] ?? []).find((s) => base.endsWith(s) && base.length > s.length);
    return (suffix && base.slice(0, -suffix.length).trim()) || plain;
  }
  const [, head, rest] = m;
  const tail = rest.replace(TRAILING_PAREN, '').trim() || rest;
  const turned = (TRAVEL_GUIDE[lang] ?? []).some((s) => head.endsWith(s)) || (lang === 'es' && /^gu[ií]a\b/i.test(head));
  const lopsided = [/[(（]/g, /[)）]/g, /[[［「『《“]/g, /[\]］」』》”]/g].map((r) => (head.match(r) ?? []).length);
  const open = lopsided[0] !== lopsided[1] || lopsided[2] !== lopsided[3] || (head.match(/"/g) ?? []).length % 2 === 1 || (head.match(/(?<![\p{L}\p{N}])'/gu) ?? []).length > (head.match(/'(?![\p{L}\p{N}])|'(?=[가-힣])/gu) ?? []).length;
  if (turned || open || !STOCK_TAIL[lang]?.test(tail) || !onlyACity(tail, lang, head)) return plain;
  const suffix = (SUFFIXES[lang] ?? []).find((s) => head.endsWith(s) && head.length > s.length);
  return (suffix && head.slice(0, -suffix.length).trim()) || head;
}

/** Every name a region goes by, lower-cased, for one language. */
export function regionNamesFor(names) {
  return new Set([...names].filter(Boolean).map((n) => String(n).trim().toLowerCase()).filter(Boolean));
}

/**
 * 「<city> 여행 가이드: <place>」 → 「<place>: <city> 여행 가이드」, or null when the
 * title is not that shape. `cityNames` from regionNamesFor; es titles that open
 * on the bare suffix ("Guía de viaje: X") are turned round with `cityLabel`.
 */
export function unreverseGuideTitle(title, lang, cityNames, cityLabel = '', { aboutCity = false } = {}) {
  // The guide IS the city (「下龙湾旅行指南：如何游览越南下龙湾」): the tail is a
  // subtitle and the head already names the place. Decided by the caller from
  // the English source (isAboutCity), not guessed from the tail: 「바스 여행
  // 가이드: 로만 바스」 carries the city inside the place's own name.
  if (aboutCity) return null;
  const raw = String(title ?? '');
  const m = raw.match(SEPARATORS);
  if (!m) return null;
  const head = raw.slice(0, m.index).trim();
  let rest = raw.slice(m.index + 1).trim();
  let rating = '';
  const inside = rest.match(RATING_INSIDE);
  const tr = inside ? null : rest.match(TRAILING_RATING);
  if (tr) { rating = tr[0].trim(); rest = rest.slice(0, tr.index).trim(); }
  if (inside) { rest = `${inside[1]}${lang === 'ko' || lang === 'es' ? ' (' : '（'}${inside[2].trim()}${lang === 'ko' || lang === 'es' ? ')' : '）'}`; rating = lang === 'ko' || lang === 'es' ? `(${inside[3]})` : `（${inside[3]}）`; }
  if (!rest) return null;
  const sep = lang === 'ja' || lang === 'zh' ? '：' : ': ';
  const gap = rating ? (lang === 'ja' || lang === 'zh' ? '' : ' ') : '';
  if (lang === 'es' && /^gu[ií]a de viaje$/i.test(head)) {
    return `${rest}${sep}guía de viaje${cityLabel ? ` de ${cityLabel}` : ''}${gap}${rating}`;
  }
  for (const suffix of TRAVEL_GUIDE[lang] ?? []) {
    if (!head.toLowerCase().endsWith(suffix.toLowerCase())) continue;
    let city = head.slice(0, -suffix.length).trim();
    // 「ナントの旅行ガイド」: the stray の goes with the turn.
    const ja = lang === 'ja' && city.endsWith('の');
    if (ja) city = city.slice(0, -1);
    if (!city || !cityNames.has(city.toLowerCase())) return null;
    return `${rest}${sep}${ja ? city + suffix : head}${gap}${rating}`;
  }
  return null;
}

// Generic words that do not tell two names apart: "Phi Phi Islands" and
// "Koh Phi Phi", "Halong Bay" and "Ha Long Bay" are one place.
const GENERIC = /\b(the|koh|ko|islands?|bay|city|town|old|province)\b/g;
const bare = (s) => String(s ?? '').toLowerCase().replace(GENERIC, '').replace(/[^\p{L}\p{N}]/gu, '');

/** Is this guide about its region itself? From the ENGLISH title and region. */
export function isAboutCity(englishTitle, region) {
  const place = bare(shortPlaceLabel(englishTitle, 'en'));
  const city = bare(region);
  return !!place && !!city && place === city;
}