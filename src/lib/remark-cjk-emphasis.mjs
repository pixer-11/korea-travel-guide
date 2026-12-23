// Emphasis that touches Chinese, Japanese or Korean text.
//
// CommonMark closes a * only when what follows the punctuation before it is a
// space or more punctuation. Korean, Japanese and Chinese put no space there, so
// a glossed word written the normal way kept its stars on the page:
//
//   *보나 닛(bona nit)*이나        *クロイソ（Croeso）*は        映画*『アンドラ』*の
//
// 265 published translations showed them (2026-12-24). Bold was already caught
// where translations are written (scripts/lib/cjk-bold.mjs); single stars were
// looked at by nobody. Here the parser itself learns the rule, so the guides
// already published and the ones not yet written both come out right.
//
// The change is one condition on each side: a CJK letter next to the punctuation
// counts like the space it stands in for. Everything else is CommonMark's own
// attention construct (micromark-core-commonmark/lib/attention.js), whose
// resolver still does the pairing.

const CJK = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u;
const isCjk = (code) => code !== null && code > 0 && CJK.test(String.fromCharCode(code));

/** micromark's classifyCharacter: 1 for a space or an edge, 2 for punctuation, else undefined. */
function kindOf(code) {
  if (code === null || code < 0) return 1;
  const ch = String.fromCharCode(code);
  if (/\s/.test(ch)) return 1;
  return /[\p{P}\p{S}]/u.test(ch) ? 2 : undefined;
}

const STAR = 42;

function tokenize(effects, ok) {
  const previous = this.previous;
  const before = kindOf(previous);
  return (code) => {
    effects.enter('attentionSequence');
    return inside(code);
  };
  function inside(code) {
    if (code === STAR) {
      effects.consume(code);
      return inside;
    }
    const token = effects.exit('attentionSequence');
    const after = kindOf(code);
    // 95 is "_", the other attention marker: *_x_* opens and closes both.
    token._open = Boolean(!after || (after === 2 && (before || isCjk(previous))) || code === 95);
    token._close = Boolean(!before || (before === 2 && (after || isCjk(code))) || previous === 95);
    return ok(code);
  }
}

/** The micromark syntax extension. Tests hand it to micromark directly. */
export const cjkEmphasis = {
  text: {
    [STAR]: {
      name: 'cjkAttention',
      tokenize,
      resolveAll: (events, context) => [context.parser.constructs.text[STAR]].flat()
        .find((c) => c.name === 'attention').resolveAll(events, context),
    },
  },
};

/** The remark plugin (astro.config.mjs, markdown.remarkPlugins). */
export default function remarkCjkEmphasis() {
  const data = this.data();
  (data.micromarkExtensions ??= []).push(cjkEmphasis);
}
