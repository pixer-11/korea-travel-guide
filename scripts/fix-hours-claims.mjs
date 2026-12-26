// Put right the sentences the venue's opening hours contradict.
//
// The hours are the fact, so the PROSE is what changes, never the table. The
// guides that come here are those whose hours moved in the daily re-check
// (data/refresh-cursor.json, `moved`), when the text still gives a time of the
// old table. "Closes at 5pm" in a guide to a place now open until 6 contradicts
// nothing, and it is wrong all the same.
//
// A guide the audit flags beside the very table it was written from is NOT taken
// on. audit-hours-claims.mjs reads every clock time as the place's own, and the
// first live run (2026-12-24) "corrected" the timetable of the road to a temple,
// the start of a light show and the closing day of the museum next door. The gate
// holds a new guide it flags, and that one comes with --drafts; for the rest the
// audit names them and a person looks. A guide that had no hours until now is on
// the same list, with no table to compare: what the audit finds came with them.
//
// Until 2026-12-24 the whole article was rewritten: about seven cents a guide,
// and the four translations again in full, because nothing recorded what had
// changed. Now only the sentences about hours are sent (lib/hours-sentences.mjs),
// code puts the answers back, the paragraphs that changed are read once more as a
// whole, and the change is recorded so that translate-posts patches the
// translations instead of buying them again. About three and a half cents a guide.
//
//   node scripts/fix-hours-claims.mjs            # every guide whose hours moved
//   node scripts/fix-hours-claims.mjs --dry      # show the rewrites, change nothing
//   node scripts/fix-hours-claims.mjs --only=a,b # of those, these (backfill-details)
//   node scripts/fix-hours-claims.mjs --drafts   # held guides too (repair-held-posts)
import './lib/env.mjs';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { hoursProblems } from './audit-hours-claims.mjs';
import { editFrontmatter, readFrontmatter, splitFrontmatter } from './lib/frontmatter-edit.mjs';
import { crowdLine, hoursItems, hoursPrompt, linesOf, readingPrompt, repairHoursText, staleHints } from './lib/hours-sentences.mjs';
import { hoursArrived, hoursMoved, oldTables, sameHours } from './lib/hours-recheck.mjs';
import { factsChecked, loadFactsChecked } from './lib/facts-checked.mjs';
import { readAnswers, SENTENCES_TOOL } from './lib/sentence-swap.mjs';
import { HOUSE_STYLE } from './lib/prose-style.mjs';
import { plainHours } from './lib/plain-hours.mjs';
import { fieldDiff, recordRepair, pruneRecords, loadRecords, saveRecords } from './lib/prose-patch.mjs';
import { srcHashOfPostFile } from './lib/src-hash.mjs';

const DIR = 'src/content/posts';
const MODEL = process.env.WRITER_MODEL || 'claude-sonnet-5';
// The changed paragraphs are read once more as a whole, by the model that writes
// the guides: about a cent, for the few hundred words that changed.
const READER = process.env.READER_MODEL || 'claude-opus-5-5';
// A model that refuses a forced tool call is asked for it in words (lib/writer.mjs).
const NO_FORCED_TOOL = /opus-5-5|fable-5|mythos-5/;
const dry = process.argv.includes('--dry');
const drafts = process.argv.includes('--drafts');
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7)
  .split(',').map((s) => s.trim()).filter(Boolean);
// A strange day at Google must not become a strange day on the bill. What is
// left over stays on the lists above and is taken tomorrow; guides asked for by
// name are told they had no turn, so that repair-held-posts does not remember
// them as failures.
const MAX = Number(process.env.HOURS_FIX_MAX) > 0 ? Number(process.env.HOURS_FIX_MAX) : 25;
// A ledger that is there and cannot be read ends the run: taken for an empty one
// it would be written back empty.
const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {});
const monthYear = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

// Which tables moved, and what they were when the text was written.
const CURSOR = 'data/refresh-cursor.json';
const cursor = readJson(CURSOR);
const movedList = cursor.moved ?? {};
let cursorDirty = false;
const crossOff = (f) => { if (movedList[f] && !dry) { delete movedList[f]; cursorDirty = true; } };

// A rewrite the model answered and the checker still refused is not bought again
// until the file changes or two weeks pass, then four, then six. repair-held-posts
// keeps the same memo for the held guides it sends here (--drafts).
const MEMO = 'data/hours-fix-failed.json';
const MEMO_DAYS = 14;
const memo = readJson(MEMO);
let memoDirty = false;
const fileHash = (raw) => createHash('sha1').update(raw).digest('hex').slice(0, 16);
const remembered = (slug, raw) => !drafts && memo[slug]?.hash === fileHash(raw)
  && (Date.now() - Date.parse(memo[slug].at ?? '')) / 864e5 < MEMO_DAYS * (memo[slug].tries ?? 1);

const guideOf = (raw, fm) => ({
  description: fm.description ?? '', quickAnswer: fm.quickAnswer ?? '', faq: fm.faq ?? [],
  body: splitFrontmatter(raw).body.replace(/\r\n/g, '\n'),
});

/** The file with the guide's text in it, every other byte as it was. */
function fileWith(raw, before, g) {
  const changes = {};
  for (const k of ['description', 'quickAnswer']) if (g[k] !== before[k]) changes[k] = g[k];
  if (JSON.stringify(g.faq) !== JSON.stringify(before.faq)) changes.faq = g.faq;
  const head = Object.keys(changes).length ? editFrontmatter(raw, changes) : raw;
  if (g.body === before.body) return head;
  // A bare tilde is strikethrough in Markdown (repair-prose.mjs has the case).
  const body = g.body.replace(/(^|[^\\])~/g, '$1\\~').replace(/\n/g, raw.includes('\r\n') ? '\r\n' : '\n');
  return head.slice(0, head.length - splitFrontmatter(head).body.length) + body;
}

/** "At the moment it opens at 9am" is how a rewrite likes to say it; the guide says "It opens at 9am". */
const plainGuide = (g) => ({
  ...g, description: plainHours(g.description), quickAnswer: plainHours(g.quickAnswer),
  faq: g.faq.map((x) => ({ ...x, a: plainHours(x.a) })), body: plainHours(g.body),
});

/** What the audit says of the guide beside another table, without the table it quotes. */
const bare = (p) => p.replace(/ \([^()]*… \)$/, '');
const flaggedBeside = (raw, fm, table) => new Set(hoursProblems(editFrontmatter(raw, { place: { ...fm.place, openingHours: table } })).map(bare));

const checked = loadFactsChecked();
const queue = [], alone = [];
let rested = 0;
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.md'))) {
  const slug = f.slice(0, -3);
  if (only.length && !only.includes(slug)) continue;
  const raw = readFileSync(join(DIR, f), 'utf8');
  if (!drafts && /^draft:\s*true\s*$/m.test(raw)) continue;
  const flagged = hoursProblems(raw);
  const tables = oldTables(movedList[f]), arrived = hoursArrived(movedList[f]);
  if (!flagged.length && !tables.length) { crossOff(f); continue; }
  if (!hoursMoved(movedList[f]) && factsChecked(checked, slug)) {
    if (only.length || arrived) console.log(`  ✗ ${f}: not attempted, a person read its facts against official pages`);
    continue;
  }
  if (!tables.length && !arrived && !drafts) { alone.push(slug); continue; }
  const fm = readFrontmatter(raw);
  const now = fm?.place?.openingHours ?? [];
  const office = Boolean(tables.length && !now.length && fm?.place?.hoursOmitted);
  // Hours that went and came back leave the table in between, if a repair ever quoted it.
  const was = office || now.length ? tables.filter((t) => !sameHours(t, now)) : [];
  const moved = was.length ? { was, wasRead: was[0] === tables[0] ? monthYear(movedList[f].read) : '', office } : null;
  const before = guideOf(raw, fm);
  // What the audit said beside every older table as well is not the move's doing:
  // the bus still leaves at 6:25am. A guide written without hours was never held
  // against any, so all of it counts.
  const olds = moved && !office && !arrived ? moved.was.map((t) => flaggedBeside(raw, fm, t)) : [];
  const caused = (list) => (olds.length ? list.filter((p) => !olds.every((o) => o.has(bare(p)))) : list);
  const problems = caused(flagged);
  const hints = moved ? staleHints(hoursItems(before, { office, was: moved.was, now }).map((x) => x.sentence), moved.was, now) : [];
  if (!problems.length && !hints.length) { crossOff(f); continue; } // the text never quoted what moved
  if (remembered(slug, raw)) { rested++; continue; }
  queue.push({ f, slug, raw, fm, now, before, moved, problems, caused, hints, crowds: office ? '' : crowdLine(fm?.place?.busyness, now) });
}
if (alone.length) console.log(`${alone.length} flagged guide(s) whose hours did not move, left for a person: ${alone.join(', ')}`);
for (const f of Object.keys(movedList)) if (!existsSync(join(DIR, f))) crossOff(f);
if (rested) console.log(`${rested} post(s) left alone: the same text already failed this repair (${MEMO})`);

const save = () => {
  if (cursorDirty) writeFileSync(CURSOR, JSON.stringify(cursor, null, 2) + '\n');
  if (memoDirty) writeFileSync(MEMO, JSON.stringify(memo, null, 1) + '\n');
};
if (!queue.length) { save(); console.log('nothing to fix'); process.exit(0); }
// A closed door first, then the merely outdated.
queue.sort((a, b) => Number(b.problems.length > 0) - Number(a.problems.length > 0));
console.log(`${queue.length} post(s) to correct${queue.length > MAX ? `, ${MAX} of them now` : ''}\n`);

const client = new Anthropic({ maxRetries: 6 });
const today = monthYear(new Date());

let answered = 0;
/** One request; its answers, or an error when the reply is not a list of them. */
async function request(model, prompt, count) {
  const loose = NO_FORCED_TOOL.test(model);
  const msg = await client.messages.create({
    model,
    max_tokens: loose ? 8000 : 4000,
    tools: [SENTENCES_TOOL],
    tool_choice: loose ? { type: 'auto' } : { type: 'tool', name: SENTENCES_TOOL.name },
    messages: [{ role: 'user', content: prompt + (loose ? `\n\nAnswer ONLY by calling the ${SENTENCES_TOOL.name} tool. Do not reply with plain text.` : '') }],
  });
  if (msg.stop_reason === 'max_tokens') throw new Error('reply cut at max_tokens');
  const use = msg.content.find((b) => b.type === 'tool_use');
  if (!use) throw new Error(`no ${SENTENCES_TOOL.name} call came back (${msg.stop_reason})`);
  return readAnswers(use.input, count);
}
const about = ({ fm, now, moved, crowds }) => ({
  name: fm.place?.name || fm.title, where: [fm.region, fm.country].filter(Boolean).join(', '),
  now, today, crowds, office: Boolean(moved?.office), style: HOUSE_STYLE,
});
async function ask(post, items, findings, hints) {
  const answers = await request(MODEL, hoursPrompt(items, { ...about(post), was: post.moved?.was, wasRead: post.moved?.wasRead, findings, hints }), items.length);
  answered++;
  return answers;
}
/** The corrections stand without it, so a reading that fails is only a line in the log. */
const read = (post, items) => request(READER, readingPrompt(items, about(post)), items.length)
  .catch((e) => { console.log(`  · ${post.f}: not read through: ${e.message}`); return []; });

const patches = loadRecords();
let fixed = 0, failed = 0, patchesDirty = false;
if (only.length) for (const { f } of queue.slice(MAX)) console.log(`  ✗ ${f}: not attempted, ${MAX} guides a run`);
for (const post of queue.slice(0, MAX)) {
  const { f, slug, raw, fm, before, now, moved, problems, caused, hints, crowds } = post;
  try {
    const r = await repairHoursText(before, {
      problems, hints, now, was: moved?.was, office: Boolean(moved?.office), busyness: fm.place?.busyness,
      facts: [...now, crowds, fm.place?.name, fm.title, fm.region, fm.country].filter(Boolean).join('\n'),
      problemsOf: (g) => caused(hoursProblems(fileWith(raw, before, g))), flagsOf: (g) => hoursProblems(fileWith(raw, before, g)),
      ask: (items, findings, leads) => ask(post, items, findings, leads),
      read: (items) => read(post, items),
    });
    // Every sentence that went in agrees with the hours on its own, and nothing in
    // r.left is new (repairHoursText refuses both): what is done may stay while the
    // rest waits.
    const done = !r.left.length && !r.notUsed.length;
    r.guide = fm.category === 'event' ? r.guide : plainGuide(r.guide);
    const text = fileWith(raw, before, r.guide);
    if (text !== raw && dry) {
      const old = linesOf(before);
      for (const l of linesOf(r.guide)) if (!old.includes(l)) console.log(`    + ${l.slice(0, 500)}`);
    } else if (text !== raw) {
      writeFileSync(join(DIR, f), text);
      // So translate-posts patches the four translations (lib/prose-patch.mjs). A
      // guide that lost a question is translated again in full.
      if (r.guide.faq.length === before.faq.length) {
        recordRepair(patches, slug, srcHashOfPostFile(raw), srcHashOfPostFile(text), fieldDiff(before, r.guide));
        patchesDirty = true;
      }
    }
    // Success is "the auditor is satisfied and no sentence the model wanted changed
    // still says the old thing", not "the model replied". Otherwise the table the
    // guide was written from stays on the list: "closes at 5pm" in a place now open
    // until 6 is no contradiction, and only that list remembers it is wrong.
    if (!done) {
      if (!dry && !drafts) {
        const hash = fileHash(text);
        memo[slug] = { hash, at: new Date().toISOString(), tries: memo[slug]?.hash === hash ? (memo[slug].tries ?? 1) + 1 : 1 };
        memoDirty = true;
      }
      const why = r.notUsed.map((k) => `${k.sentence ? `"${k.sentence.slice(0, 60)}": ` : ''}${k.why}`).join('; ').slice(0, 300);
      throw new Error(r.left.length ? `rewrite still contradicts hours: ${r.left.join(' | ')}${why ? ` (${why})` : ''}` : `an outdated sentence stays: ${why}`);
    }
    crossOff(f);
    if (memo[slug] && !dry && !drafts) { delete memo[slug]; memoDirty = true; }
    console.log(`  ✓ ${f}: ${r.rewrote} sentence(s) rewritten, ${r.cut} cut${moved ? (moved.office ? ', office hours taken off' : ', hours moved') : ''}`);
    for (const s of r.apart) console.log(`    still tells days apart: ${s.slice(0, 200)}`);
    fixed++;
  } catch (e) {
    console.log(`  ✗ ${f}: ${e.message}`);
    failed++;
  }
}

if (patchesDirty) saveRecords(pruneRecords(patches));
save();
console.log(`\n${dry ? 'would fix' : 'fixed'} ${fixed}, failed ${failed}`);
// One guide that could not be helped is a quiet line. No usable reply to anything
// (no key, no credit, a model that changed its habits) is a repair that is off.
if (!answered) { console.error('⛔ not one request came back with an answer: this repair did not run'); process.exitCode = 1; }
