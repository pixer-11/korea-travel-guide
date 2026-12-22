/**
 * Up to `max` characters of whole sentences (Latin and CJK stops).
 *
 * A Latin stop ends a sentence only before a space or the end: the old pattern
 * took any "." and, finding no space after it, dropped what came before. "총
 * 100.0km의 일반 도로를" reached the Japan events page as "0km의 일반 도로를"
 * (2026-12-22).
 * @param {string} text
 * @param {number} [max]
 */
export function firstSentences(text, max = 150) {
  const parts = (text || '').match(/.+?(?:[。！？]+[」』”’）]*|(?<!\b(?:vs|No|St|Dr|Mr|Mrs|Ms|Mt|Jl|feat|ft))[.!?]+["'”’)]*(?=\s|$)|$)\s*/gs) ?? [];
  let out = '';
  for (const part of parts) { if (out && (out + part).length > max) break; out += part; }
  return out.trim();
}
