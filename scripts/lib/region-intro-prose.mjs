// How a city intro (src/i18n/regions.json) has to read, in five languages.
//
// These three fields are the first thing on /regions/<city>/, and nothing read
// them after the model wrote them. On 2026-12-25 the store held: 1,106 Korean and
// 686 Japanese fields in the plain style of a school report (한다 / である) under a
// page that speaks politely, some of them switching halfway; 890 English fields with
// "Plan on ~2-3 days" and "roughly ~1 hour" (the prompt asked for the "~"); 1,081
// Chinese fields with a half-width comma between two characters; nine that talked
// about themselves ("This hub covers ~2 days"); and the word GETTING_PLACEHOLDER at
// the end of Hai Phong's Korean text, live.
//
// tidyIntro() makes the repairs that need no judgement. introFaults() names what is
// left, and the generator asks again. The whole store is held to both by
// region-intro-prose.test.mjs, whichever script writes it next.
import { dashLine } from './dash-prose.mjs';
import { fixPunctuation, BODY_MARKS } from './cjk-punctuation.mjs';
import { rudeSentences } from './register.mjs';
import { translatorTalk } from './translator-talk.mjs';

const WORD = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const small = (n) => /^\d+$/.test(n) && Number(n) >= 1 && Number(n) <= 10;
const capAt = (s, at, text) => (/(?:^|[.!?]["'”’)]?\s+)$/.test(s.slice(0, at)) ? text[0].toUpperCase() + text.slice(1) : text);

// The sentence has already said "about", or sets the figure as a limit.
const SAID = /\b(?:about|around|roughly|approximately|nearly|almost|some|under|over|than|least|most|only|just|as|to|another|extra|every|within|typically|usually|often|generally)\s(?:an?\s|the\s)?$/i;
/** English: "Plan on ~2-3 days", "roughly ~40 minutes" -> the way a person writes it. */
export function plainEnglishAmounts(text) {
  let s = String(text);
  // Two to three days: short stays in words, with or without the "~".
  s = s.replace(/(?:~\s?)?(?<![\d.,-])\b(\d{1,2})\s?(?:-|–|to)\s?~?(\d{1,2})[ -](days?|nights?|weeks?)\b/g, (m, a, b, unit, at) =>
    (small(a) && small(b) ? capAt(s, at, `${WORD[a]} to ${WORD[b]} ${unit}`) : m.replace(/~\s?/g, '')));
  s = s.replace(/~\s?(\d{1,2})[ -](days?|nights?|weeks?)\b/g, (m, a, unit, at) => {
    if (!small(a)) return `about ${a} ${unit}`;
    return capAt(s, at, a === '1' || SAID.test(s.slice(0, at)) ? `${WORD[a]} ${unit}` : `about ${WORD[a]} ${unit}`);
  });
  // A range is an estimate already: "~40-60 minutes" -> "40 to 60 minutes", "a ~40-60 minute ride" -> "a 40–60 minute ride".
  s = s.replace(/~\s?(\d+(?:[.,]\d+)?)\s?(?:-|–|to)\s?~?(\d+(?:[.,]\d+)?)([ -]?)(minute|hour|km|kilometre|kilometer|metre|meter|mile|day|night)\b(?!s)/g,
    (m, a, b, gap, unit) => (unit === 'km' ? `${a} to ${b} ${unit}` : `${a}–${b} ${unit}`));
  s = s.replace(/~\s?(\d+(?:[.,]\d+)?)(h\d*|\s?hrs?|\s?hours?|\s?minutes?|\s?mins?)?\s?(?:-|–|to)\s?~?(\d+(?:[.,]\d+)?)/g, (m, a, u, b) => `${a}${u ?? ''} to ${b}`);
  s = s.replace(/~\s?(?=a few\b)/g, '');
  // A single figure keeps one "about", never two.
  s = s.replace(/~\s?(?=\d)/g, (m, at) => {
    const before = s.slice(0, at);
    if (SAID.test(before) || /\b(?:a|an|the)\s(?:short|quick|scenic|easy|direct|simple|brief|further|similar|longer|shorter)\s$/i.test(before)) return '';
    if (/\b(?:a|an|the|its|this|that)\s$/i.test(before)) return 'roughly ';
    return capAt(s, at, 'about ');
  });
  return s;
}

const ES_FEM = /^\s?\d+(?:[.,]\d+)?(?:\s?(?:-|–|a|o)\s?~?\d+(?:[.,]\d+)?)?(?:\s(?:horas?|noches?|semanas?|millas?|paradas?)|\s?h(?![a-z]))/;
/** Spanish: "(~40 minutos" -> "(unos 40 minutos"; "entre ~1 y 2 horas" -> "entre 1 y 2 horas". */
export function plainSpanishAmounts(text) {
  const s = String(text);
  return s.replace(/~\s?(?=\d)/g, (m, at) => {
    const before = s.slice(0, at), after = s.slice(at + m.length);
    if (/(?<![\p{L}])(?:unos|unas|aproximadamente|alrededor de|cerca de|casi|apenas|entre|menos de|más de|de|a|y|o|solo|sólo|los|las|últimos|últimas|con|hasta|otros|otras|al menos)\s$/iu.test(before)) return '';
    if (/^1 (?:día|hora|noche|semana)\b/.test(after)) return '';
    return capAt(s, at, ES_FEM.test(after) ? 'unas ' : 'unos ');
  });
}

const FULL = { ',': '，', ';': '；', ':': '：', '!': '！', '?': '？' };
/**
 * Chinese: every mark that belongs to the Chinese sentence is full-width, also beside a
 * code or a number: "机场(AUH),再换乘" -> "机场（AUH），再换乘". 2,109 and 10:30 stay.
 */
export function fullWidthChinese(text) {
  let s = fixPunctuation(text, BODY_MARKS).text;
  s = s.replace(/"([^"]*)"/g, (m, inner, at) => {
    const beside = s.slice(0, at).slice(-1) + inner + s.slice(at + m.length, at + m.length + 1);
    return /\p{Script=Han}/u.test(beside) ? `“${inner}”` : m;
  });
  s = s.replace(/\s?\(([^()]*)\)\s?/g, (m, inner, at) => {
    const left = s.slice(0, at).slice(-1), right = s.slice(at + m.length, at + m.length + 1);
    return /[\p{Script=Han}”》」）]/u.test(left) || /\p{Script=Han}/u.test(inner + right) ? `（${inner}）` : m;
  });
  s = s.replace(/(?<=[\p{Script=Han}）”》」])[,;:!?][ \t]*(?=[\p{Script=Han}A-Za-z0-9“"（《「]|\s*$)/gu, (m) => FULL[m[0]]);
  s = s.replace(/(?<=[\p{Script=Han}）”》」])\.(?=\s*$)/gu, '。');
  s = s.replace(/(?<=[A-Za-z0-9%")])[,;:!?][ \t]*(?=[\p{Script=Han}“（《「])/gu, (m) => FULL[m[0]]);
  return s;
}

/** The repairs that need no judgement, for one field. Facts and words stay. */
export function tidyIntro(text, lang) {
  let s = String(text).trim();
  if (lang === 'en') s = plainEnglishAmounts(s);
  if (lang === 'es') s = plainSpanishAmounts(s);
  if (lang === 'zh') s = fullWidthChinese(s);
  // One range mark per language: 2~3日, マドリード~アンダイエ間 and 4～5日 stood side by side.
  if (lang === 'ja') s = s.replace(/(?<=\S)\s?[~～]\s?(?=\S)/g, '〜');
  if (lang === 'zh') s = s.replace(/(?<=\S)~(?=\d)/g, '～');
  if (lang !== 'zh') s = dashLine(s, lang);
  return s;
}

/** Words a generator leaves behind when a field was never filled in. */
export const LEFTOVER = /\b[A-Z]+_[A-Z_]+\b|\b(?:PLACEHOLDER|LOREM IPSUM|TODO|FIXME)\b|\{\{|\}\}|\bundefined\b/;
// The intro is about the city, never about this page or the guides on it.
const SELF = {
  en: /\b(?:this|these|its|our|most)\s+(?:hub|page|site|guides?)(?:['’]s)?\b(?!\s+(?:tours?|books?))/i,
  ko: /이 (?:허브|가이드|페이지|사이트|안내서)|수록된 가이드|여행 가이드(?:는|들|에서)/u,
  ja: /(?:この|本|当)(?:ハブ|ガイド|ページ|サイト)|掲載されている(?:ガイド|記事)/u,
  es: /\b(?:este|esta|estas|estos|nuestr[ao]s?)\s+(?:hub|gu[ií]as?|página|sitio|centro abarca)\b|\bsus guías\b|\bla mayoría de las guías\b/iu,
  // 熊本站 is Kumamoto Station; only a 本站 that starts a phrase means this site.
  zh: /本(?:指南|攻略|页|专题|枢纽|系列|旅行中心)|(?<!\p{Script=Han})本站|这些(?:指南|攻略)|其攻略/u,
};

// "캄포트으로", "캄포트은" (2026-12-25): the particle follows the last sound of the word.
// 지은, 나을, 모은 are verbs, 수은 and 시은 whole words: those endings are left alone.
const VERB_EUL = /(?:나|지|부|이|그|저|주|자|모)[은을]$/u;
const NOUN_EUL = /(?:가을|마을|노을|고을)$/u;
/** The first Korean word whose particle does not fit its last syllable, or null. */
export function wrongParticle(text) {
  const s = String(text).replace(/\*\*/g, '').replace(/\([^()]*\)/g, '');
  for (const [w] of s.matchAll(/[가-힣]{2,}(?=[\s,.!?·]|$)/g)) {
    const tail = (n) => (w.charCodeAt(w.length - 1 - n) - 0xac00) % 28;
    if (w.endsWith('으로') && w.length > 2 && [0, 8].includes(tail(2))) return w;
    if (/[은을]$/.test(w) && w.length > 2 && tail(1) === 0 && !VERB_EUL.test(w) && !NOUN_EUL.test(w)) return w;
    if (w.endsWith('를') && tail(1) !== 0 && !w.endsWith('들를')) return w;
  }
  return null;
}

/** What a field still has wrong after tidyIntro, as short English reasons; empty when it may be stored. */
export function introFaults(text, lang) {
  const s = String(text ?? '');
  const out = [];
  const junk = LEFTOVER.exec(s);
  if (junk) out.push(`leftover "${junk[0]}"`);
  const self = SELF[lang]?.exec(s);
  if (self) out.push(`talks about itself: "${self[0]}"`);
  const talk = translatorTalk(s, lang);
  if (talk.length) out.push(`argues with itself: "${talk[0]}"`);
  const rude = rudeSentences(s, lang);
  if (rude.length) out.push(`plain style: "${rude[0].slice(-40)}"`);
  if (s.includes('~') && (lang === 'en' || lang === 'es')) out.push('"~" before a number');
  const josa = lang === 'ko' ? wrongParticle(s) : null;
  if (josa) out.push(`wrong particle: "${josa}"`);
  if (lang === 'zh' && fullWidthChinese(s) !== s) out.push('half-width punctuation');
  if ((lang === 'en' || lang === 'ko' || lang === 'ja') && /[—―]/.test(s)) out.push('long dash');
  return out;
}
