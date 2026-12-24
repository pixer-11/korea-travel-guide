// Put right the sentences the venue's opening hours contradict.
//
// audit-hours-claims.mjs finds them; this fixes them. The hours are the fact, so
// the PROSE is what changes, never the table. Two kinds of guide come here:
//   · one the audit flags: the text sends readers to a closed door;
//   · one whose hours moved in the daily re-check (data/refresh-cursor.json,
//     `moved`), when the text still gives a time of the old table. "Closes at
//     5pm" in a guide to a place now open until 6 contradicts nothing, and it is
//     wrong all the same.
//
// Until 2026-12-24 the whole article was rewritten: about seven cents a guide,
// and the four translations again in full, because nothing recorded what had
// changed. Now only the sentences about hours are sent (lib/hours-sentences.mjs),
// code puts the answers back, and the change is recorded so that translate-posts
// patches the translations instead of buying them again.
//
//   node scripts/fix-hours-claims.mjs            # every guide of the two kinds
//   node scripts/fix-hours-claims.mjs --dry      # show the rewrites, change nothing
//   node scripts/fix-hours-claims.mjs --only=a,b
//   node scripts/fix-hours-claims.mjs --drafts   # held guides too (repair-held-posts)
import './lib/env.mjs';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { hoursProblems } from './audit-hours-claims.mjs';
import { editFrontmatter, readFrontmatter, splitFrontmatter } from './lib/frontmatter-edit.mjs';
import { crowdLine, hoursItems, hoursPrompt, repairHoursText, staleHints } from './lib/hours-sentences.mjs';
import { oldTables, sameHours } from './lib/hours-recheck.mjs';
import { readAnswers, SENTENCES_TOOL } from './lib/sentence-swap.mjs';
import { HOUSE_STYLE } from './lib/prose-style.mjs';
import { fieldDiff, recordRepair, pruneRecords, loadRecords, saveRecords } from './lib/prose-patch.mjs';
import { srcHashOfPostFile } from './lib/src-hash.mjs';

const DIR = 'src/content/posts';
const MODEL = process.env.WRITER_MODEL || 'claude-sonnet-5';
// A model that refuses a forced tool call is asked for it in words (lib/writer.mjs).
const NO_FORCED_TOOL = /opus-5-5|fable-5|mythos-5/.test(MODEL);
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
const linesOf = (g) => [g.description, g.quickAnswer, g.body, ...g.faq.flatMap((x) => [x?.q, x?.a])].filter(Boolean).join('\n').split('\n');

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

const queue = [];
let rested = 0;
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.md'))) {
  const slug = f.slice(0, -3);
  if (only.length && !only.includes(slug)) continue;
  const raw = readFileSync(join(DIR, f), 'utf8');
  if (!drafts && /^draft:\s*true\s*$/m.test(raw)) continue;
  const problems = hoursProblems(raw);
  const tables = oldTables(movedList[f]);
  if (!problems.length && !tables.length) continue;
  const fm = readFrontmatter(raw);
  const now = fm?.place?.openingHours ?? [];
  const office = Boolean(tables.length && !now.length && fm?.place?.hoursOmitted);
  // Hours that went and came back leave the table in between, if a repair ever quoted it.
  const was = office || now.length ? tables.filter((t) => !sameHours(t, now)) : [];
  const moved = was.length ? { was, wasRead: was[0] === tables[0] ? monthYear(movedList[f].read) : '', office } : null;
  const before = guideOf(raw, fm);
  const hints = moved ? staleHints(hoursItems(before, { office }).map((x) => x.sentence), moved.was, now) : [];
  if (!problems.length && !hints.length) { crossOff(f); continue; } // the text never quoted what moved
  if (remembered(slug, raw)) { rested++; continue; }
  queue.push({ f, slug, raw, fm, now, before, moved, problems, hints, crowds: office ? '' : crowdLine(fm?.place?.busyness, now) });
}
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
async function ask({ fm, now, moved, crowds }, items, findings, hints) {
  const prompt = hoursPrompt(items, {
    name: fm.place?.name || fm.title, where: [fm.region, fm.country].filter(Boolean).join(', '),
    now, was: moved?.was, wasRead: moved?.wasRead, today, findings, hints, crowds, office: Boolean(moved?.office), style: HOUSE_STYLE,
  });
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: NO_FORCED_TOOL ? 8000 : 4000,
    tools: [SENTENCES_TOOL],
    tool_choice: NO_FORCED_TOOL ? { type: 'auto' } : { type: 'tool', name: SENTENCES_TOOL.name },
    messages: [{ role: 'user', content: prompt + (NO_FORCED_TOOL ? `\n\nAnswer ONLY by calling the ${SENTENCES_TOOL.name} tool. Do not reply with plain text.` : '') }],
  });
  if (msg.stop_reason === 'max_tokens') throw new Error('reply cut at max_tokens');
  const use = msg.content.find((b) => b.type === 'tool_use');
  if (!use) throw new Error(`no ${SENTENCES_TOOL.name} call came back (${msg.stop_reason})`);
  const answers = readAnswers(use.input, items.length);
  answered++;
  return answers;
}

const patches = loadRecords();
let fixed = 0, failed = 0, patchesDirty = false;
if (only.length) for (const { f } of queue.slice(MAX)) console.log(`  ✗ ${f}: not attempted, ${MAX} guides a run`);
for (const post of queue.slice(0, MAX)) {
  const { f, slug, raw, fm, before, now, moved, problems, hints, crowds } = post;
  try {
    const r = await repairHoursText(before, {
      problems, hints, now, was: moved?.was, office: Boolean(moved?.office), busyness: fm.place?.busyness,
      facts: [...now, crowds, fm.place?.name, fm.title, fm.region, fm.country].filter(Boolean).join('\n'),
      problemsOf: (g) => hoursProblems(fileWith(raw, before, g)),
      ask: (items, findings, leads) => ask(post, items, findings, leads),
    });
    // Every sentence that went in agrees with the hours on its own, and nothing in
    // r.left is new (repairHoursText refuses both), so an unfinished repair is
    // still a better guide than the one before it.
    const done = !r.left.length && !r.notUsed.length;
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
