/**
 * A Chinese or Japanese headline as its words, so a line can break only between them.
 * Browsers break both after any character: "WTT冠军赛上海站：日 / 程、门票与场馆" on a
 * 390px phone (2026-12-22), "旅行ガ / イド" on most of 4,700 Japanese titles (12-24).
 * Chrome can find Japanese phrases by itself (word-break: auto-phrase); iPhones cannot.
 * Null for the other languages: components/HeadlineText.astro renders those.
 */
const HAN = '\u4e00-\u9fff';
const HAN1 = /^[\u4e00-\u9fff々]$/;
const LATIN_END = /[A-Za-z0-9.'’&-]$/, LATIN_START = /^[A-Za-z0-9.'’&-]/;
const OPENING = /[（《「『【〈“‘(\[]$/;

// The segmenter leaves 门|票, 冠军|赛 and 马拉|松 apart, so a lone character stays
// with what stands before it, except after a joining word (门票与 | 场馆).
const ZH = new Intl.Segmenter('zh', { granularity: 'word' });
const ZH_CLOSING = /^[·，。、；：！？）》」』”’%:,.!?)★\s]+$/;
const TAKES_HAN1 = /^[^\s]{0,3}[\u4e00-\u9fff]$/;
const JOINER = /[与和及的在]$/;
const zhJoins = (prev, s) => ZH_CLOSING.test(s) || OPENING.test(prev)
  || (LATIN_END.test(prev) && LATIN_START.test(s))
  || (HAN1.test(s) && TAKES_HAN1.test(prev) && !JOINER.test(prev));

// Japanese: a run of katakana is one word, a particle or an ending (up to three
// hiragana) stays with the word it follows, a lone kanji with its neighbour, and
// "旅行 | ガイド" is one label.
const JA = new Intl.Segmenter('ja', { granularity: 'word' });
const JA_CLOSING = /^[·・、。：；！？）》」』】〉”’%:,.!?)★\s\]／/〜~ー=＝]+$/;
const KATA_END = /[\u30a1-\u30fa\u30fc]$/, KATA_START = /^[\u30a1-\u30fa\u30fc]/;
const HAN_END = new RegExp(`[${HAN}々]$`), HAN_START = new RegExp(`^[${HAN}々]`);
const LONE_HAN = new RegExp(`(?:^|[^${HAN}々])[${HAN}々]$`);
const ENDING = /^[\u3041-\u309f]{1,3}$/;
const jaJoins = (prev, s) => !/\s$/.test(prev) && (
  JA_CLOSING.test(s) || OPENING.test(prev) || ENDING.test(s)
  || (KATA_END.test(prev) && KATA_START.test(s))
  || (HAN1.test(s) && (HAN_END.test(prev) || KATA_END.test(prev)))
  || (LONE_HAN.test(prev) && (HAN_START.test(s) || s === 'ガイド'))
  || (/(?:旅行|観光|会場|開催)$/.test(prev) && /^(?:ガイド|日程)$/.test(s))
  || (LATIN_END.test(prev) && LATIN_START.test(s))
  || (/[0-9第]$/.test(prev) && (/^[0-9]/.test(s) || HAN1.test(s) || s === '周年')));

/**
 * @param {string} text
 * @param {string} lang
 * @returns {string[] | null}
 */
export function headlineWords(text, lang) {
  const [seg, joins] = lang === 'zh' ? [ZH, zhJoins] : lang === 'ja' ? [JA, jaJoins] : [];
  if (!seg) return null;
  const out = [];
  for (const { segment } of seg.segment(text ?? '')) {
    if (out.length && joins(out[out.length - 1], segment)) out[out.length - 1] += segment;
    else out.push(segment);
  }
  return out;
}

/**
 * Korean "일정·티켓·장소" may break after a middle dot, never before it: every odd piece
 * is a syllable with its dot, to be kept together.
 * @param {string} text
 */
export const dotPieces = (text) => String(text ?? '').split(/([^\s·]\s?·)/);
