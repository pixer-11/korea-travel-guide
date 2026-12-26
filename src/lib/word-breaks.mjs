/**
 * A Chinese or Japanese headline as its words, so a line can break only between them.
 * Browsers break both after any character: "WTT冠军赛上海站：日 / 程、门票与场馆" on a
 * 390px phone (2026-12-22), "旅行ガ / イド" on most of 4,700 Japanese titles (12-24).
 * Chrome can find Japanese phrases by itself (word-break: auto-phrase); iPhones cannot.
 * Null for the other languages: components/HeadlineText.astro renders those.
 */
const HAN = '\u4e00-\u9fff';
const HAN1 = /^[\u4e00-\u9fff々]$/;
const HAN_END = new RegExp(`[${HAN}々]$`), HAN_START = new RegExp(`^[${HAN}々]`);
const HAN_PAIR_START = new RegExp(`^[${HAN}]{2}`);
const LATIN_END = /[A-Za-z0-9.'’&-]$/, LATIN_START = /^[A-Za-z0-9.'’&-]/;
const OPENING = /[（《「『【〈“‘(\[]$/;

// The segmenter leaves 门|票, 冠军|赛 and 马拉|松 apart, so a lone character stays
// with what stands before it, except after a joining word. One that opens a word
// (圣|家族, 与|场馆) goes with what follows, and so does any that is still alone.
const ZH = new Intl.Segmenter('zh', { granularity: 'word' });
const ZH_CLOSING = /^[·，。、；：！？）》」』”’%:,.!?)★\s]+$/;
const JOINER = /[与和及的在]$/, LEADS = /^[与和及在从去第每最圣大小老新旧古东西南北阿]$/;
const zhJoins = (prev, s) => ZH_CLOSING.test(s) || OPENING.test(prev)
  || (LATIN_END.test(prev) && LATIN_START.test(s))
  || (HAN1.test(s) && !LEADS.test(s) && HAN_END.test(prev) && !JOINER.test(prev))
  || (HAN1.test(prev) && HAN_START.test(s)) || (prev === '第' && /^[0-9]/.test(s))
  || (/[0-9]$/.test(prev) && (HAN1.test(s) || s === '周年'));

// Japanese: a run of katakana is one word, a particle or an ending (up to three
// hiragana) stays with the word it follows, a lone kanji with its neighbour, and
// "旅行 | ガイド" is one label. An honorific ご or お opens the word after it: the card
// "旅行をご計画中ですか" broke as "旅行をご / 計画中" (2026-12-26). After a kanji it is
// part of a verb (過ごし方).
const JA = new Intl.Segmenter('ja', { granularity: 'word' });
const JA_CLOSING = /^[·・、。：；！？）》」』】〉”’%:,.!?)★\s\]／/〜~ー=＝]+$/;
const KATA_END = /[\u30a1-\u30fa\u30fc]$/, KATA_START = /^[\u30a1-\u30fa\u30fc]/;
const JA_LEADS = /^[旧新大小聖東西南北第各全]$/;
const LONE_HAN = new RegExp(`(?:^|[^${HAN}々])[${HAN}々]$`);
const ENDING = /^[\u3041-\u309f]{1,3}$/;
const HONORIFIC = /^[ごお]$/, OPENS_POLITE = /^[（「『【〈《“‘(\[]*[ごお]$/;
const jaJoins = (prev, s) => !/\s$/.test(prev) && (
  JA_CLOSING.test(s) || OPENING.test(prev) || s === '方'
  || (ENDING.test(s) && (HAN_END.test(prev) || !HONORIFIC.test(s)))
  || (OPENS_POLITE.test(prev) && /^[\u3041-\u30ff\u4e00-\u9fff]/.test(s))
  || (KATA_END.test(prev) && KATA_START.test(s))
  || (HAN1.test(s) && (HAN_END.test(prev) || (KATA_END.test(prev) && !JA_LEADS.test(s))))
  || (HAN1.test(prev) && KATA_START.test(s))
  || (LONE_HAN.test(prev) && (HAN_START.test(s) || s === 'ガイド'))
  || (/(?:旅行|観光|会場|開催)$/.test(prev) && /^(?:ガイド|日程)$/.test(s))
  || (LATIN_END.test(prev) && LATIN_START.test(s))
  || (/[0-9第]$/.test(prev) && (/^[0-9]/.test(s) || HAN1.test(s) || s === '周年')));

/** Wider than a card's line on a phone: breaks by the usual rules when it must (サンフランシスコ・). */
export const longWord = (w) => /[\u3000-\u9fff\uff00-\uffef·]{9,}/.test(w);

/**
 * Names the segmenter does not know (安塔|利亚, 伊|斯坦布尔), looked up by first character.
 * @param {(string | undefined)[]} names
 * @returns {Map<string, string[]>}
 */
export function nameIndex(names) {
  const index = new Map();
  for (const n of new Set(names)) if (n && n.length > 1) index.set(n[0], [...(index.get(n[0]) ?? []), n]);
  for (const list of index.values()) list.sort((a, b) => b.length - a.length);
  return index;
}

// No line breaks inside a known name. A name of three characters or more also ends the
// word before it and the word after it starts anew, unless that strands one character.
function keepNames(words, names) {
  const text = words.join(''), cuts = new Set();
  let at = 0;
  for (const w of words) cuts.add((at += w.length));
  for (let i = 0; i < text.length; i++) {
    const name = names.get(text[i])?.find((n) => text.startsWith(n, i));
    if (!name) continue;
    const end = i + name.length;
    for (let k = i + 1; k < end; k++) cuts.delete(k);
    if (name.length > 2) {
      let from = i, to = end;
      while (from > 0 && !cuts.has(from)) from--;
      while (to < text.length && !cuts.has(to)) to++;
      if (i - from > 1 && HAN_END.test(text.slice(from, i))) cuts.add(i);
      else if (i - from === 1 && /[0-9]/.test(text[from - 1] ?? '')) { cuts.delete(from); cuts.add(i); } // 第30届 | 伊斯坦布尔
      if (HAN_PAIR_START.test(text.slice(end, to))) cuts.add(end);
    }
    i = end - 1;
  }
  const out = [];
  for (let i = 1, from = 0; i <= text.length; i++) if (cuts.has(i)) { out.push(text.slice(from, i)); from = i; }
  return out;
}

/**
 * @param {string} text
 * @param {string} lang
 * @param {Map<string, string[]>} [names] nameIndex() of the names in that language
 * @returns {string[] | null}
 */
export function headlineWords(text, lang, names) {
  const [seg, joins] = lang === 'zh' ? [ZH, zhJoins] : lang === 'ja' ? [JA, jaJoins] : [];
  if (!seg) return null;
  const out = [];
  for (const { segment } of seg.segment(text ?? '')) {
    if (out.length && joins(out[out.length - 1], segment)) out[out.length - 1] += segment;
    else out.push(segment);
  }
  return names ? keepNames(out, names) : out;
}

/**
 * Korean "일정·티켓·장소" may break after a middle dot, never before it: every odd piece
 * is a syllable with its dot, to be kept together.
 * @param {string} text
 */
export const dotPieces = (text) => String(text ?? '').split(/([^\s·]\s?·)/);

const ems = (s) => [...s].reduce((n, c) => n + (c > '\u2e7f' ? 1 : 0.6), 0);
/**
 * For a list of many names: no break marks where no line ends, in the first `fit`
 * characters (the list's narrowest column holds more). A third fewer elements.
 * @param {string[]} words
 * @param {number} fit
 */
export function joinStart(words, fit) {
  const out = [...words];
  while (out.length > 1 && ems(out[0] + out[1]) <= fit) out.splice(0, 2, out[0] + out[1]);
  return out;
}

/**
 * The same for the headings inside an article's rendered HTML. One with a tag or an
 * entity in it is left as it is.
 * @param {string} html
 * @param {string} lang
 * @param {Map<string, string[]>} [names]
 */
export function breakHeadings(html, lang, names) {
  if (lang !== 'zh' && lang !== 'ja') return html;
  return html.replace(/(<h([23])\b[^>]*>)([^<&]+)(?=<\/h\2>)/g, (_, open, level, text) =>
    `${open}<head-words class="h1-words">${headlineWords(text, lang, names)?.join('<wbr>')}</head-words>`);
}
