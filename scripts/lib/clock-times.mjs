// The clock times a sentence names, in every spelling our guides use.
//
// "9am" is one of several. "until midnight" (157 sentences on 2026-12-24),
// "opens at noon" (192), "9–5pm" (294), "opening, generally around 9:00" and
// "when it's open until 10" are in the corpus too, and a reader that knows only
// "9am" lets the opening hours move under all of them without a word.
import { toMin } from '../audit-hours-claims.mjs';

const AP = String.raw`(am|pm|a\.m\.|p\.m\.)`;
// "9–5pm", "9:30 to 11am", "between 2:30 and 4pm", "8:30 or 9 am": the first
// time has no am or pm of its own.
const OPEN_ENDED = new RegExp(String.raw`(?<![\d:.,/])(\d{1,2})(?::(\d{2}))?\s*(?:–|—|-|to|and|until|till|or)\s*(\d{1,2})(?::(\d{2}))?\s*${AP}`, 'gi');
const PLAIN = new RegExp(String.raw`(?<![\d:.,/])(\d{1,2})(?::(\d{2}))?\s*${AP}`, 'gi');
const WORD = /\b(noon|midnight)\b|\b(?:at|from|until|till|to|by|before|after)\s+(midday)\b/gi;
const COLON = /(?<![\d:.,/])([01]?\d|2[0-4]):([0-5]\d)(?![\d:])/g;
// "until 6", "by 5", "before 10": only when what follows cannot be a unit, a
// decimal, a street or a second number ("at 47 Cliff St", "around 1.5 hours",
// "at 8, W Tank St"). No `i` flag: the capital after a comma tells an address.
const BARE = /\b(?:[Uu]ntil|[Tt]ill|[Bb]y|[Bb]efore|[Aa]fter|[Aa]t|[Ff]rom|[Aa]round|[Pp]ast)\s+(\d{1,2})(?=\s*(?:[;:!?)]|$|\.(?!\d)|,(?!\s*[\dA-Z]))|\s+(?:and|or|on|in the|every|each|daily|during|when|while|with|so|but|sharp|most|to|until|till)\b)/g;

/**
 * @param {string} text
 * @returns {{ text: string, index: number, mins: number[] }[]} in the order of the
 *   text; `mins` are the minutes after midnight the words can mean, more than one
 *   where nothing says whether it is morning or evening
 */
export function clockTimes(text) {
  const s = String(text ?? '');
  const out = [];
  const taken = [];
  const add = (index, str, mins) => {
    const end = index + str.length;
    if (taken.some(([a, b]) => index < b && end > a)) return;
    taken.push([index, end]);
    out.push({ text: str, index, mins: [...new Set(mins.map((m) => m % 1440))] });
  };
  for (const m of s.matchAll(OPEN_ENDED)) {
    if (Number(m[1]) > 12 || Number(m[1]) < 1) continue;
    const end = toMin(m[3], m[4], m[5]);
    const same = toMin(m[1], m[2], m[5]);
    const other = (same + 720) % 1440;
    // "2:30 and 4pm" is the afternoon, "9 to 5pm" starts in the morning, "8 to
    // 10pm" can be either. Nobody opens before five.
    const can = [same < end ? same : null, other < end && other >= 300 ? other : null].filter((x) => x !== null);
    add(m.index, /^\d{1,2}(?::\d{2})?/.exec(m[0])[0], can.length ? can : [same, other]);
  }
  for (const m of s.matchAll(PLAIN)) if (Number(m[1]) <= 12) add(m.index, m[0], [toMin(m[1], m[2], m[3])]);
  for (const m of s.matchAll(WORD)) {
    const word = m[1] ?? m[2];
    add(m.index + m[0].length - word.length, word, [/midnight/i.test(word) ? 0 : 720]);
  }
  const either = (h, min) => (h > 12 || h === 0 ? [h * 60 + min] : [(h % 12) * 60 + min, (h % 12) * 60 + min + 720]);
  for (const m of s.matchAll(COLON)) add(m.index, m[0], either(Number(m[1]), Number(m[2])));
  for (const m of s.matchAll(BARE)) {
    const h = Number(m[1]);
    if (h >= 1 && h <= 12) add(m.index + m[0].length - m[1].length, m[1], either(h, 0));
  }
  return out.sort((a, b) => a.index - b.index);
}
