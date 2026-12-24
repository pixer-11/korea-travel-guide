#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  PROSE REPAIR — acts on what the weekly content audit finds.
//
//  full-content-audit.mjs has been reading every post with a vision-and-prose
//  model since July and writing its findings to data/full-audit.json. Nothing
//  read the prose half. On 2026-08-05 that file held 99 posts with 122 findings,
//  88 of them `invented-specifics` — menu items, prices and street scenes the
//  writer had no source for — and every one was live. The audit workflow's own
//  header says "READ-ONLY (no fixes)", and the Telegram message sent a count.
//
//  So the count is now a work queue. Each finding quotes the exact span it
//  objects to; this asks the model to repair THAT span and nothing else, under
//  closed-world rules: it may delete an unverifiable claim, it may generalise it,
//  it may never invent a replacement fact. Facts that come from Google Places
//  (hours, rating, address, phone) live in the frontmatter and are not touched.
//
//   DRY=1 node scripts/repair-prose.mjs           # show the rewrites
//   node scripts/repair-prose.mjs --limit 5       # repair a few
//   node scripts/repair-prose.mjs                 # repair everything queued
// ─────────────────────────────────────────────────────────────
import './lib/env.mjs';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { srcHashOfPostFile } from './lib/src-hash.mjs';
import { paragraphDiff, recordRepair, pruneRecords, loadRecords, saveRecords, cleanRepairOutput } from './lib/prose-patch.mjs';
import { recordBacksQuote } from './lib/record-claim.mjs';
import { isStableBackground } from './lib/stable-background.mjs';
import { loadFactsChecked, withoutCheckedFacts } from './lib/facts-checked.mjs';
import { runBatch, batchWaitMin } from './lib/claude-batch.mjs';

const POSTS = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const AUDIT = fileURLToPath(new URL('../data/full-audit.json', import.meta.url));
const DRY = process.env.DRY === '1';
const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i > -1 ? Number(process.argv[i + 1]) : Infinity;
})();
const MODEL = 'claude-sonnet-5';

if (!process.env.ANTHROPIC_API_KEY) { console.error('ANTHROPIC_API_KEY missing'); process.exit(1); }
const client = new Anthropic({ maxRetries: 6 });

// What each finding type means, in the model's terms. Kept explicit so a repair
// cannot drift into "rewrite the article".
const RULES = {
  'invented-specifics':
    'This span states something the writer could not have verified — a menu item, a price, a named dish, a street scene, a claim about what vendors sell. Remove the unverifiable detail. You may keep a general, honestly-hedged version ("regional Aragonese cooking") if the sentence needs one, but you may NOT substitute a different specific.',
  'symbol-in-prose':
    'This span leaks an internal data value into reader-facing text (a "$$" price level, "price level 2"). Rewrite it as plain language a reader would use, or drop it.',
  'broken-markdown':
    'This span has markdown that will not render where it sits (bold inside a link, stray asterisks, nesting the file cannot express). Fix the markup so it renders, changing no words.',
  'foreign-fragment':
    'This span leaves an untranslated fragment (a floor number, a local-script street address) inside English prose. Either render it in English or remove it — the full address already lives in the fact box.',
  'ai-tell':
    'This span is a phrase the owner banned on 2026-09-08 because it reads as machine-written travel copy ("hidden gem", "in the heart of", "must-visit", "isn\'t just X, it\'s Y", "rich history", "foodie paradise"). Rewrite the SENTENCE it sits in so the phrase is gone and the sentence says something concrete a visitor could act on, or simply cut the phrase if the sentence stands without it. Invent no new facts: use only what the sentence already claims.',
  'other-glaring':
    'This span contains an obvious writing error — broken grammar, a contradiction, a nonsense claim. Fix it minimally.',
};

// One request, so a batched first attempt and a direct call cannot drift apart.
function repairParams(body, findings, title) {
  const list = findings.map((f, i) =>
    `${i + 1}. [${f.type}] quoted span: "${f.quote}"\n   ${RULES[f.type] || 'Fix this span.'}`).join('\n');
  return {
    model: MODEL,
    max_tokens: 8000,
    messages: [{
      role: 'user',
      content: `Below is the markdown body of a published travel guide, "${title}". An editorial audit flagged the spans listed underneath.

Repair ONLY those spans. Rules:
- Change nothing else. Every other sentence must come back byte-identical.
- Never invent a replacement fact. If a detail cannot be verified, remove it or generalise it honestly.
- Do not add hedging boilerplate ("it is said that", "reportedly") — just don't make the claim.
- Write about the place only: never mention a listing, Google, data, an update or the guide itself.
- Keep the voice and length; do not summarise the article.
- Keep all markdown structure (headings, lists, links) intact.

Findings:
${list}

Reply with ONLY the full repaired markdown body. No preamble, no code fence.

---
${body}`,
    }],
  };
}

// `reply`: the answer a batch already fetched for this post.
async function repair(body, findings, title, reply = null) {
  const msg = reply || await client.messages.create(repairParams(body, findings, title));
  return (msg.content.find((c) => c.type === 'text')?.text || '').trim();
}

const CHECKED = loadFactsChecked();
const audit = JSON.parse(await readFile(AUDIT, 'utf8'));
const rows = (Array.isArray(audit) ? audit : audit.results || Object.values(audit))
  .filter((r) => Array.isArray(r.prose) && r.prose.length && r.slug);

// What a row still asks the model to fix, or null when nothing does. Worked out
// once per row: the batch below must pick the very posts the loop will reach.
const candidates = new Map();
async function candidate(row) {
  if (!candidates.has(row)) candidates.set(row, await readCandidate(row));
  return candidates.get(row);
}

async function readCandidate(row) {
  const path = join(POSTS, `${row.slug}.md`);
  if (!existsSync(path)) return null;
  const raw = await readFile(path, 'utf8');
  const cut = raw.indexOf('\n---', 3);
  let fm; try { fm = yaml.load(raw.slice(4, cut)); } catch { return null; }
  const body = raw.slice(cut + 4);

  // Only act on findings whose quoted span is still present — the post may have
  // been rewritten since the audit ran.
  let live = row.prose.filter((f) => f.quote && body.includes(f.quote));
  // The post's own address or event days, called "invented" because the
  // auditor was never shown them (lib/record-claim, 10-11): not a defect.
  live = live.filter((f) => {
    const backed = f.type === 'invented-specifics' && recordBacksQuote(f.quote, fm);
    if (backed) console.log(`   ✓ the post's own address or event dates, not repaired: « ${String(f.quote).slice(0, 70)} »`);
    // Stable background on an event or attraction page (a history date, a seat
    // count, a line-up): 19 of 24 such findings checked true on 11-01, and the
    // rule for this type deletes them (lib/stable-background).
    const background = !backed && f.type === 'invented-specifics' && isStableBackground(f.quote, fm.category);
    if (background) console.log(`   ✓ stable background, not repaired: « ${String(f.quote).slice(0, 70)} »`);
    return !backed && !background;
  });
  // An "invented" hours/price finding whose numbers all appear in the venue's
  // own record is the auditor disagreeing with live data, not a defect — the
  // writer was instructed to state those (writer.mjs). Repairing them hedges
  // facts and re-queues four translations per post (222 of 241 on 08-15).
  // Deterministic: every clock token in the quote must appear in openingHours.
  const hoursStr = Array.isArray(fm.place?.openingHours) ? fm.place.openingHours.join(' ').toLowerCase() : '';
  // The crowd hours are verified data too, and were not in this filter: 57 of the
  // 63 clock-quoting findings on the 2026-09-05 run sat on a post carrying a
  // busyness block, and every one of them reached the repair model — which then
  // hedged away the one fact nobody else publishes. Same exemption, same shape.
  const bz = fm.place?.busyness;
  // An hour in this data means the hour it STARTS: busy at 22 covers 22:00-23:00,
  // so "busy until 11pm" is the correct way to say it and "until 10pm" would be
  // wrong. Both the hour and its end are therefore verified. Measured on the
  // 2026-09-05 run: 19 of the 57 clock-quoting findings on posts with this data
  // matched the start hours alone; all 57 match once the end boundary counts.
  // Without it we would keep paying a model to hedge sentences that are right.
  const fmtHr = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
  const crowdHours = bz
    ? [bz.weekdayQuiet, bz.weekdayBusy, bz.weekendQuiet, bz.weekendBusy].filter(Array.isArray).flat()
    : [];
  const crowdStr = crowdHours.length
    ? [...crowdHours.map(fmtHr), ...crowdHours.map((h) => fmtHr((h + 1) % 24))].join(' ')
    : '';
  const verifiedStr = `${hoursStr} ${crowdStr}`.trim();
  if (verifiedStr) {
    live = live.filter((f) => {
      if (f.type !== 'invented-specifics') return true;
      const clocks = String(f.quote).toLowerCase().match(/\d{1,2}(?::\d{2})?\s*(?:am|pm)/g) || [];
      if (!clocks.length) return true;
      const verified = clocks.every((c) => verifiedStr.includes(c.replace(/\s+/g, ' ').trim()) || verifiedStr.includes(c.replace(/\s*(am|pm)/, ' $1')) || verifiedStr.includes(c.replace(/\s+/g, '')));
      if (verified) console.log(`   ✓ verified against the venue record (hours or measured crowd), not repaired: « ${String(f.quote).slice(0, 70)} »`);
      return !verified;
    });
  }
  // Facts read against official pages by hand: the auditor saw only our record.
  const found = live.length;
  live = withoutCheckedFacts(live, CHECKED, row.slug);
  if (live.length < found) console.log(`   ✓ facts checked by hand, ${found - live.length} finding(s) not repaired: ${row.slug}`);
  return live.length ? { path, raw, cut, fm, body, live } : null;
}

// The weekly run has no one waiting on it, so its first attempts go out as one
// batch at half price. The loop is unchanged: it still stops at LIMIT repairs,
// and a post it reaches past the batched ones (an earlier repair failed) or one
// the batch did not return is asked directly, as before. A dry run is someone
// reading the rewrites, so it goes direct.
const firsts = new Map();
if (!DRY) {
  const asks = [];
  for (const row of rows) {
    if (asks.length >= LIMIT) break;
    const c = await candidate(row);
    if (c) asks.push({ id: row.slug, params: repairParams(c.body.trim(), c.live, c.fm.title) });
  }
  // The audit step before this one can already have spent most of the job: a
  // slow batch and 400 audits reach minute 291, and a 60+30-minute wait here
  // would hit GitHub's 360 before anything is committed (Codex, 11-09).
  const waitMin = batchWaitMin(60);
  if (waitMin > 0) for (const [id, msg] of await runBatch(client, asks, { waitMin })) firsts.set(id, msg);
}

let done = 0, skipped = 0, failed = 0;
const patches = loadRecords();
for (const row of rows) {
  if (done >= LIMIT) break;
  const found = await candidate(row);
  if (!found) { skipped++; continue; }
  const { path, raw, cut, fm, body, live } = found;

  console.log(`\n📝 ${row.slug} — ${live.map((f) => f.type).join(', ')}`);
  for (const f of live) console.log(`   « ${String(f.quote).slice(0, 90)} »`);

  let out;
  try { out = await repair(body.trim(), live, fm.title, firsts.get(row.slug) ?? null); }
  catch (e) { console.log(`   ⚠️  model error — left alone (${String(e.message).slice(0, 60)})`); failed++; continue; }

  // Guards: a repair that deletes the article, or that still contains the exact
  // span it was asked to fix, is not a repair.
  if (!out || out.length < body.trim().length * 0.6) {
    console.log('   ⚠️  rewrite came back too short — left alone'); failed++; continue;
  }
  const stillThere = live.filter((f) => out.includes(f.quote));
  if (stillThere.length === live.length) {
    console.log('   ⚠️  every flagged span survived unchanged — left alone'); failed++; continue;
  }
  if (stillThere.length) console.log(`   ⚠️  ${stillThere.length} of ${live.length} span(s) unchanged`);
  // The prompt's own "---" separator came back as the first line once and was
  // written under the frontmatter (Cactus Valley, 2026-10-03; lib/prose-patch).
  const cleaned = cleanRepairOutput(out, body);
  if ('reason' in cleaned) { console.log(`   ⚠️  ${cleaned.reason} — left alone`); failed++; continue; }
  out = cleaned.out;

  if (DRY) { done++; continue; }
  // Keep the frontmatter BYTE-IDENTICAL. Re-dumping it through js-yaml rewrites
  // the whole block — it stripped the quotes off every hero URL on the first run
  // here — and this script has no business touching structured data it did not
  // change. Only the body was repaired, so only the body is replaced.
  const head = raw.slice(0, cut + 4);
  // The model hands back "~100 min" where the body had "\~100 min" — a bare
  // tilde is strikethrough in Markdown, and the validator then flagged the
  // repaired Nagoya guide and (until the gate was scoped) the whole weekly
  // batch with it (2026-08-23). Same escape the discoverer applies at birth.
  out = out.replace(/(^|[^\\])~/g, '$1\\~');
  const next = `${head}\n${out}\n`;
  await writeFile(path, next, 'utf8');
  // What changed, so translate-posts can patch the four translations instead of
  // re-translating them whole (lib/prose-patch.mjs; 339 calls on 09-27).
  recordRepair(patches, row.slug, srcHashOfPostFile(raw), srcHashOfPostFile(next), paragraphDiff(body, out));
  console.log('   ✓ repaired');
  done++;
}

if (!DRY && done) saveRecords(pruneRecords(patches));

console.log(`\n📦 prose repair — repaired ${done} · skipped ${skipped} · failed ${failed}${DRY ? ' (DRY)' : ''}`);
console.log(`PROSE_REPAIR_SUMMARY repaired=${done} skipped=${skipped} failed=${failed}`);
