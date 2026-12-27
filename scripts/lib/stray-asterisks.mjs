// Emphasis marks a reader can see: `*보나 닛(bona nit)*이나`, `**埃尔·格列柯的*《`.
//
// Markdown closes `*…*` only where the letters around it allow, and Korean,
// Japanese and Chinese put a particle straight after the closing mark. 267
// article files were showing their asterisks when this was written
// (2026-12-24); src/lib/remark-cjk-emphasis.mjs is the repair, and this is what
// notices if a page ever shows one again.
//
// Read one text node at a time, so a footnote star in one element never pairs
// with a star in another. An asterisk between Latin letters is a censored word
// ("F**kin' Problems" is the song's own title) and is left alone, and so is a
// number to dial: "*123# or *456#" is how a SIM shows its balance (Codex, 2026-12-24).
const SKIP = /<(script|style|pre|code|textarea)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi;
const ANY_TAG = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:[^>"']|"[^"]*"|'[^']*')*>/g;
const CENSORED = /(?<=[A-Za-z])\*+(?=[A-Za-z])/g;
// Not "**2026**" or "*2026*": a code starts with one star and does not end in one.
const DIALED = /(?<!\*)\*\d(?:[\d*]*\d)?#?(?![\p{L}\p{N}*])/gu;
const BOLD = /\*\*/;
const PAIR = /(?<!\d)\*[^\s*][^*]*\*/; // "5*-rated and 4*-rated" are hotel stars

const EMPHASIS = /(?<![\\*A-Za-z\d])(\*{1,3})(?=[^\s*])([^*\n]{1,160}?)(?<=[^\s*])\1(?![*A-Za-z])/gu;
const QUOTES = { en: ['"', '"'], ko: ["'", "'"], ja: ['「', '」'], es: ['«', '»'], zh: ['“', '”'] };
// In a body "\~" is a tilde. In a field printed as it is the reader sees the backslash:
// "출발 15\~20분 전" in an FAQ answer of the Hidden Bangkok Tours guide (2026-12-28).
const ESCAPED = /\\(?=[~*_#"'`])/g;
const CJK = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * The text of a field that is printed as it is (a description, a quick answer,
 * an FAQ answer) without emphasis marks: nothing turns them into italics there,
 * so the reader saw the stars (31 answers on 24 guides, 2026-12-24). A title
 * gets the quotation marks of its language, a foreign word nothing. The backslash
 * markdown puts before a sign goes too.
 */
export function unstar(s, lang = 'en') {
  if (typeof s !== 'string' || !/[*\\]/.test(s)) return s;
  const [open, close] = QUOTES[lang] ?? QUOTES.en;
  // A number to dial keeps its stars, whatever stands around it: "*123#または*456#".
  s = s.replace(DIALED, (code) => code.replaceAll('*', '\uE001'));
  return s.replace(EMPHASIS, (m, stars, text, at) => {
    if (stars.length > 1) return text; // bold: weight, not a name
    const wrapped = /[(（"'“‘「『《«]$/u.test(s.slice(0, at)) && /^[)）"'”’」』》»]/u.test(s.slice(at + m.length));
    const title = lang === 'en' || lang === 'es' ? /^\p{Lu}.*\s/u.test(text) : CJK.test(text);
    return title && !wrapped ? `${open}${text}${close}` : text;
  }).replaceAll('\uE001', '*').replace(ESCAPED, '');
}

/** The first field printed as plain text that shows markdown's backslash: { field, text }, or null. */
export function shownEscape(d) {
  const fields = [['title', d?.title], ['description', d?.description], ['quickAnswer', d?.quickAnswer],
    ...(Array.isArray(d?.faq) ? d.faq.flatMap((f, i) => [[`faq ${i + 1} q`, f?.q], [`faq ${i + 1} a`, f?.a]]) : [])];
  for (const [field, s] of fields) {
    const at = typeof s === 'string' ? s.search(ESCAPED) : -1;
    if (at >= 0) return { field, text: s.slice(Math.max(0, at - 20), at + 20) };
  }
  return null;
}

/** { description, quickAnswer, faq } → only the fields `unstar` changes. */
export function unstarFields(d, lang) {
  const out = {};
  for (const k of ['description', 'quickAnswer']) if (unstar(d?.[k], lang) !== d?.[k]) out[k] = unstar(d[k], lang);
  if (Array.isArray(d?.faq)) {
    const faq = d.faq.map((f) => (f && typeof f === 'object' ? { ...f, q: unstar(f.q, lang), a: unstar(f.a, lang) } : f));
    if (JSON.stringify(faq) !== JSON.stringify(d.faq)) out.faq = faq;
  }
  return out;
}

/** The visible fragments of `html` that still show an emphasis mark. */
export function strayAsterisks(html) {
  const out = [];
  for (const node of String(html).replace(SKIP, '\n\u0000').replace(ANY_TAG, '\u0000').split('\u0000')) {
    // A photographer who signs as "*angys*" is credited as "*angys*".
    if (!node.includes('*') || /^\s*Photo: /.test(node)) continue;
    const text = node.replace(CENSORED, '').replace(DIALED, '');
    const hit = text.match(BOLD) ?? text.match(PAIR);
    if (hit) out.push(node.trim().slice(Math.max(0, node.trim().indexOf('*') - 12)).slice(0, 60));
  }
  return out;
}
