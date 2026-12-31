// A clock time that changed halves of the day in translation.
//
// "Weekend afternoons from 11am to 4pm" came back as 「周末下午11点到4点」,
// 「주말 오후 11시부터」, 「午後11時から」: the word for afternoon pulled 11am over
// to the night. And the Spanish Shanghai Tower guide opened "de 8:30 a 9:30"
// for 8:30am–9:30pm. Twenty guides said such a thing when all of them were read
// against the English on 2026-12-27; every one had passed every gate, because
// the digits are right and the sentence is fluent.
//
// So the times are compared, not the wording: paragraph by paragraph, a time (or
// a from–to pair) the English does not have, where the English has the same
// digits twelve hours away and the translation does not.
//
// A time that says neither half ("10点", "las 9", "10:30" in Korean) matches both.
// Spanish is the exception: our Spanish guides write the 24-hour clock, so a
// plain "9:30" is the morning.
import { clockTimes } from './clock-times.mjs';

const HALF = 720;
// "The next day" names the day, not the half of it: 19:30〜翌9:00 ends at nine in
// the morning, and was read as nine at night (Bariloche, 2026-12-31).
const NEXT_DAY = /^(翌|翌日|次日)$/;

// Minutes after midnight for "<word> h:mm". `word` decides the half of the day.
function said(word, h, m, lang) {
  const min = Number(m || 0);
  const hour = Number(h);
  if (hour > 24 || min > 59) return null;
  if (!word || hour > 12 || NEXT_DAY.test(word)) return hour >= 13 || hour === 0 || lang === 'es' ? [hour % 24 * 60 + min] : [hour % 12 * 60 + min, hour % 12 * 60 + min + HALF];
  const w = word.toLowerCase();
  if (w === 'mañana' && hour === 12) return [HALF + min]; // "las 12 de la mañana" is noon
  if (/^(오전|아침|午前|朝|早朝|上午|早上|清晨|a|mañana)$/.test(w)) return [hour % 12 * 60 + min];
  // The small hours and the late evening share these words: 深夜11時, 深夜1時, 밤 12시.
  if (/^(새벽|深夜|未明|凌晨|半夜|madrugada)$/.test(w)) return [(hour >= 9 && hour < 12 ? hour + 12 : hour % 12) * 60 + min];
  if (/^(밤|夜|夜里|noche)$/.test(w)) return [(hour >= 5 && hour < 12 ? hour + 12 : hour % 12) * 60 + min];
  if (w === '中午') return [(hour >= 10 ? hour : hour + 12) * 60 + min];
  return [(hour % 12 + 12) * 60 + min]; // 오후 · 낮 · 저녁 · 午後 · 夕方 · 下午 · 傍晚 · 晚上 · p · tarde
}

// Per language: words that are a time by themselves, then the ways to write one.
// Named groups: w = half of the day, h, m, half = "half past".
const SHAPES = {
  ko: { words: [[/정오/g, 720], [/자정/g, 0]],
    time: /(?:(?<w>오전|오후|새벽|아침|낮|저녁|밤)\s?)?(?<!\d|\d[:.])(?<h>\d{1,2})(?::(?<m>\d\d)(?!\d)|시(?!간)(?:\s?(?<m2>\d{1,2})분|\s?(?<half>반))?)/g },
  ja: { words: [[/正午/g, 720], [/真夜中/g, 0]],
    time: /(?:(?<w>午前|午後|早朝|朝|夕方|夜|深夜|未明|翌日|翌)の?\s?)?(?<!\d|\d[:.])(?<h>\d{1,2})(?:[:：](?<m>\d\d)(?!\d)|時(?!間)(?:(?<m2>\d{1,2})分|(?<half>半))?)/g },
  zh: { words: [[/正午|中午(?!\s?\d)/g, 720], [/午夜|零点/g, 0]],
    time: /(?:(?<w>上午|早上|清晨|中午|下午|傍晚|晚上|夜里|凌晨|次日|深夜|半夜)\s?)?(?<!\d|\d[:.])(?<h>\d{1,2})(?:[:：](?<m>\d\d)(?!\d)|[点點](?!钟)(?:(?<m2>\d{1,2})分|(?<half>半))?)/g },
  es: { words: [[/mediodía/gi, 720], [/medianoche/gi, 0]],
    time: /(?<!\d|\d[:.,])(?<h>\d{1,2})(?:[:.](?<m>\d\d)(?!\d))?(?:\s?h\b|\s?(?<w>[ap])\.?\s?m\b\.?|\s+de la (?<w2>mañana|tarde|noche|madrugada)|(?<=:\d\d))/gi },
};
// What may stand between the two ends of one range.
const JOIN = {
  en: /^\s*(?:–|—|-|to|and|until|till|through)\s*$/i,
  ko: /^\s*(?:부터|에서|\\?[~～–-])\s*$/, ja: /^\s*(?:から|より|\\?[〜～~–-])\s*$/, zh: /^\s*(?:到|至|\\?[–—~～-]+)\s*$/,
  es: /^\s*(?:a|y|hasta|–|-)\s*(?:las?\s)?\s*$/i,
};

/** The clock times of a translated text, in order: `mins` holds both halves when it says neither. */
export function translatedTimes(text, lang) {
  const shape = SHAPES[lang];
  if (!shape) return [];
  const s = String(text ?? '');
  const out = [];
  for (const [re, min] of shape.words) for (const m of s.matchAll(re)) out.push({ text: m[0], index: m.index, mins: [min] });
  for (const m of s.matchAll(shape.time)) {
    const g = m.groups;
    const half = g.w || g.w2;
    const mins = said(half, g.h, g.half ? 30 : (g.m || g.m2), lang);
    if (mins) out.push({ text: m[0], index: m.index, mins, half });
  }
  out.sort((a, b) => a.index - b.index);
  // "4:30 a 5:30pm", "las 4:30 y las 5 de la tarde": the marker stands once, at
  // the end, so the first time says neither half by itself.
  out.forEach((t, i) => {
    const next = out[i + 1];
    if (lang === 'es' && next?.half && !t.half && t.mins.length === 1 && t.mins[0] < 13 * 60 && JOIN.es.test(s.slice(t.index + t.text.length, next.index))) t.mins = [t.mins[0], (t.mins[0] + HALF) % 1440];
  });
  return out;
}

// Two times with nothing but "to" between them.
function ranges(times, text, lang) {
  const out = [];
  for (let i = 0; i + 1 < times.length; i++) {
    const [a, b] = [times[i], times[i + 1]];
    if (JOIN[lang].test(text.slice(a.index + a.text.length, b.index))) out.push({ text: text.slice(a.index, b.index + b.text.length), from: a.mins, to: b.mins });
  }
  return out;
}

const meets = (x, y) => x.some((m) => y.includes(m));
const turned = (x, y) => !meets(x, y) && meets(x.map((m) => (m + HALF) % 1440), y);

function flipsIn(english, translation, lang) {
  const en = String(english ?? '');
  const tr = String(translation ?? '');
  const enT = clockTimes(en);
  const trT = translatedTimes(tr, lang);
  const found = [];
  // Pairs first: a time that is right elsewhere in the paragraph cannot hide one.
  const enR = ranges(enT, en, 'en');
  const trR = ranges(trT, tr, lang);
  const same = (p, q) => meets(p.from, q.from) && meets(p.to, q.to);
  for (const p of trR) {
    if (enR.some((q) => same(p, q))) continue;
    const q = enR.find((e) => !trR.some((r) => same(r, e))
      && (turned(p.from, e.from) || meets(p.from, e.from)) && (turned(p.to, e.to) || meets(p.to, e.to)));
    if (q) found.push({ said: p.text, english: q.text });
  }
  // Then the times that stand alone ("last lift around 11pm").
  for (const t of trT) {
    if (found.some((f) => f.said.includes(t.text)) || enT.some((e) => meets(t.mins, e.mins))) continue;
    const e = enT.find((x) => turned(t.mins, x.mins) && !trT.some((o) => meets(o.mins, x.mins)));
    if (e) found.push({ said: t.text, english: e.text });
  }
  return found;
}

const blocks = (body, re) => String(body ?? '').replace(/\r\n/g, '\n').split(re).map((x) => x.trim()).filter(Boolean);

/**
 * Times of a translated guide that moved twelve hours away from the English.
 *
 * @param {{ description?: string, quickAnswer?: string, faq?: { q?: string, a?: string }[], body?: string }} english
 * @param {typeof english} translation the same fields in `lang`
 * @returns {{ said: string, english: string }[]} what the translation says, and the English it stands for
 */
export function flippedTimes(english, translation, lang) {
  if (!SHAPES[lang]) return [];
  const pairs = [[english.description, translation.description], [english.quickAnswer, translation.quickAnswer]];
  (english.faq || []).forEach((f, i) => { const t = translation.faq?.[i]; if (t) pairs.push([f?.a, t.a]); });
  // Paragraph beside paragraph; a translation that joined or split some is read
  // section by section, and failing that as a whole.
  const by = [/\n{2,}/, /^(?=#{2,3} )/m].map((re) => [blocks(english.body, re), blocks(translation.body, re)]).find(([a, b]) => a.length === b.length);
  if (by) by[0].forEach((b, i) => pairs.push([b, by[1][i]]));
  else pairs.push([english.body, translation.body]);
  return pairs.flatMap(([a, b]) => (a && b ? flipsIn(a, b, lang) : []));
}
