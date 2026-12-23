// Emphasis marks a reader can see: `*보나 닛(bona nit)*이나`, `**埃尔·格列柯的*《`.
//
// Markdown closes `*…*` only where the letters around it allow, and Korean,
// Japanese and Chinese put a particle straight after the closing mark. 267
// article files were showing their asterisks when this was written
// (2026-12-24); src/lib/remark-cjk-emphasis.mjs is the repair, and this is what
// notices if a page ever shows one again.
//
// Read one text node at a time, so a footnote star in one element never pairs
// with a star in another. An asterisk between Latin letters is a censored word
// ("F**kin' Problems" is the song's own title) and is left alone.
const SKIP = /<(script|style|pre|code|textarea)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi;
const ANY_TAG = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:[^>"']|"[^"]*"|'[^']*')*>/g;
const CENSORED = /(?<=[A-Za-z])\*+(?=[A-Za-z])/g;
const BOLD = /\*\*/;
const PAIR = /\*[^\s*][^*]*\*/;

/** The visible fragments of `html` that still show an emphasis mark. */
export function strayAsterisks(html) {
  const out = [];
  for (const node of String(html).replace(SKIP, '\n\u0000').replace(ANY_TAG, '\u0000').split('\u0000')) {
    if (!node.includes('*')) continue;
    const text = node.replace(CENSORED, '');
    const hit = text.match(BOLD) ?? text.match(PAIR);
    if (hit) out.push(node.trim().slice(Math.max(0, node.trim().indexOf('*') - 12)).slice(0, 60));
  }
  return out;
}
