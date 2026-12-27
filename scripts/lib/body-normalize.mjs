// A body that STARTS with `---` is a body our repair tools destroy.
//
// Eleven scripts rewrite a whole post with `matter.stringify(content, data)`,
// and gray-matter re-parses the body it is handed: if that body opens with a
// `---` line, everything up to the next one is read as frontmatter and the
// article is swallowed. On 2026-09-07 a 414-word guide became 2 words that
// way. On 2026-09-13 a Toulouse guide published with a leading rule and
// check-writer-safety turned the whole Tests workflow red.
//
// The rule carries no meaning there either — the frontmatter's own `---` sits
// directly above it — so the fix belongs upstream of every repair tool: do not
// write one in the first place.
//
// Only the FIRST rule goes, and only when it is the very first thing in the
// body. A horizontal rule further down is ordinary markdown and is left alone.
const LEADING_RULE = /^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*(?:\r?\n)+/;

export function stripLeadingRule(md) {
  return String(md ?? '').replace(LEADING_RULE, '');
}

// A guide's title is the page's one <h1>, and the template prints it. A body
// line that starts with a single "#" is a second one: the weekly prose repair
// returned "# Eight days, one trophy" where the article had "##", and the page
// went out with two (Chennai chess guide, 2026-12-26). The article's sections
// start at "##", so a stray "#" is always a slip of one character.
const H1_LINE = /^#(?=[ \t]+\S)/gm;

export function demoteH1(md) {
  return String(md ?? '').replace(H1_LINE, '##');
}

const HEADING = /^#{1,6}(?=[ \t]+\S)/gm;

/**
 * A rewrite of `body` with the article's own heading levels. The model is told
 * to keep the structure; when it returns as many headings as it was given, each
 * one gets its level back. With another number of headings there is no telling
 * which is which, and only the stray h1 is corrected.
 */
export function keepHeadingLevels(out, body) {
  const text = String(out ?? '');
  const was = String(body ?? '').match(HEADING) || [];
  if ((text.match(HEADING) || []).length !== was.length) return demoteH1(text);
  let i = 0;
  return demoteH1(text.replace(HEADING, () => was[i++]));
}
