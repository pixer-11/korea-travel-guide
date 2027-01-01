// Wrong-language detection for translated pages: does a ko/ja/zh/es body still
// carry paragraphs written in some OTHER language? Extracted from
// scripts/audit-translations.mjs on 2026-08-15 so the rules are testable on
// their own — a false positive here is expensive (the repair tools rewrite a
// healthy page, the gate quarantines it), so every exemption needs a regression
// case standing next to the leak it must still catch.

const hangul = (s) => (s.match(/[가-힣]/g) || []).length;
const kana = (s) => (s.match(/[ぁ-んァ-ヶ]/g) || []).length;
const han = (s) => (s.match(/[一-鿿]/g) || []).length;
const latinWords = (s) => (s.match(/[A-Za-z]{2,}/g) || []);

const EN_STOP = /\b(the|and|with|from|your|that|this|have|will|are|for|you|of|to|in|is|it)\b/gi;
const ES_MARK = /[áéíóúñü¿¡]|\b(el|la|los|las|una|para|con|que|del|es|más)\b/gi;

// Strip the bits where foreign scripts/Latin are LEGITIMATE before scoring:
// links/URLs, inline code, bold place names get kept as text but link URLS go.
// Runs of Hangul/kana/Han (with the middle dot and long-vowel mark that join
// them) in the English source, longest first so a shorter run cannot split a
// longer one before it is removed.
export function sourceRuns(source) {
  const runs = String(source || '').match(/[가-힣ぁ-んァ-ヶ一-鿿・ー]{2,}(?:[ 　][가-힣ぁ-んァ-ヶ一-鿿・ー]{1,})*/g) || [];
  return [...new Set(runs.flatMap((r) => [r, ...r.split(/[ 　]/)]))]
    .filter((r) => r.length >= 2)
    .sort((a, b) => b.length - a.length);
}

export function cleanParagraph(p) {
  return p
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // keep link text, drop URL
    .replace(/`[^`]*`/g, '')
    .replace(/https?:\S+/g, '')
    // The gloss can sit on EITHER side of the native name. An address meant to
    // be shown to a taxi driver puts the native script FIRST and the reader's
    // language in the parens — "강원도 … 옛등대길 24-7（江原道…旧灯台街24-7）" — which
    // is the same good practice mirrored, not a leak. Drop the native run only
    // when a gloss immediately follows it, and cap its length: a genuinely
    // untranslated paragraph must never buy amnesty with one parenthesis.
    .replace(/[가-힣ぁ-んァ-ヶ][가-힣ぁ-んァ-ヶ\dA-Za-z\s.,·・~〜-]{0,59}(?=\s*[（(])/g, '')
    // Parenthetical native-script names — "草堂純豆腐(초당순두부)", "元祖…横丁 (Ganso…)"
    // — are GOOD translation practice (readers can match signage), never a leak.
    .replace(/（[^（）]*）/g, '')
    .replace(/\([^()]*\)/g, '')
    // Quoted native phrases — taught traveler phrases ("더 주세요") and signage
    // names ("元祖さっぽろラーメン横丁") — are content, not leakage.
    .replace(/"[^"\n]*"/g, '')
    .replace(/“[^”\n]*”/g, '')
    .replace(/「[^」\n]*」/g, '')
    .replace(/『[^』\n]*』/g, '')
    .replace(/〈[^〉\n]*〉/g, '');
}

// Official-source link lists keep their English site titles verbatim — a
// paragraph that is mostly "- [Title](url)" lines is reference material, not
// untranslated prose.
export function isLinkList(raw) {
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const linkLines = lines.filter((l) => /^[-*]\s*\[/.test(l));
  return lines.length > 0 && linkLines.length / lines.length >= 0.6;
}

// Paragraph-level script flags. Returns [type, rawParagraph] pairs, same shape
// the audit reports. CRLF must already be normalized by the caller: `\r\n\r\n`
// never matches the `\n{2,}` split and the whole body collapses into ONE
// paragraph, which misfires every threshold below.
//
// `source` is the English text the page was translated from. A foreign-script
// run that the SOURCE itself carries is a name it quotes, not a leak: the
// Toray Pan Pacific Open guide says 'In Japanese the event is 東レ パン・パシフィック・
// オープン', every faithful ko/es translation keeps those 13 characters, and
// all three attempts were refused as japanese-leak / cjk-leak (2026-10-20).
export function scriptLeakFlags(lang, body, { source = '' } = {}) {
  const flags = [];
  const quoted = sourceRuns(source);
  const paras = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 60 && !p.startsWith('|'));
  for (const raw of paras) {
    if (isLinkList(raw)) continue;
    let p = cleanParagraph(raw);
    for (const run of quoted) p = p.split(run).join('');
    const latinRun = latinWords(p).join(' ').length;
    const h = hangul(p), k = kana(p), c = han(p);
    if (lang === 'ko') {
      if (h === 0 && latinRun > 80) flags.push(['english-paragraph', raw]);
      else if (k > 10) flags.push(['japanese-leak', raw]);
    } else if (lang === 'ja') {
      if (h > 10) flags.push(['korean-leak', raw]);
      else if (k + c === 0 && latinRun > 80) flags.push(['english-paragraph', raw]);
    } else if (lang === 'zh') {
      if (h > 10) flags.push(['korean-leak', raw]);
      else if (k > 10) flags.push(['japanese-leak', raw]);
      else if (c === 0 && latinRun > 80) flags.push(['english-paragraph', raw]);
    } else if (lang === 'es') {
      if (h + k + c > 10) flags.push(['cjk-leak', raw]);
      else {
        const en = (p.match(EN_STOP) || []).length;
        const es = (p.match(ES_MARK) || []).length;
        if (en >= 6 && es === 0) flags.push(['english-paragraph', raw]);
      }
    }
  }
  return flags;
}

// Word-level: a Hangul word glued INTO Japanese or Chinese text — 「헤네ラリフェ」,
// 「1720年창업の」, 「协재海水浴场」 in a <title>. scriptLeakFlags above is paragraph-level and needs
// more than ten Hangul letters, so a two-letter slip never reached it, in the
// body or anywhere else (found 2026-10-05: 15 ja/zh files, 4 of them titles).
// Kana inside Chinese is NOT flagged: Japanese shop and street names kept as
// signage (「牛かつもと村」, 「赤レンガ倉庫」) are normal practice there, and a
// rule that retried them would trade a style choice for missing pages.
// Same exemptions as the paragraph check (cleanParagraph): a native name with
// its gloss in parentheses, quoted signage, links. Returns the offending runs
// with a little context, [] when clean.
const GLUE_HANGUL = /[가-힣]+(?=[ぁ-んァ-ヶ一-鿿])|(?<=[ぁ-んァ-ヶ一-鿿])[가-힣]+/g;
export function scriptGlue(lang, text) {
  if (lang !== 'ja' && lang !== 'zh') return [];
  const out = [];
  for (const raw of String(text ?? '').replace(/\r\n/g, '\n').split(/\n+/)) {
    const p = cleanParagraph(raw);
    for (const m of p.matchAll(GLUE_HANGUL)) out.push(p.slice(Math.max(0, m.index - 3), m.index + m[0].length + 3));
  }
  return out;
}

// Word-level, every language: a word of a THIRD script inside the sentence — 「お昼に休憩времяが
// 入ります」, 「周末брунч的排队人潮」, 「프라이빗 транс퍼」, 「歩ด橋」 (found 2027-01-01 in 15 guides and
// pages and six city introductions; no check looked for it). A name to show a driver in its own
// writing is right, and it stands in the English guide as well, so the source decides: a run of
// letters the source does not have is the translator's slip. Brackets, quotes and italics are left
// out (names, signs, phrases). Measured over all 19,868 translations: with the source, no false
// alarm; without it, 300. Returns the runs with a little context, [] when clean.
const THIRD_SCRIPTS = ['Cyrillic', 'Hebrew', 'Arabic', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Myanmar', 'Khmer', 'Georgian', 'Armenian', 'Ethiopic', 'Tibetan', 'Mongolian'];
const THIRD_RUN = new RegExp(`[${THIRD_SCRIPTS.map((s) => `\\p{Script=${s}}`).join('')}]+`, 'gu');
const SHOWN_AS_IS = [/[（(][^（）()\n]*[）)]/g, /[「『《〈【“"‘«][^「」『』《》〈〉【】“”"‘’«»\n]{0,120}[」』》〉】”"’»]/g, /\*[^*\n]{1,120}\*/g, /`[^`\n]*`/g, /\]\([^)\n]*\)/g, /https?:\/\/\S+/g];
export function strayScript(text, source = '') {
  let t = String(text ?? '').replace(/\r\n/g, '\n');
  const src = String(source ?? '');
  for (const rx of SHOWN_AS_IS) t = t.replace(rx, ' ');
  return [...t.matchAll(THIRD_RUN)].filter((m) => !src.includes(m[0]))
    .map((m) => t.slice(Math.max(0, m.index - 4), m.index + m[0].length + 4).replace(/\s+/g, ' ').trim());
}

// An FAQ question the translator left in English while translating its answer
// (2026-10-05: ten posts). ko/ja/zh: no Hangul, kana or Han at all. es: the
// question is the source question verbatim.
export function untranslatedQuestion(lang, q, srcQ) {
  const s = String(q ?? '').trim();
  if (!s) return false;
  if (lang === 'ko') return !/[가-힣]/.test(s);
  if (lang === 'ja') return !/[ぁ-んァ-ヶ一-鿿]/.test(s);
  if (lang === 'zh') return !/[一-鿿]/.test(s);
  if (lang === 'es') return !!srcQ && s === String(srcQ).trim();
  return false;
}
