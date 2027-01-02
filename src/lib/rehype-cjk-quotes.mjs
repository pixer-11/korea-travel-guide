// Rehype plugin: quotes in Chinese, Japanese and Korean prose open and close the
// right way.
//
// The translator writes ASCII quotes (称之为"光之雨"), and Astro's smartypants
// guesses which way each one curls from the characters around it, a rule made
// for English spacing. In CJK prose it guesses wrong both ways: an opening
// quote right after a Han character becomes a closing one (”光之雨”), and a
// closing quote after a bracket or ? followed by Hangul becomes an opening one
// (“빛의 비(rain of light)“라). Measured 2026-11-04 over every zh/ja/ko body run
// through the same smartypants: 3,958 blocks with quotes were right and 2,039
// wrong. Rewriting the files would have to be repeated for every future
// translation; fixing the rendered text here covers every page in one place.
//
// Rule, per block (paragraph, list item, heading, cell, caption): if the block
// holds an even number of double quotes, they alternate “ ” “ ” in reading
// order, whatever smartypants guessed. Quotes may open in one text node and
// close in another (around **bold** or a link), so the count runs across the
// block's inline children. An odd count is left exactly as it is: it is not a
// set of pairs to guess at (the one such block is German „Guten Tag“, which is
// right). Nested double quotes (“A “B” C”) would come out alternating; there
// were none in the 6,000 blocks, and nesting in these languages uses ‘’ or 『』.
// Code is left alone.
//
// Single quotes had the same fault and nobody had looked (2027-01-02, seen on the
// UAE page: ‘여행 금지(Do Not Travel)‘를). They take the same rule with two guards,
// because the same character is also an apostrophe: marks inside a Latin word do not
// count (singleMarks), and a block is only changed when every mark then sits where an
// opening or a closing quote can sit. ‘Iolani twice in one paragraph is two okinas,
// not a pair, and stays as it is.

const CJK_DIR = /[\\/]content[\\/][a-z-]*i18n[\\/](zh|ja|ko)[\\/]/;
const BLOCK = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'dt', 'dd', 'figcaption', 'caption', 'summary']);
const SKIP = new Set(['code', 'pre', 'kbd', 'samp', 'script', 'style']);
const QUOTES = /[“”]/g;
const LATIN = /[A-Za-z0-9\u00C0-\u024F]/;

/**
 * Where the single quotes of a text stand, apostrophes left out: d’Alba, McDonald’s,
 * Travellers’ Hall, Touch ’n Go, rock ’n’ roll. With `elisions` a short cut-off word is an
 * apostrophe too: de’ Medici, Ca’ Rezzonico.
 */
export function singleMarks(text, elisions = false) {
  const at = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '‘' && text[i] !== '’') continue;
    const before = text[i - 1] ?? ' ';
    const after = text[i + 1] ?? ' ';
    if (LATIN.test(before) && LATIN.test(after)) continue;
    if (/s/i.test(before) && after === ' ' && LATIN.test(text[i + 2] ?? '')) continue;
    if (/[A-Za-z\u00C0-\u024F] $/.test(text.slice(0, i)) && /^(?:[nN]|n[‘’]) [A-Za-z\u00C0-\u024F]/.test(text.slice(i + 1))) continue;
    if (/[A-Za-z\u00C0-\u024F] [‘’]n$/.test(text.slice(0, i)) && /^ [A-Za-z\u00C0-\u024F]/.test(text.slice(i + 1))) continue;
    if (elisions && /(^|[^A-Za-z0-9\u00C0-\u024F])[A-Za-z\u00C0-\u024F]{1,3}$/.test(text.slice(0, i)) && /^ [A-Za-z\u00C0-\u024F]/.test(text.slice(i + 1))) continue;
    at.push(i);
  }
  return at;
}

/** The marks as they should curl, or null when they are not plainly pairs. */
export function pairedSingles(text) {
  for (const elisions of [false, true]) {
    const at = singleMarks(text, elisions);
    if (!at.length || at.length % 2) continue;
    const fits = at.every((i, k) => (k % 2
      ? !/[\s([{（「『《“‘]/.test(text[i - 1] ?? ' ')
      : !/[\s)\]}）」』》.,!?、。，！？”’]/.test(text[i + 1] ?? ' ')));
    if (fits) return at.map((i, k) => [i, k % 2 ? '’' : '‘']);
  }
  return null;
}

/** Fix the text nodes of one block, in reading order. */
export function fixBlockQuotes(block) {
  const nodes = [];
  const all = [];
  const collect = (node) => {
    if (node.type === 'element' && SKIP.has(node.tagName)) return;
    // A nested block (a paragraph inside a list item) keeps its own count.
    if (node !== block && node.type === 'element' && BLOCK.has(node.tagName)) { fixBlockQuotes(node); return; }
    if (node.type === 'text') { all.push(node); if (/[“”]/.test(node.value)) nodes.push(node); }
    for (const child of node.children ?? []) collect(child);
  };
  collect(block);
  const count = nodes.reduce((n, t) => n + t.value.match(QUOTES).length, 0);
  if (count % 2 === 0) {
    let i = 0;
    for (const t of nodes) t.value = t.value.replace(QUOTES, () => (i++ % 2 ? '”' : '“'));
  }
  const fixes = pairedSingles(all.map((t) => t.value).join(''));
  if (!fixes) return;
  let start = 0;
  for (const t of all) {
    const end = start + t.value.length;
    const chars = [...Array(t.value.length)].map((_, k) => t.value[k]);
    for (const [at, mark] of fixes) if (at >= start && at < end) chars[at - start] = mark;
    t.value = chars.join('');
    start = end;
  }
}

export default function rehypeCjkQuotes() {
  return (tree, file) => {
    const p = String(file?.path || file?.history?.[0] || '').replace(/\\/g, '/');
    if (!CJK_DIR.test(p)) return;
    const walk = (node) => {
      if (node.type === 'element' && SKIP.has(node.tagName)) return;
      if (node.type === 'element' && BLOCK.has(node.tagName)) { fixBlockQuotes(node); return; }
      for (const child of node.children ?? []) walk(child);
    };
    walk(tree);
  };
}
