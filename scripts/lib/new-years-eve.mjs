// 除夕 and 섣달그믐 are the last night of the LUNAR year (5 February in 2027).
//
// "New Year's Eve" in an English guide is 31 December, and the translator wrote it
// with those words on 7 Chinese and 10 Korean guides (2026-12-24): a reader in
// Beijing was told that Seoul rings its bell, Sydney fires its rockets and Lan Kwai
// Fong is at its fullest on a night in February. Chinese says 跨年夜 for the 31st,
// Korean simply the date. Japanese 大晦日 and Spanish Nochevieja are the 31st anyway.
//
// A guide that speaks of the lunar holiday is left alone, whole: which of its two
// eves a sentence means is a reading, not a rule.
const LUNAR = /\blunar\b|\b(?:chinese|korean|vietnamese|tibetan|mongolian) new year|\bcny\b|\bspring festival\b|\bt[eế]t\b|\bseollal\b|\blosar\b|\btsagaan sar\b|\breunion dinner\b|\byear of the (?:rat|ox|tiger|rabbit|dragon|snake|horse|goat|sheep|ram|monkey|rooster|dog|pig)\b/i;
const KO_EVE = '섣달 ?그믐(?:날)?';
const EVE = { zh: /除夕/, ko: new RegExp(KO_EVE) };

// Where a link goes is not prose.
const LINK = /(\]\([^)\s]*\)|https?:\/\/[^\s)]+)/;
const inProse = (text, fn) => text.split(LINK).map((part, i) => (i % 2 ? part : fn(part))).join('');

/** Does this translation name the lunar eve although the English never speaks of it? */
export function isWrongEve(text, lang, english) {
  if (!EVE[lang]?.test(String(text ?? '')) || LUNAR.test(String(english ?? ''))) return false;
  let found = false;
  inProse(String(text), (part) => { found ||= EVE[lang].test(part); return part; });
  return found;
}

/** Sentence by sentence: where the date is given already, say what day it is instead. */
const ko = (text) => text.replace(new RegExp(`[^\\n.!?]*${KO_EVE}[^\\n.!?]*`, 'g'), (sentence) => {
  // Both words end in the consonant of 그믐, so its particles fit, except 으로.
  const s = sentence.replace(new RegExp(`(12월\\s?31일(?:\\([^)]*\\))?)(?:인|,)?\\s${KO_EVE}(?:으(?=로))?`, 'g'), '$1');
  const word = /12월\s?31일/.test(s) ? '한 해의 마지막 날' : '12월 31일';
  return s.replace(new RegExp(`${KO_EVE}(?:으(?=로))?`, 'g'), word);
});

/** The same text with 31 December named as such. `english`: the guide it was translated from. */
export function solarEve(text, lang, english) {
  if (typeof text !== 'string' || !isWrongEve(text, lang, english)) return text;
  return inProse(text, lang === 'zh' ? (part) => part.replace(/除夕(?:之)?夜?/g, '跨年夜') : ko);
}

/** { title, description, quickAnswer, faq, body } → only the fields `solarEve` changes. */
export function solarEveFields(d, lang, english) {
  const out = {};
  for (const k of ['title', 'description', 'quickAnswer', 'body']) {
    const t = solarEve(d?.[k], lang, english);
    if (t !== d?.[k]) out[k] = t;
  }
  if (Array.isArray(d?.faq)) {
    const faq = d.faq.map((f) => (f && typeof f === 'object' ? { ...f, q: solarEve(f.q, lang, english), a: solarEve(f.a, lang, english) } : f));
    if (JSON.stringify(faq) !== JSON.stringify(d.faq)) out.faq = faq;
  }
  return out;
}
