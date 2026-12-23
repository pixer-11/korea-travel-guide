// The SHORT name an event row wears on the events hubs, in the page's language.
//
// Every card on /events/ used to print the whole SEO headline —
// "Céline Dion Paris Residency: Dates, Tickets & Venue (Paris)" — and then the
// city and country again underneath. The row already shows the city, the
// country and the dates, so the headline's tail is the same facts said twice
// (events redesign, 2026-09-24).
//
// English goes through eventSchemaName (the one the Event JSON-LD uses) and
// then the generic rules below. The translated titles are free translations —
// "셀린 디온 파리 레지던시: 일정, 티켓, 공연장 안내 (파리)", "BTS世界巡演——阿灵顿站须知（阿灵顿）"
// — so each language gets its own list of the boilerplate its titles end in.
//
// The rules only ever REMOVE a tail that is recognisably boilerplate. A title
// they do not recognise is returned whole: a long name is a cosmetic problem,
// a name cut in the wrong place ("罗兰・加洛斯之外的顶级赛事" — "the top event
// besides Roland-Garros" — for the Shanghai Masters) is a wrong one.
import { eventSchemaName } from './eventName.mjs';

// Separators a title's name/tail split can use.
const SEPS = ['｜', '——', ' — ', ' – ', ' - ', '：', ': ', ':', ', ', '，'];

// A tail after a separator is cut only when it STARTS like boilerplate.
const TAIL_START = {
  en: /^(?:what to know|dates\b|tickets\b|circuit location|a visitor|complete guide|ultimate guide|venue\b)/i,
  ko: /^(?:(?:대회|공연|경기|행사)\s?(?:일정|날짜|정보)|[^:,]{1,12}\s?(?:공연|경기|행사)\s?(?:일정|날짜|정보)|[^:,]{1,12}\s개최 정보|서킷 위치|미리 알아|알아|이것만은|참고|일정|티켓|날짜|공연 일정|공연 날짜|행사 일정|개최|안내|완벽|완전 정리|총정리|가이드|정보)/,
  ja: /^(?:事前に知って|知って|サーキットの場所|日程|大会日|開催|会期|公演日|チケット|会場|観戦|公演日程|公演情報|完全ガイド|徹底ガイド|基礎知識|情報)/,
  // "con fechas, entradas y recinto" is one tail: without "con" the cut fell on
  // the comma before "entradas" and left "…en España, con fechas" (11-03).
  es: /^(?:ubicaci[oó]n del circuito|(?:todo )?lo que|lo esencial\b|(?:con )?(?:fechas?|entradas|boletos)|recinto|sede|gu[ií]a)/i,
  zh: /^(?:[^：:，,、]{0,8}?(?:站|场|赛事)?(?:日期|时间|展期|演出日期|你需要|须知|观赛指南|观演指南|场次须知)|赛道位置|活动要点|要点一览|赛事须知|赛期|日程|会期|日期|时间|门票|场馆|场地|赛程|赛事日期|演出日期|演出时间|举办日期|举办地|展期|场次|名额|观展|观演|观赛|出行|行前|预告|你需要|需要|须知|全攻略|攻略|指南|看点|\d{4}年时间)/,
};

// Boilerplate glued to the END of a title with no separator
// ("포스트 말론 마닐라 공연 총정리", "大相撲九月場所(秋場所)完全ガイド").
const END_PHRASE = {
  en: null,
  // "…스페인 공연 일정·티켓·공연장 안내" — the boilerplate glued with middle dots
  // once the colon inside a quoted tour name is (rightly) not a cut point.
  ko: /\s*(?:일정\s?[·・,，]\s?티켓\s?[·・,，]\s?(?:공연장|경기장|행사장|개최\s?장소)(?:\s?(?:안내|정보))?|완벽 가이드|완벽 정리|완전 정리|핵심 정리|한눈에 보기|총정리|알아두기|참고 정보|가이드|안내)$/,
  // "…の開催日程・チケット・会場", "…の会期・チケット・会場" — the dot-joined form,
  // as in Korean; it reached the home cards whole (11-03).
  ja: /\s*(?:の?(?:開催|公演)?(?:日程|会期)\s?[・、,，]\s?チケット\s?[・、,，]\s?(?:会場|開催地)(?:ガイド|情報|案内|まとめ)?|について知っておきたいこと|で知っておきたいこと|知っておきたいこと|開催情報まとめ|開催情報|情報まとめ|完全ガイド|徹底ガイド|基本ガイド|観戦ガイド|ガイド|基礎知識|まとめ|について|とは)$/,
  es: null,
  zh: /\s*(?:(?:日期|时间|展期|会期|赛期)[、与和及]\s?门票[、与和及]\s?(?:场馆|场地|会场|地点)|需要了解的信息|看点全解|看点全知道|(?:活动)?要点一览|预告须知|(?:参观|观赛|观演|观展|参赛|出行|行前)?(?:完全指南|攻略指南|全攻略|指南|须知|需知))$/,
};

// What is still left standing at the end: a list that opens with the word for
// "schedule" ("일정·입장권·행사장", "の会期・入場・会場"), that word alone where the
// comma after it was the cut ("오클랜드 공연 일정"), and "…の基本情報". They stayed
// on 138 of 1,639 Korean and Japanese rows of the events hubs (2026-12-24).
const SCHEDULE_END = {
  ko: [/\s*일정(?:\s?[·・,，]\s?[^·・,，:—]{1,9}){1,3}$/, /\s+일정$/, /\s+(?:(?:기본|여행|관람)\s)?정보$/],
  ja: [/\s*の?(?:開催日程?|公演日程?|会期|日程)(?:[・、][^・、（(：:]{1,9}){1,3}$/, /(?:の|\s)(?:基本|開催|公演)(?:情報|概要)$/],
};

// A separator inside quotes or brackets is part of the name, not the start of
// a tail: "엔믹스 월드 투어 '에피소드 1: 제로 프론티어' 스페인 공연…" was cut at
// the colon inside the tour title and shipped as "엔믹스 월드 투어 '에피소드 1"
// on /ko/events/ (2026-11-02). A cut is allowed only where every quote and
// bracket opened before it has closed.
// Straight quotes double as apostrophes ("Everyone's", "Don't", "Guns N' Roses",
// "CRYIN'"), so they are counted by position: an OPENING quote follows a space
// or an opening bracket and precedes text; a CLOSING quote follows text and
// precedes a space, punctuation or the end. A mid-word apostrophe is neither.
// The first version counted every ' and stopped 60 good cuts.
const PAIRS = [['(', ')'], ['（', '）'], ['「', '」'], ['『', '』'], ['“', '”'], ['‘', '’'], ['《', '》'], ['【', '】']];
const count = (s, re) => (s.match(re) || []).length;
function balanced(head) {
  // " is never an apostrophe: plain parity.
  if (count(head, /"/g) % 2) return false;
  const opens = count(head, /(?:^|[\s(（「『“])'(?=\S)/g);
  // A closing ' is followed by anything but a Latin letter or digit — "'에피소드
  // 1: 제로 프론티어' 스페인", "「…」" — while "Everyone's" is followed by s.
  const closes = count(head, /(?<=\S)'(?![A-Za-z0-9À-ÿ])/g);
  if (opens > closes) return false;
  for (const [o, c] of PAIRS) if (head.split(o).length > head.split(c).length) return false;
  return true;
}

// A trailing "(City)" / "（城市）" — the row prints the city in its own column.
const TRAILING_PAREN = /\s*[(（][^()（）]*[)）]\s*$/;
// The city after a bar: "…の日程・チケット・会場ガイド｜ホーチミン市".
const TRAILING_BAR = /\s*｜[^｜]{1,14}$/;
const TRAILING_JUNK = /[\s:：、,，·・—–|｜-]+$/;

/**
 * @param {string} title  the title in `lang` (English title when lang is 'en')
 * @param {'en'|'ko'|'ja'|'es'|'zh'} lang
 * @returns {string}
 */
export function eventShortName(title, lang = 'en') {
  const full = String(title ?? '').trim();
  if (!full) return full;
  const L = TAIL_START[lang] ? lang : 'en';
  let s = L === 'en' ? eventSchemaName(full) : full;

  // Only a paren that closes the title AFTER something recognisable is
  // stripped, so try it and keep it only if a boilerplate cut follows.
  const bare = s.replace(TRAILING_PAREN, '');
  const barless = bare.replace(TRAILING_BAR, '');
  const unparen = barless !== bare && [END_PHRASE[L], ...(SCHEDULE_END[L] ?? [])].some((re) => re?.test(barless)) ? barless : bare;
  let cut = false;

  // Every separator position, left to right; cut at the FIRST whose tail
  // starts like boilerplate. The last one is wrong for Korean and Spanish,
  // whose boilerplate is itself a comma list ("일정, 티켓, 공연장 안내").
  const positions = [];
  for (const sep of SEPS) {
    for (let i = unparen.indexOf(sep); i > 0; i = unparen.indexOf(sep, i + 1)) positions.push([i, sep]);
  }
  positions.sort((a, b) => a[0] - b[0] || b[1].length - a[1].length);
  for (const [i, sep] of positions) {
    if (!balanced(unparen.slice(0, i))) continue;
    const tail = unparen.slice(i + sep.length).trim();
    // Or the head has already closed with it: "…（VIFF）指南：富国岛不可错过的音乐盛事".
    if (TAIL_START[L].test(tail) || END_PHRASE[L]?.test(unparen.slice(0, i))) {
      s = unparen.slice(0, i);
      cut = true;
      break;
    }
  }
  if (!cut && END_PHRASE[L]) {
    const t2 = unparen.replace(END_PHRASE[L], '');
    if (t2 !== unparen) {
      s = t2;
      cut = true;
    }
  }
  // After a separator cut the head may itself end in glued boilerplate
  // ("Stray Kids演唱会指南：首尔站…" → "Stray Kids演唱会指南" → "Stray Kids演唱会").
  if (cut && END_PHRASE[L]) s = s.replace(END_PHRASE[L], '');
  const base = cut ? s : unparen;
  const rest = (SCHEDULE_END[L] ?? []).reduce((x, re) => x.replace(re, ''), base);
  if (rest !== base) s = rest;
  s = s.replace(TRAILING_JUNK, '').trim();
  // Never shorter than something a reader can recognise.
  return [...s].length >= 2 ? s : full;
}

// What counts an edition: the year ("2026", "2025/26", "December 2026"), "73rd",
// "제73회", "第73回", "第73届", "73.ª edición de", a leading "LXXIII", "Vol. 9".
// "4th of July" and "5th Avenue" are names, and so are LIV Golf, VIXX and CIX: a leading
// Roman numeral counts an edition only in front of a festival, an open, a congress, two words
// away at most ("VII Elllobregat Open"): "CL at the Seoul Music Festival" is the singer.
const YEAR = String.raw`(?:19|20)\d\d`;
const COUNTED = '[Oo]pen|[Tt]orneo|[Tt]ournament|[Ff]esti\\w+|[Ff]eria|[Ff]air|[Cc]ongres\\w*|[Cc]onferenc\\w+|[Ee]dici[oó]n|[Ee]dition|[Cc]oncurso|[Cc]ertamen|[Cc]ompetition|[Cc]hampionship\\w*|[Cc]ampeonato|[Tt]rofeo|[Tt]rophy|[Mm]emorial|[Mm]uestra|[Ss]al[oó]n|[Jj]ornadas|[Ee]ncuentro\\w*|[Mm]arat\\w+|[Cc]arrera|[Cc]ursa|[Rr]ally|[Bb]iennale|[Bb]ienal|[Gg]ames|[Jj]uegos';
const EDITION = {
  // Last time's bill goes with it: "featuring Jack White, Wet Leg & The Kills".
  en: [/\b\d{1,3}(?:st|nd|rd|th)(?! of\b| ave| str)(?:\s(?:annual|edition(?: of)?|anniversary))?/gi, new RegExp(`^(?!LIV Golf)(?=[IVXLC]{2,}\\s)C{0,3}(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})\\s(?=(?:(?!(?:at|in|on|x|with|live|and|the)\\s)[\\p{L}\\p{N}&'’.-]+\\s){0,2}(?:${COUNTED})\\b)`, 'u'), /\bvol(?:ume|\.)?\s?\d+/gi, /\s(?:featuring|feat\.|ft\.)\s.*$/i],
  ko: [/제?\s?\d{1,3}회(?:째)?/g],
  ja: [/第\s?\d{1,3}回(?:目)?/g],
  es: [/\b\d{1,3}\.?\s?[ºª°]\s?(?:aniversario|edici[oó]n (?:del?|de la|de los)\b)?/gi],
  zh: [/第\s?[\d一二三四五六七八九十百]{1,4}届/g],
};
const YEARS = [
  new RegExp(String.raw`\b(?:January|February|March|April|May|June|July|August|September|October|November|December) (?=${YEAR}\b)`, 'g'),
  new RegExp(String.raw`(?<!\d)${YEAR}(?:\s?[-–/~～]\s?(?:${YEAR}|\d\d))?(?!\d)(?:\s?(?:年?赛季|年度?の?|년도?))?`, 'g'),
];

/**
 * A yearly event's name between two editions. Our guide covered last April's; next
 * April's page may not call it "MEFCC 2026" or "the 73rd".
 * @param {string} name  what eventShortName returned
 */
export function timelessName(name, lang = 'en') {
  // \uE000 stands where something was taken out, until the spaces around it are settled.
  const s = [...YEARS, ...(lang === 'en' ? [] : EDITION[lang] ?? []), ...EDITION.en].reduce((x, re) => x.replace(re, '\uE000'), String(name ?? ''))
    .replace(/[(（\[][\s\uE000]*[)）\]]/g, '\uE000')
    .replace(/\s*\uE000+(?=[(（「『《“])|(?<=[\u3000-\u9fff）])\uE000+(?=[\u3000-\u9fff])/g, '')
    .replace(/[\s\uE000]+/g, ' ')
    .replace(/ (?=[:：,，、)）」』]|['’”"](?:\s|$))/g, '').replace(/([(（「『]) /g, '$1')
    .replace(/^[\s:：,，、·・–—|｜-]+/, '').replace(TRAILING_JUNK, '').trim();
  return [...s].length >= 2 ? s : name;
}
