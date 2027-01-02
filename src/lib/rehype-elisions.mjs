// Rehype plugin, every language: a cut-off word starts with an apostrophe, not with an
// opening quote.
//
// smartypants takes the mark in Touch 'n Go, Expo '92 and Summer of '69 for the start of
// a quotation and curls it ‘. It also turns the opening double quote before a decade
// into a closing one (the ”90s Kids” Europe Tour), and before a sign (the ”++” on a menu). Measured 2027-01-02 over every public
// body: some 160 places in English and Spanish, nearly all of them the Malaysian travel
// card Touch ’n Go, and as many again in the other languages.
//
// A real quotation that begins with such a word keeps its opening mark: ‘90s Kids’, and a
// quoted letter is a quotation: routes that start with ‘N’.

const CUT = /(^|[\s([/（「『《“«])‘(?=(?:nduja|til|tis|twas|em|\d\ds?)(?![\p{L}\p{N}]))/giu;
// Touch ‘n Go, rock ‘n’ roll: between two Latin words.
const AND = /([A-Za-z\u00C0-\u024F] )‘(?=(?:[nN]|n’) [A-Za-z\u00C0-\u024F])/g;
const LATIN = /[A-Za-z0-9\u00C0-\u024F]/;
const SKIP = new Set(['code', 'pre', 'kbd', 'samp', 'script', 'style']);

/** Does a closing ’ follow before another quotation opens? Apostrophes inside words do not count. */
function closesLater(rest) {
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '‘') return false;
    if (rest[i] === '’' && !LATIN.test(rest[i + 1] ?? ' ')) return true;
  }
  return false;
}

export function fixElisions(text) {
  return text
    .replace(AND, '$1’')
    .replace(CUT, (whole, before, at) => (closesLater(text.slice(at + whole.length)) ? whole : `${before}’`))
    .replace(/(^|[\s([（「『《])”(?=[\d+$€£#%@])/g, '$1“');
}

export default function rehypeElisions() {
  return (tree) => {
    const walk = (node) => {
      if (node.type === 'element' && SKIP.has(node.tagName)) return;
      if (node.type === 'text' && /[‘”]/.test(node.value)) node.value = fixElisions(node.value);
      for (const child of node.children ?? []) walk(child);
    };
    walk(tree);
  };
}
