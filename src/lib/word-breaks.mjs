/**
 * A Chinese headline as its words, so a line can break only between them.
 * Browsers break Chinese after any character and have no word mode for it
 * (Japanese has word-break: auto-phrase): "WTT冠军赛上海站：日 / 程、门票与场馆" on a
 * 390px phone, 2026-12-22. Null for the other languages: render the text as is.
 *
 * The segmenter leaves 门|票, 冠军|赛 and 马拉|松 apart, so a lone character stays
 * with what stands before it, except after a joining word (门票与 | 场馆).
 */
const SEG = new Intl.Segmenter('zh', { granularity: 'word' });
const HAN1 = /^[\u4e00-\u9fff]$/;
const TAKES_HAN1 = /^[^\s]{0,3}[\u4e00-\u9fff]$/;
const JOINER = /[与和及的在]$/;
const CLOSING = /^[，。、；：！？）》」』”’%:,.!?)★\s]+$/;
const OPENING = /[（《「『“‘(]$/;

/**
 * @param {string} text
 * @param {string} lang
 * @returns {string[] | null}
 */
export function headlineWords(text, lang) {
  if (lang !== 'zh') return null;
  const out = [];
  for (const { segment } of SEG.segment(text ?? '')) {
    const prev = out[out.length - 1];
    const joins = prev !== undefined && (
      CLOSING.test(segment)
      || OPENING.test(prev)
      || (/[A-Za-z0-9.'’&-]$/.test(prev) && /^[A-Za-z0-9.'’&-]/.test(segment))
      || (HAN1.test(segment) && TAKES_HAN1.test(prev) && !JOINER.test(prev)));
    if (joins) out[out.length - 1] = prev + segment;
    else out.push(segment);
  }
  return out;
}
