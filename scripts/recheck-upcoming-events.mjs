#!/usr/bin/env node
// Re-check live, upcoming event guides against the web and act on what is
// reliable (lib/event-recheck): hold a cancelled, misplaced or already-held
// event, rewrite one whose date moved, stamp one that is confirmed. Runs inside
// discover-events.yml, before translation, so a rewritten guide is translated
// in the same run.
//
//   node scripts/recheck-upcoming-events.mjs                  # act (CI)
//   REPORT_ONLY=1 node scripts/recheck-upcoming-events.mjs out.json   # look only
// Env: FROM / TO (default today+3 .. today+45), RECHECK_MAX (default 80),
// RECHECK_ALL=1 ignores the 21-day stamp, BATCH_WAIT_MIN (default 40).
//
// The first pass (12-01, by hand from the same verdicts): 445 guides, 21 held,
// 19 rewritten. Requests go through the Message Batches API at half price;
// whatever the batch does not return in time is asked directly. Failures never
// stop the job: a guide that cannot be checked is left as it was.
import './lib/env.mjs';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import Anthropic from '@anthropic-ai/sdk';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFrontmatter, editFrontmatter, splitFrontmatter, DELETE } from './lib/frontmatter-edit.mjs';
import { bracketsBalanced, endsInAbbreviation } from '../src/lib/sentence-boundary.mjs';
import { verifyPrompt, parseVerdict, applyVerdict, humanDate } from './lib/event-verify.mjs';
import { recheckAction, isDue, needsSecondLook, secondLook, ticketToStore } from './lib/event-recheck.mjs';
import { checkLink } from './lib/official-link.mjs';
import { EVENT_GUIDANCE } from './lib/event-guidance.mjs';
import { nextEditionTitle } from './lib/event-refresh.mjs';
import { runBatch } from './lib/claude-batch.mjs';
import { writeArticle } from './lib/writer.mjs';
import { clip } from './lib/serp.mjs';
import { eventSchemaName } from '../src/lib/eventName.mjs';
import { isRecurringEvent } from '../src/lib/eventRecurrence.mjs';
import { isMonthOnlyEvent } from '../src/lib/eventDates.mjs';

const REPORT_ONLY = process.env.REPORT_ONLY === '1';
const OUT = process.argv[2] || null;
const POSTS = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
const FROM = process.env.FROM || addDays(today, 3);
const TO = process.env.TO || addDays(today, 45);
const MAX = Number(process.env.RECHECK_MAX || 80);
const MODEL = process.env.WRITER_MODEL || 'claude-sonnet-5';

/** The claim a live guide makes, in the shape lib/event-verify asks about. */
const claimOf = (data) => ({
  name: eventSchemaName(data.title),
  city: data.region,
  startDate: iso(data.eventStartDate),
  endDate: iso(data.eventEndDate) || iso(data.eventStartDate),
  venue: typeof data.eventVenue === 'string' ? data.eventVenue : null,
  summary: data.quickAnswer || data.description || null,
});

const guides = [];
for (const f of readdirSync(POSTS).filter((f) => f.endsWith('.md')).sort()) {
  let data, raw;
  try { raw = splitFrontmatter(readFileSync(join(POSTS, f), 'utf8')).body; data = readFrontmatter(readFileSync(join(POSTS, f), 'utf8')); } catch { continue; }
  if (data.category !== 'event' || data.draft === true) continue;
  const start = iso(data.eventStartDate);
  if (!start || start > TO) continue;
  // "Sometime in December" is stored as Dec 1..31, so from the 28th of November
  // its start was already behind FROM and nobody ever asked again: Osaka's
  // marathon was published as run in November (it is in February) and Istanbul
  // sent readers to a stage held in Bangkok (2026-12-22, 18 such guides). A
  // month-only guide stays in the queue until the month is over.
  // Some are stored as the 1st alone, so the month is over on ITS last day.
  const end = iso(data.eventEndDate) || start;
  const monthEnd = new Date(Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const monthOnly = start < FROM && monthEnd >= today && isMonthOnlyEvent(data.eventStartDate, data.eventEndDate, raw);
  if (start < FROM && !monthOnly) continue;
  if (!REPORT_ONLY && process.env.RECHECK_ALL !== '1' && !isDue(data.eventVerifiedOn, today, data.eventCheckedOn)) continue;
  guides.push({ slug: f.replace(/\.md$/, ''), data, claim: claimOf(data), recurring: isRecurringEvent(data) });
}
// Soonest first: a wrong date matters most to the guide people read this week.
guides.sort((a, b) => a.claim.startDate.localeCompare(b.claim.startDate));
const asked = guides.slice(0, MAX);
console.log(`RECHECK ${asked.length} of ${guides.length} due live event guides starting ${FROM}..${TO}${REPORT_ONLY ? ' (report only)' : ''}`);
if (!asked.length) process.exit(0);

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 6 });
const CAN_DISABLE_THINKING = !/opus-5-5|fable-5|mythos-5/.test(MODEL);
const params = (g) => ({
  model: MODEL, max_tokens: 3000,
  ...(CAN_DISABLE_THINKING ? { thinking: { type: 'disabled' } } : {}),
  tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
  messages: [{ role: 'user', content: verifyPrompt(g.claim, g.data.country) }],
});
let got = new Map();
try { got = await runBatch(client, asked.map((g) => ({ id: g.slug, params: params(g) })), { waitMin: Number(process.env.BATCH_WAIT_MIN || 40) }); }
catch (e) { console.log(`  ⚠️ batch failed (${String(e.message).slice(0, 120)}) — asking directly`); }
const textOf = (m) => (m?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');

const results = new Array(asked.length);
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let i = next++; i < asked.length; i = next++) {
    const g = asked[i];
    let v = parseVerdict(textOf(got.get(g.slug)));
    if (!v) { try { v = parseVerdict(textOf(await client.messages.create(params(g)))); } catch { v = null; } }
    const applied = v ? applyVerdict({ ...g.claim }, v, g.data.country) : { ok: false, why: 'no readable verdict' };
    let act = recheckAction({ claim: g.claim, country: g.data.country, recurring: g.recurring, verdict: v, applied, today });
    if (needsSecondLook({ claim: g.claim, recurring: g.recurring, verdict: v, applied, act })) {
      // Without the dates and without the summary that repeats them.
      const blind = { ...g, claim: { ...g.claim, startDate: null, endDate: null, summary: null } };
      let v2 = null;
      try { v2 = parseVerdict(textOf(await client.messages.create(params(blind)))); } catch { /* one reply only: the guide stays as it is */ }
      act = secondLook({ claim: g.claim, applied, second: v2 ? applyVerdict({ ...blind.claim }, v2, g.data.country) : null, secondVerdict: v2 });
      console.log(`  🔎  ${g.slug} — asked again: ${act.action === 'rewrite' ? 'both say' : 'not agreed on'} ${applied.item.startDate}..${applied.item.endDate}`);
    }
    results[i] = { g, verdict: v, applied, act };
  }
}));

const file = (slug) => join(POSTS, `${slug}.md`);
// The ticket page a reply named, unless nothing is there any more.
const standing = async (url) => (url && await checkLink(url) !== 'dead' ? url : null);
async function rewrite({ g, verdict, act, applied }) {
  const raw = readFileSync(file(g.slug), 'utf8');
  const title = nextEditionTitle(g.data.title, g.claim.startDate, act.startDate);
  const date = humanDate(act.startDate, act.endDate);
  // The source may be a news report (lib/event-verify trusts reputable news), so
  // it is NOT handed over as officialSite — the guidance would name its domain
  // as where tickets are sold (review, 12-01). The guide's own organiser and
  // ticket page stay in the frontmatter as they were.
  const facts = {
    name: g.claim.name, city: g.data.region, country: g.data.country, date,
    ...(act.venue ? { venue: String(act.venue).slice(0, 120) } : {}),
    // Two replies that disagreed on the hall: the first one's summary names its own.
    ...(act.venue && verdict.venue && act.venue !== verdict.venue ? {} : { summary: verdict.summary || g.claim.summary }),
    guidance: EVENT_GUIDANCE,
  };
  const { body, quickAnswer, faq } = await writeArticle({ title, region: g.data.region, country: g.data.country, category: 'event', facts, dates: { start: act.startDate, end: act.endDate } });
  if (!body || body.length < 300 || !quickAnswer) throw new Error('writer gave nothing');
  // The description passes the checks a new guide's does (discover-events writeRefresh).
  const qaClip = clip(String(quickAnswer).trim().replace(/\s+/g, ' '));
  const description = qaClip && /[.!?…](['"”’)\]]*)?$/.test(qaClip) && bracketsBalanced(qaClip) && !endsInAbbreviation(qaClip)
    ? qaClip
    : `${g.claim.name} in ${g.data.region}, ${g.data.country}, ${date}. What it is, when and where, and how to plan around it.`;
  const changes = { title, eventStartDate: act.startDate, eventEndDate: act.endDate, quickAnswer, faq, description, updatedDate: today, eventVerifiedOn: today };
  if (act.venue) changes.eventVenue = String(act.venue).slice(0, 120);
  // A move into another year is another edition: last year's ticket page,
  // organiser link and performer do not carry over (as in lib/event-refresh).
  const newEdition = title !== g.data.title || act.startDate.slice(0, 4) !== g.claim.startDate.slice(0, 4);
  if (newEdition) {
    Object.assign(changes, { eventOffers: DELETE, eventOrganizer: DELETE, eventPerformer: DELETE });
  }
  // The ticket page this check saw belongs to the dates being written.
  const ticketUrl = await standing(ticketToStore({ applied, startDate: act.startDate, endDate: act.endDate, has: !!g.data.eventOffers?.url, newEdition }));
  // "Free entry" without a page keeps its fact when a page turns up.
  if (ticketUrl) changes.eventOffers = { ...(newEdition ? {} : g.data.eventOffers), url: ticketUrl };
  let out = editFrontmatter(raw, changes);
  const { body: oldBody } = splitFrontmatter(out);
  const front = out.slice(0, out.length - oldBody.length);
  const lead = oldBody.match(/^\s*/)[0];
  const nl = raw.includes('\r\n') ? '\r\n' : '\n';
  // A bare ~ is GFM strikethrough ("~30 min" twice strikes the text between) —
  // escaped where every other path writes a body.
  const safeBody = body.trim().replace(/(^|[^\\])~/g, '$1\\~');
  writeFileSync(file(g.slug), `${front}${lead}${safeBody.replace(/\r?\n/g, nl)}${nl}`);
}

let tickets = 0; // guides that gained a ticket page
const tally = { stamp: 0, hold: 0, rewrite: 0, report: 0, failed: 0 };
for (const r of results) {
  const { g, act } = r;
  if (act.action === 'report') {
    tally.report++; console.log(`  ·  ${g.slug} — ${act.why}`);
    // Asked and answered, though not acted on: noted, so the same question is
    // not sent again on every run. An unreadable reply is not an answer.
    if (!REPORT_ONLY && r.verdict) {
      try { writeFileSync(file(g.slug), editFrontmatter(readFileSync(file(g.slug), 'utf8'), { eventCheckedOn: today })); } catch { /* left as it was */ }
    }
    continue;
  }
  // A difference too small to act on is still worth a line (a venue spelling, a day).
  if (act.action === 'stamp' && r.applied?.changed?.length) console.log(`  ✓  ${g.slug} — stamped; minor: ${r.applied.changed.join('; ').slice(0, 160)}`);
  if (REPORT_ONLY) { tally[act.action]++; console.log(`  ${act.action === 'hold' ? '⏸' : act.action === 'rewrite' ? '✏️' : '✓'}  ${g.slug} — ${act.action}${act.reason ? ` (${act.reason})` : ''}${act.startDate ? ` → ${act.startDate}..${act.endDate}` : ''}`); continue; }
  try {
    if (act.action === 'stamp') {
      // A reply about other dates may link that other night's sale: only a
      // ticket page for the dates the guide keeps is stored.
      const ticketUrl = await standing(ticketToStore({ applied: r.applied, startDate: g.claim.startDate, endDate: g.claim.endDate, has: !!g.data.eventOffers?.url }));
      writeFileSync(file(g.slug), editFrontmatter(readFileSync(file(g.slug), 'utf8'), {
        eventVerifiedOn: today,
        // Added only where the guide has none; one it already carries is kept.
        ...(ticketUrl && { eventOffers: { ...g.data.eventOffers, url: ticketUrl } }),
      }));
      if (ticketUrl) { tickets++; console.log(`  🎫  ${g.slug} — ${ticketUrl}`); }
    } else if (act.action === 'hold') {
      writeFileSync(file(g.slug), editFrontmatter(readFileSync(file(g.slug), 'utf8'), { draft: true, heldReason: act.reason, eventVerifiedOn: today }));
      console.log(`  ⏸  ${g.slug} — held (${act.reason}): ${String(r.verdict?.note ?? '').slice(0, 140)}`);
    } else if (act.action === 'rewrite') {
      await rewrite(r);
      console.log(`  ✏️  ${g.slug} — ${g.claim.startDate} → ${act.startDate}..${act.endDate} (${r.verdict.sourceUrl ?? 'no url'})`);
    }
    tally[act.action]++; // counted once it is done; a failure counts only as failed
  } catch (e) {
    tally.failed++;
    console.log(`  ⚠️  ${g.slug} — ${act.action} failed, left as it was (${String(e.message).slice(0, 120)})`);
  }
}
if (OUT) writeFileSync(OUT, JSON.stringify({ day: today, from: FROM, to: TO, tally, results: results.map((r) => ({ slug: r.g.slug, claim: r.g.claim, recurring: r.g.recurring, verdict: r.verdict, action: r.act })) }, null, 2));
console.log(`RECHECK_SUMMARY asked=${asked.length} ${Object.entries(tally).map(([k, v]) => `${k}=${v}`).join(' ')} tickets=${tickets}`);
