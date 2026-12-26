// The Korean, Japanese and Chinese heading face, cut to the characters a page uses.
//
// Google serves these faces in about a hundred slices, and a browser fetches every slice
// that holds one of the page's characters: 15 files (590KB) on an event guide, 22 (870KB)
// on the Tokyo page, all of them ahead of the lead photo. On a slow phone that photo came
// after 7 seconds (2026-12-26). `&text=` returns one file with just the characters asked
// for, 30-90KB: https://developers.google.com/fonts/docs/getting_started
//
// middleware.ts runs this over each finished page. What it must not do is miss a
// character, which would then stand in another face in the middle of a heading. So it takes
// every element that MIGHT wear the heading face (heading-font.test.mjs reads the style
// rules and fails when a new one is not covered), and scripts/live/heading-font.mjs
// compares with what a browser really draws.

/** Elements that wear --font-display by tag, everywhere or inside some block. */
export const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'b', 'strong', 'dt']);

/** And by class. */
export const HEADING_CLASSES = new Set([
  'bt-h2', 'bt-w-title', 'bt-ftitle', 'bt-when-big', 'cks-title', 'ct-h2', 'dh-cell-value', 'dh-blurb',
  'dh-city-count', 'dh-city-name', 'dh-mini-img--none', 'dx-w-total', 'ep-h2', 'ep-avatar', 'ep-edname', 'es-step-n',
  'exh-h1', 'exh-panel-title', 'exh-h2', 'kicker', 'ev-h2', 'ev-badge-day', 'itin-email-title', 'itin-guide-title',
  'ixh-h1', 'ixh-h2', 'itin-day-title', 'ith-h1', 'lg-num', 'mt-avatar', 'mt-how-title', 'mt-h2', 'nlp-title',
  'rg-letter-key', 'tph-hook', 'tph-h2', 'tph-big-title', 'tph-num-n', 'ck-h1', 'wtg-email-title', 'evf-h', 'evh-h1',
  'evp-h2', 'evp-day', 'evp-name', 'brand', 'region-tile', 'typeset-name',
]);

/** Bold, but in the text face: 1,600 names in the event list alone would fill the address. */
const TEXT_CLASSES = new Set(['ev-name']);

/** Pages whose scripts write headings of their own: they keep the whole face. */
const SCRIPTED = /\/(my-trip|tools\/(best-time|whats-closed))(\/|$)/;

// Always in: what a script may put in a heading after the page is made (a date, a count,
// a weekday), and the signs a style rule may add. The space matters most: a browser takes
// the height of a line from the first face that has one, so without it every heading
// moved up by a tenth of its size.
const LATIN = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const ALWAYS = {
  ko: `${LATIN}·•–—…“”‘’→←↑↓★년월일화수목금토요오전후시분개편곳건`,
  ja: `${LATIN}·•・–—…“”‘’「」『』（）、。：？！〜～ー→←↑↓★年月火水木金土日曜午前後時分件本`,
  zh: `${LATIN}·•–—…“”‘’《》（）、。，：；？！→←↑↓★年月日周星期一二三四五六上下午点分天个篇场`,
};

// Google ignores `text` in an address of about 7,800 characters and sends the whole face.
const LONGEST = 6600;

const FACE = /https:\/\/fonts\.googleapis\.com\/css2\?family=(Hahmlet|Noto\+Serif\+JP|Noto\+Serif\+SC):wght@700&display=swap(?!&text)/g;
const LANG = { Hahmlet: 'ko', 'Noto+Serif+JP': 'ja', 'Noto+Serif+SC': 'zh' };
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => (s.includes('&') ? s.replace(/&(?:#x([\da-f]+)|#(\d+)|([a-z]+));/gi, (m, hex, dec, name) => (
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : NAMED[name.toLowerCase()] ?? m)) : s);

/**
 * Every character in an element that may wear the heading face.
 * @param {string} html
 * @returns {Set<string>}
 */
export function headingChars(html) {
  /** @type {Set<string>} */
  const chars = new Set();
  /** @type {[string, boolean][]} */
  const open = []; let inside = 0;
  const part = /<!--[\s\S]*?-->|<(script|style|svg)\b[\s\S]*?<\/\1\s*>|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/gi;
  for (const [, , closes, name, attrs, text] of html.matchAll(part)) {
    if (text !== undefined) { if (inside) for (const c of decode(text)) chars.add(c); continue; }
    if (!name) continue;
    const tag = name.toLowerCase();
    if (closes) {
      const at = open.findLastIndex(([t]) => t === tag);
      if (at >= 0) for (const [, heading] of open.splice(at)) if (heading) inside--;
    } else if (!VOID.has(tag) && !attrs.endsWith('/')) {
      const classes = (/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attrs)?.slice(1).find(Boolean) ?? '').split(/\s+/);
      const heading = classes.some((c) => HEADING_CLASSES.has(c)) || (HEADING_TAGS.has(tag) && !classes.some((c) => TEXT_CLASSES.has(c)));
      open.push([tag, heading]); if (heading) inside++;
    }
  }
  return chars;
}

/**
 * The page with its heading face asked for by character. Unchanged when it has no such
 * face, when scripts write its headings, or when it uses too many characters.
 * @param {string} html
 * @param {string} path
 */
export function fitHeadingFont(html, path) {
  const face = html.match(FACE)?.[0].match(/family=([^:]+)/)?.[1];
  if (!face || SCRIPTED.test(path)) return html;
  const chars = headingChars(html);
  for (const c of ALWAYS[/** @type {'ko' | 'ja' | 'zh'} */ (LANG[/** @type {keyof typeof LANG} */ (face)])]) chars.add(c);
  const text = encodeURIComponent([...chars].filter((c) => !/[\t\n\r\f\v]/.test(c)).sort().join(''));
  return text.length > LONGEST ? html : html.replace(FACE, (url) => `${url}&text=${text}`);
}
