// The country cards behind the emergency page are rewritten every month, and the wording of
// a number changes with them. Two of those changes broke the call links:
//
//  · 2027-01-01 folded Singapore's text-only police number into the note of 999: "Police
//    Emergency SMS (when unsafe to talk) at 70999". Whoever cannot speak needs that number
//    as a line of its own that opens the messages app.
//  · 2026-12-02 wrote Indonesia's ambulance as "118 or 119". English and Spanish then had
//    no link at all, and "118 또는 119" / "118または119" / "118或119" dialled 118119.
//
// So the page reads the lines through here, whichever way the cards were written.
const SMS = /\bSMS\b[^;.]*?\b(\d{4,6})\b/i;
const EITHER = /^\s*(\+?\d{2,6})\s*(?:or|o|또는|または|或者?|\/|、)\s*(\+?\d{2,6})\s*$/i;

/** What a phone should dial for a printed number, or null when it is not one plain number. */
export const dialable = (number) => {
  const s = String(number ?? '').trim();
  return /^\+?[\d\s().–-]+$/.test(s) && /\d/.test(s) ? s.replace(/[^\d+]/g, '') : null;
};

/**
 * @param {any[]} numbers the cards of one country: number, label, note, plus the English
 *   label and note (`en`, `enNote`) that the page sorts by
 * @returns {any[]} the same cards, one number to a card
 */
export function emergencyLines(numbers) {
  const single = numbers.flatMap((n) => {
    const two = String(n.number).match(EITHER);
    return two ? [{ ...n, number: two[1] }, { ...n, number: two[2], note: '', enNote: '' }] : [n];
  });
  return single.flatMap((n) => {
    const found = String(n.enNote ?? '').match(SMS)?.[1];
    if (!found || single.some((x) => String(x.number) === found)) return [n];
    const parts = String(n.note ?? '').split(/\s*[;；]\s*/);
    const at = parts.findIndex((p) => p.includes(found));
    if (at < 0) return [n];
    const [label] = parts.splice(at, 1);
    return [{ ...n, note: parts.join('; ') }, { number: found, label, note: '', enNote: '', en: `${n.en ?? ''} SMS`.trim() }];
  });
}
