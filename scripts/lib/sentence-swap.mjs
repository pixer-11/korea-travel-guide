// Change single sentences of a finished guide and nothing else.
//
// Two jobs need it: the birth gate against a guide that talks about itself
// (lib/self-talk.mjs) and the repair of sentences the new opening hours made
// false (fix-hours-claims.mjs). Both used to be, or would have been, a rewrite
// of the whole article: ten times the price, and every untouched sentence at
// the mercy of the rewrite. Here the model sees numbered sentences with their
// paragraphs and answers with one replacement each; code puts them back, so
// the rest of the guide is byte for byte what it was.
import { splitSentences } from './invented-outcomes.mjs';
import { firstTell } from './ai-tells.mjs';
import { moneyClaims } from './money-claim.mjs';
import { clockTimes } from './clock-times.mjs';
import { listInText } from './json-list.mjs';

/** A bullet, a number, a quote mark or a heading in front of the sentence. */
const MARK = /^(\s*(?:[-*+]\s+|\d+[.)]\s+|>\s+|#{1,6}\s+)?)/;

/**
 * Every sentence of a guide the caller wants, with the paragraph it sits in.
 * @param {{description?: string, quickAnswer?: string, body?: string, faq?: {q: string, a: string}[]}} guide
 * @param {(sentence: string, heading: boolean) => boolean} wanted
 * @param {string[]} [fields] the plain fields to read, besides the FAQ
 * @returns {{field: string, i: number, sentence: string, paragraph: string, heading: boolean}[]}
 */
export function sentencesOf(guide, wanted, fields = ['quickAnswer', 'body']) {
  const items = [];
  const seen = new Set();
  const read = (field, i, text) => {
    for (const line of String(text ?? '').split(/\r?\n/)) {
      const mark = MARK.exec(line)[1], heading = /^\s*#/.test(mark);
      for (const raw of splitSentences(line.slice(mark.length))) {
        const sentence = raw.trim();
        if (!sentence || !wanted(sentence, heading)) continue;
        const key = `${field} ${i} ${sentence}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ field, i, sentence, paragraph: line.trim(), heading });
      }
    }
  };
  for (const f of fields) read(f, 0, guide?.[f]);
  (Array.isArray(guide?.faq) ? guide.faq : []).forEach((x, i) => { read('q', i, x?.q); read('a', i, x?.a); });
  return items;
}

/** The numbered list both prompts end with; sentences of one paragraph share it. */
export function sentenceList(items) {
  const lines = [];
  items.forEach((it, k) => {
    const prev = items[k - 1];
    if (!prev || prev.paragraph !== it.paragraph || prev.field !== it.field) {
      const alone = it.paragraph === it.sentence;
      lines.push(`${k ? '\n' : ''}${WHERE[it.field] ?? 'PARAGRAPH'}: ${alone ? '(only this sentence)' : it.paragraph}`);
    }
    lines.push(`${k + 1}. SENTENCE: ${it.sentence}`);
  });
  return lines.join('\n');
}
const WHERE = { description: 'SEARCH DESCRIPTION', quickAnswer: 'SHORT ANSWER AT THE TOP', q: 'READER QUESTION', a: 'ANSWER TO A READER QUESTION' };

export const SENTENCES_TOOL = {
  name: 'submit_sentences',
  description: 'Submit one replacement per numbered sentence.',
  input_schema: {
    type: 'object',
    properties: {
      sentences: {
        type: 'array',
        items: {
          type: 'object',
          properties: { n: { type: 'integer' }, text: { type: 'string', description: 'The replacement sentence, or an empty string to cut it.' } },
          required: ['n', 'text'],
        },
      },
    },
    required: ['sentences'],
  },
};

/**
 * The answers of one reply. A reply that is not what the tool asks for is no
 * answer at all: a missing text must not pass for "cut this sentence", nor a
 * missing list for "nothing has to change". Throws, so the caller tries again.
 * @param {any} input  the tool call's input
 * @param {number} count  how many sentences were asked
 * @returns {{n: number, text: string}[]}
 */
export function readAnswers(input, count) {
  const list = typeof input?.sentences === 'string' ? listInText(input.sentences) : input?.sentences;
  if (!Array.isArray(list)) throw new Error('the reply holds no list of sentences');
  const texts = new Map();
  for (const x of list) {
    if (!Number.isInteger(x?.n) || x.n < 1 || x.n > count) throw new Error(`the reply answers for sentence ${x?.n}, and ${count} were asked`);
    if (typeof x.text !== 'string') throw new Error(`the reply has no text for sentence ${x.n}`);
    if (texts.has(x.n) && texts.get(x.n) !== x.text) throw new Error(`the reply answers twice for sentence ${x.n}`);
    texts.set(x.n, x.text);
  }
  return [...texts].map(([n, text]) => ({ n, text }));
}

const numbers = (s) => (String(s).match(/\d+(?:[.,:]\d+)*/g) ?? []).map((n) => n.replace(/:00$/, ''));
/** Bus 7A, road B12, line M4: a letter makes another one of them. */
const codes = (s) => String(s).match(/(?<![\w.,:$€£¥])(?:\d+[A-Z]|[A-Z]{1,3}\d+[A-Z]?)(?!\w)/g) ?? [];

/**
 * A number the known text does not have. A time of day counts by the minute:
 * "17:30" is "5:30pm" and "09:30am" is "9:30 AM", but nine in the evening is not
 * known from nine in the morning.
 */
function newNumber(text, known) {
  // The seven of bus 7A is no bus 7.
  const given = codes(known), plain = (s) => given.reduce((x, c) => x.replaceAll(c, ' '), s);
  const digits = new Set(numbers(plain(known))), minutes = new Set(clockTimes(known).flatMap((t) => t.mins));
  const isKnown = (s) => numbers(s).every((n) => digits.has(n));
  let rest = text;
  for (const t of clockTimes(text).reverse()) {
    if (!t.mins.some((m) => minutes.has(m)) && (!isKnown(t.text) || t.mins.some((m) => minutes.has((m + 720) % 1440)))) return t.text;
    rest = rest.slice(0, t.index) + ' '.repeat(t.text.length) + rest.slice(t.index + t.text.length);
  }
  return codes(rest).find((c) => !given.includes(c)) ?? numbers(plain(rest)).find((n) => !digits.has(n)) ?? null;
}

// What neither job has any business bringing up: "open daily, with free
// admission" is a new fact without a single new number in it. "Last admission"
// is about the doors.
const TOPIC = /(?<!-)(?<!\bfeel )\bfree\b(?! time)|\b(?:admission|ticket|fee|charge|cost|price|booking|reservation|discount|voucher|refund|dollar|euro)s?\b|\b(?:book|reserve|priced|charged)\b/gi;
const topics = (s) => (String(s).replace(/\blast admissions?\b/gi, '').match(TOPIC) ?? []).map((w) => w.toLowerCase());
const stem = (w) => w.replace(/(?:ings?|ations?|ed|es|e|s)$/, '');

// A capital inside a sentence is a name; these are not.
const NO_NAME = new Set(('i am pm monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays fridays saturdays sundays '
  + 'january february march april may june july august september october november december').split(' '));
/** The names of a text: words with a capital that do not open a sentence, a heading or a quote. */
function names(text) {
  return [...String(text).matchAll(/(?<![.!?:]["'”’)*_]*\s+["'“‘(*_]*)(?<=[\p{L}\p{N},;)’'"”%–—-]\s+["'“‘(*_]*)\p{Lu}[\p{L}\p{M}]+/gu)].map((m) => m[0]);
}

/**
 * A number or a name the sentence has and its replacement has not, or null. Whole
 * words: bus 7 is not kept by "platform 17". `guide`: the text around it, where a
 * name that opens this sentence shows its capital in the middle of another.
 */
export function lostFact(sentence, text, guide = '') {
  const first = /^["'“‘(*_]*(\p{Lu}[\p{L}\p{M}]+)/u.exec(sentence)?.[1], known = names(guide);
  const has = new Set([...numbers(text), ...codes(text).map((c) => c.toLowerCase()), ...(String(text).toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [])]);
  return [...numbers(sentence), ...codes(sentence), ...names(sentence), ...(first && known.includes(first) ? [first] : [])].find((w) => !has.has(w.toLowerCase())) ?? null;
}

/** A phrase of the banned list that the sentence did not have before. */
function newTell(text, sentence) {
  let rest = text;
  for (let tell = firstTell(rest); tell; tell = firstTell(rest)) {
    if (!sentence.toLowerCase().includes(tell.toLowerCase())) return tell;
    rest = rest.replace(tell, ' ');
  }
  return null;
}

/**
 * Why a replacement may not be used, or null.
 * @param {{sentence: string, paragraph: string, heading?: boolean, field?: string}} item
 * @param {string} text
 * @param {{facts?: string}} [opts] `facts`: a text whose numbers and names may be used besides the paragraph's own
 */
export function refuseReplacement(item, text, { facts = '' } = {}) {
  const t = String(text ?? '').trim();
  if (t === item.sentence) return null;
  if (!t) return item.heading || item.field === 'q' ? 'a heading or a question cannot be cut' : null;
  if (/\n/.test(t)) return 'more than one line';
  // A search description has no room to grow.
  if (t.length > item.sentence.length + (item.field === 'description' ? 15 : 60)) return 'longer than the sentence it replaces';
  const known = `${item.paragraph}\n${facts}`;
  const added = newNumber(t, known);
  if (added) return `a number that was not there (${added})`;
  // "It opens at 9am." must not come back as "Entry costs $9.": the digit is known, the price is made up.
  const amounts = (s) => moneyClaims(s, { all: true }).map((m) => m.amount.replace(/[.,]+$/, ''));
  const price = amounts(t).find((a) => !amounts(item.sentence).includes(a));
  if (price) return `an amount of money nobody gave (${price})`;
  const spoken = new Set(topics(item.paragraph).map(stem));
  const topic = topics(t).find((w) => !spoken.has(stem(w)));
  if (topic) return `something the paragraph does not speak of ("${topic}")`;
  const words = new Set((known.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? []));
  const name = names(t).find((w) => !words.has(w.toLowerCase()) && !NO_NAME.has(w.toLowerCase()));
  if (name) return `a name that was not there (${name})`;
  const tell = newTell(t, item.sentence);
  return tell ? `a banned phrase ("${tell}")` : null;
}

/** Where a sentence stands in a text, as a sentence of its own; the last place first. */
export function placesOf(text, sentence) {
  const out = [];
  let at = 0;
  for (const line of text.split('\n')) {
    let from = at + MARK.exec(line)[1].length;
    for (const raw of splitSentences(line.slice(from - at))) {
      if (raw.trim() === sentence) out.push(from + raw.indexOf(sentence));
      from += raw.length;
    }
    at += line.length + 1;
  }
  return out.reverse();
}

/**
 * One sentence swapped inside a text, wherever it stands: a guide that says "It
 * closes at 6pm." twice was asked once. null: the sentence is not there. '': the
 * cut would leave nothing, or a heading with nothing under it.
 */
function swap(text, sentence, next) {
  const places = placesOf(text, sentence);
  return places.length ? places.reduce((t, at) => t && swapAt(t, at, sentence, next), text) : null;
}

/** A line left empty goes with its line break, and nothing else moves. */
function swapAt(text, at, sentence, next) {
  const s = text.lastIndexOf('\n', at - 1) + 1;
  const endRaw = text.indexOf('\n', at);
  const e = endRaw < 0 ? text.length : endRaw;
  let line = text.slice(s, at) + next + text.slice(at + sentence.length, e);
  if (!next) {
    const mark = MARK.exec(text.slice(s, e))[1]; // of the line as it was: a cut first sentence leaves a space
    const rest = line.slice(mark.length).replace(/\s{2,}/g, ' ').trim();
    line = rest ? mark + rest : '';
  }
  const head = text.slice(0, s), tail = text.slice(e);
  if (line) return head + line + tail;
  const above = head.trimEnd().split('\n').at(-1), below = tail.trimStart().split('\n')[0];
  if (/^\s*#{1,6}\s/.test(above) && (!below || /^#{1,6}\s/.test(below))) return '';
  if (!tail.trim()) return head.replace(/\n+$/, '') + tail;
  return head + (!head.trim() || head.endsWith('\n\n') ? tail.replace(/^\n+/, '') : tail.slice(1));
}

const STOP = /([.!?…])["'”’)*_\]]*$/;
/** The full stop a reply forgot: without it the next sentence runs on. */
const ended = (text, sentence) => {
  const stop = STOP.exec(sentence)?.[1];
  return !text || !stop || STOP.test(text) ? text : `${text.replace(/[,;:]$/, '')}${stop}`;
};

/**
 * Put the replacements in. A refused one leaves its sentence as it was; nothing
 * here can empty a field, and an FAQ whose whole answer was cut goes too while
 * three others remain (not with `dropFaq: false`: a guide already translated
 * cannot lose a question without all four translations being made again). An
 * answer without a text is no answer. The guide passed in is not touched.
 * @param {object} guide
 * @param {ReturnType<typeof sentencesOf>} items
 * @param {{n: number, text: string}[] | undefined} answers
 * @param {{facts?: string, dropFaq?: boolean, refuse?: (text: string, item: ReturnType<typeof sentencesOf>[number]) => string | null}} [opts] `refuse`: the caller's own objection to a text
 * @returns {{out: any, rewrote: number, cut: number, kept: {field: string, i: number, sentence: string, why: string}[]}}
 */
export function applySentences(guide, items, answers, { facts = '', dropFaq = true, refuse = () => null } = {}) {
  const byN = new Map((Array.isArray(answers) ? answers : []).filter((x) => typeof x?.text === 'string').map((x) => [Number(x.n), x.text.trim()]));
  const next = { ...guide, faq: Array.isArray(guide?.faq) ? guide.faq.map((x) => ({ ...x })) : guide?.faq };
  let rewrote = 0, cut = 0;
  const kept = [];
  const drop = new Set();
  items.forEach((item, k) => {
    const keep = (why) => kept.push({ field: item.field, i: item.i, sentence: item.sentence, why });
    if (!byN.has(k + 1)) return keep('no replacement came back');
    const text = ended(byN.get(k + 1), item.sentence);
    if (text === item.sentence) return undefined; // the model says it is fine as it is
    const why = refuseReplacement(item, text, { facts }) ?? (text ? refuse(text, item) : null);
    if (why) return keep(why);
    const box = item.field === 'q' || item.field === 'a' ? next.faq[item.i] : next;
    const changed = swap(String(box[item.field] ?? ''), item.sentence, text);
    if (changed === null) return keep('sentence not found');
    if (!changed.trim()) {
      if (dropFaq && item.field === 'a' && next.faq.length - drop.size > 3) { drop.add(item.i); cut++; return undefined; }
      return keep('it was all there was');
    }
    box[item.field] = changed;
    if (text) rewrote++; else cut++;
    return undefined;
  });
  if (drop.size) next.faq = next.faq.filter((_, i) => !drop.has(i));
  return { out: next, rewrote, cut, kept };
}
