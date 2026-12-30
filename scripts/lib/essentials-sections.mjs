// Section handling for the essentials guides (scripts/build-essentials.mjs).
// Pure, so it can be tested without running the writer.

export const REQUIRED_H2 = [
  '## Visa & entry', '## Getting around', '## Money & costs',
  '## Best time to visit', '## Emergencies & safety', '## Official sources',
];

// The guide split at its H2s: [{ h, text }], the text before the first H2
// (the Quick answer) under h ''. Used to carry the existing guide forward.
export function splitSections(body) {
  const out = [];
  for (const part of body.split(/\n(?=## )/)) {
    const h = part.startsWith('## ') ? part.split('\n')[0].trim() : '';
    out.push({ h, text: part.replace(/\s+$/, '') });
  }
  return out;
}

// Sections this script does not write (e.g. "## Luggage storage", added one at
// a time by add-essentials-section.mjs with their own sources) go back into the
// rewritten guide in the place they held. Until 2026-09-30 a rewrite simply
// dropped them: adding Australia on 09-28 re-ran this for every guide older
// than REFRESH_DAYS, and four source-checked luggage sections vanished from
// twenty pages without a word.
export function carryExtraSections(oldBody, newBody) {
  const old = splitSections(oldBody);
  // The carried section always wins: its review date travels with it, so a
  // same-named section the model wrote on its own must not replace it.
  const carried = new Set(old.filter((s) => s.h && !REQUIRED_H2.includes(s.h)).map((s) => s.h));
  let sections = splitSections(newBody).filter((n) => !carried.has(n.h));
  for (let i = 0; i < old.length; i++) {
    const s = old[i];
    if (!carried.has(s.h)) continue;
    // Before the heading that followed it last time, if the new guide has it.
    const next = old.slice(i + 1).find((n) => REQUIRED_H2.includes(n.h))?.h ?? '## Official sources';
    let at = sections.findIndex((n) => n.h === next);
    if (at < 0) at = sections.findIndex((n) => n.h === '## Official sources');
    sections.splice(at < 0 ? sections.length : at, 0, s);
  }
  return sections.map((s) => s.text).join('\n\n');
}

// A section other data quotes sentence by sentence (data/season-regions.json rests
// Vietnam's north, central and south rows on three of them) stays as it was when the
// rewrite lost one. The 11-01 refresh put the same months in other words, and the test
// that guards those rows was red until somebody looked.
export function keepQuotedSection(oldBody, newBody, heading, quotes) {
  const textOf = (body) => splitSections(body).find((s) => s.h === heading)?.text ?? '';
  const holds = (text) => quotes.every((q) => text.replace(/\s+/g, ' ').includes(q));
  const old = textOf(oldBody);
  if (holds(textOf(newBody)) || !holds(old)) return newBody;
  return splitSections(newBody).map((s) => (s.h === heading ? old : s.text)).join('\n\n');
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH = `(${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|')}|sept)\\.?`;
const DATE = new RegExp([
  `\\b(?<d1>\\d{1,2}) (?<m1>${MONTH}),? (?<y1>20\\d\\d)`,
  `\\b(?<m2>${MONTH}) (?<d2>\\d{1,2}),? (?<y2>20\\d\\d)`,
  `\\b(?<m3>${MONTH}) (?<y3>20\\d\\d)`,
  '\\b(?<part>early|mid|late|end of|through|until|till|in|by)[ -](?<y4>20\\d\\d)',
].join('|'), 'gi');
const ENDS = /\b(until|till|through|expir\w*|ends?|ended|ending|as of|not yet|expected|planned|due|proposed|scheduled|will|could|delayed|postponed|pushed back)\b/i;

/**
 * The sentences that hang on a date which has come or is about to: a waiver that runs
 * "through December 31, 2026", an "as of October 11, no extension had been announced".
 * They read as fact until the day passes, and a rewrite that is only told to check
 * everything leaves them alone: on 2026-12-02 South Korea's guide kept saying nothing had
 * been announced, nine days after the K-ETA waiver had been extended to the end of 2027.
 */
export function datedSentences(body, now, { ahead = 75, back = 400, most = 8 } = {}) {
  const day = 86400000;
  const out = [];
  for (const s of splitSections(body).filter((x) => x.h !== '## Official sources')
    .flatMap((x) => x.text.replace(/^## .*$/m, '').split(/(?<=[.!?])\s+(?=[A-Z*"(])|\n+/))) {
    if (!ENDS.test(s)) continue;
    const near = [...s.matchAll(DATE)].some(({ groups: g }) => {
      const y = Number(g.y1 ?? g.y2 ?? g.y3 ?? g.y4);
      const name = (g.m1 ?? g.m2 ?? g.m3)?.toLowerCase().slice(0, 3);
      const m = name ? MONTHS.findIndex((x) => x.startsWith(name)) : { early: 2, mid: 6 }[g.part?.toLowerCase()] ?? 11;
      const d = Number(g.d1 ?? g.d2) || new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const days = (Date.UTC(y, m, d) - now.getTime()) / day;
      return days <= ahead && days >= -back;
    });
    if (near) out.push(s.replace(/\s+/g, ' ').trim());
  }
  return out.slice(0, most);
}

// The guide with only the sections build-essentials writes (plus the Quick
// answer): what the model is shown as its starting point. Extra sections stay
// out of the prompt so they cannot be rewritten; carryExtraSections puts them
// back afterwards.
export function requiredOnly(body) {
  return splitSections(body).filter((s) => !s.h || REQUIRED_H2.includes(s.h)).map((s) => s.text).join('\n\n');
}
