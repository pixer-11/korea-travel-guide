// Sentences that are right until a day and wrong after it: "It is closed for
// maintenance from 12 to 18 January 2027." Whoever writes one also writes, in
// data/dated-edits.json, what the guide says once the day has passed, in all five
// languages, and scripts/apply-dated-edits.mjs puts that in the night after. Before
// 2027-01-03 the weekly digest listed such sentences and each was taken out by hand.
//
//   { "after": "2027-01-18", "slug": "naoshima-…", "edits": {
//       "en": [["It is closed for maintenance from 12 to 18 January 2027.", ""]], "ko": […], … } }
//
// `after` is the last day the sentence is right. An empty second text takes the
// first one out with the space beside it. Only for what the page itself dates, a
// closure of a week, a New Year break; "due to finish by the end of March" needs a
// person to look whether it did.
import { createHash } from 'node:crypto';
import matter from 'gray-matter';
import { editFrontmatter, readFrontmatter, splitFrontmatter } from './frontmatter-edit.mjs';
import { carrySrcHash } from './src-hash.mjs';

export const LANGS = ['en', 'ko', 'ja', 'es', 'zh'];
const lf = (t) => t.replaceAll('\r\n', '\n');
const sha = (t) => createHash('sha1').update(t).digest('hex').slice(0, 12);

/** The items whose last day is over, today being a UTC day. */
export const dueEdits = (list, today) => list.filter((x) => x.after < today);

// Takes `from` out of (or replaces it in) one text, everywhere it stands.
function swap(text, from, to) {
  if (to) return text.replaceAll(from, () => to);
  let out = text;
  for (let i = out.indexOf(from); i >= 0; i = out.indexOf(from)) {
    const before = out.slice(0, i), after = out.slice(i + from.length);
    const starts = !before || before.endsWith('\n'), ends = !after || after.startsWith('\n');
    if (starts && ends) { out = before + after.replace(/^\n/, ''); continue; } // a whole line, a bullet say
    out = starts ? before + after.replace(/^ /, '') : ends ? before.replace(/ $/, '') + after : before + (before.endsWith(' ') ? after.replace(/^ /, '') : after);
  }
  return out;
}

/**
 * One file with its pairs put in, or the reason why not.
 * @param {string} raw
 * @param {[string, string][]} pairs
 * @returns {{ text: string } | { why: string }}
 */
export function editText(raw, pairs) {
  const d = readFrontmatter(raw);
  const { body } = splitFrontmatter(raw);
  const was = { description: d.description, quickAnswer: d.quickAnswer, faq: d.faq };
  let now = { ...was, faq: d.faq?.map((x) => ({ ...x })) };
  let text = lf(body);
  for (const [from, to] of pairs) {
    let hits = 0;
    const put = (t) => { if (typeof t !== 'string' || !t.includes(from)) return t; hits++; return swap(t, from, to); };
    now = { description: put(now.description), quickAnswer: put(now.quickAnswer), faq: now.faq?.map((x) => ({ ...x, q: put(x.q), a: put(x.a) })) };
    text = put(text);
    if (!hits) return { why: `not there: ${from.slice(0, 60)}` };
  }
  text = text.replace(/\n{3,}/g, '\n\n');
  const fields = [now.description, now.quickAnswer, ...(now.faq ?? []).flatMap((x) => [x.q, x.a])].filter((t) => t !== undefined);
  if (fields.some((t) => !t.trim()) || /^(?:[-*]|\d+\.)[ \t]*$/m.test(text) || !text.trim()) return { why: 'nothing would be left of a line' };
  const changes = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== undefined && JSON.stringify(v) !== JSON.stringify(was[k])));
  const head = editFrontmatter(raw, changes);
  const tail = splitFrontmatter(head).body;
  return { text: head.slice(0, head.length - tail.length) + (body.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text) };
}

/**
 * A guide in all its languages, or nothing at all: a sentence that reads otherwise
 * in one of them has been rewritten since, and then a person looks.
 * The stamps go along only where they were right before, so that taking a passed
 * closure out buys no translation, no judging and no weekly reading.
 * @param {Record<string, string>} files  language → file text
 * @param {{ slug: string, edits: Record<string, [string, string][]> }} item
 * @param {{ today: string, seen?: any, quality?: any }} x
 * @returns {{ files: Record<string, string> } | { why: string }}
 */
export function applyItem(files, item, { today, seen = {}, quality = {} }) {
  const out = {};
  for (const l of LANGS) {
    if (!files[l] || !item.edits?.[l]) return { why: `${l} is missing` };
    const r = editText(files[l], item.edits[l]);
    if (r.why) return { why: `${l}: ${r.why}` };
    out[l] = r.text;
  }
  out.en = editFrontmatter(out.en, { updatedDate: today });
  for (const l of LANGS.slice(1)) out[l] = carrySrcHash(out[l], files.en, out.en);
  const bodyHash = (raw) => sha(matter(lf(raw)).content);
  const e = seen[item.slug];
  if (e && e.bodyHash === bodyHash(files.en)) e.bodyHash = bodyHash(out.en);
  for (const l of LANGS.slice(1)) {
    const q = quality[`${l}/${item.slug}`];
    if (q && q.hash === sha(lf(files[l]))) q.hash = sha(lf(out[l]));
  }
  return { files: out };
}
