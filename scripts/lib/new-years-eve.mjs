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
const LUNAR = /\b(?:luni-?solar|lunar)\b|\b(?:chinese|korean|vietnamese|tibetan|mongolian) new year|\bcny\b|\bspring festival\b|\bt[eế]t\b|\bseol-?lal\b|\blosar\b|\btsagaan sar\b|\breunion dinner\b|\byear of the (?:rat|ox|tiger|rabbit|dragon|snake|horse|goat|sheep|ram|monkey|rooster|dog|pig)\b/i;
const KO_EVE = '섣달 ?그믐(?:날)?';
const EVE = { zh: /除夕/, ko: new RegExp(KO_EVE) };
// The translation says in the same sentence that it means the lunar one.
const OWN = /음력|구정|설날|설 ?(?:전날|연휴|명절)|[农農][历曆]|[阴陰][历曆]|春[节節]|年夜[饭飯]|[腊臘]月|大年/;

// Where a link goes is not prose: it is taken out, so that a sentence stays whole.
const LINK = /\]\([^)]*\)|https?:\/\/[^\s)。，、；：！？）」』”’]+/g;
const inProse = (text, fn) => {
  const links = [];
  return fn(text.replace(LINK, (m) => `\uE000${links.push(m) - 1}\uE001`)).replace(/\uE000(\d+)\uE001/g, (_, i) => links[i]);
};

/** Sentence by sentence: where the date is given already, say what day it is instead. */
const ko = (text) => text.replace(new RegExp(`[^\\n.!?]*${KO_EVE}[^\\n.!?]*`, 'g'), (sentence) => {
  if (OWN.test(sentence)) return sentence;
  // Both words end in the consonant of 그믐, so its particles fit, except 으로.
  const s = sentence.replace(new RegExp(`(12월\\s?31일(?:\\([^)]*\\))?)(?:인|,)?\\s${KO_EVE}(?:으(?=로))?`, 'g'), '$1');
  const word = /12월\s?31일/.test(s) ? '한 해의 마지막 날' : '12월 31일';
  return s.replace(new RegExp(`${KO_EVE}(?:으(?=로))?`, 'g'), word);
});

// 除夕之夜 is the night itself; the 之 of 除夕之际 and 除夕之所以 belongs to what follows,
// and 消除夕阳的反光 takes the glare off a sunset (review, 12-24).
const zh = (text) => text.replace(/[^\n。！？!?]*除夕[^\n。！？!?]*/g, (sentence) => (OWN.test(sentence) ? sentence : sentence.replace(/(?<![消去清删刪扣免解拆排剔驱驅])除夕(?![阳陽])(?:之夜|夜)?/g, '跨年夜')));

/** The same text with 31 December named as such. `english`: the guide it was translated from. */
export function solarEve(text, lang, english) {
  if (typeof text !== 'string' || !EVE[lang]?.test(text) || LUNAR.test(String(english ?? ''))) return text;
  return inProse(text, lang === 'zh' ? zh : ko);
}

/** Does this translation name the lunar eve although the English never speaks of it? */
export const isWrongEve = (text, lang, english) => solarEve(text, lang, english) !== text;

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
