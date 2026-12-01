#!/usr/bin/env node
// Re-check live, upcoming event guides against the web, one targeted search
// each — the check new candidates get since 12-01 (lib/event-verify), asked of
// guides written before it existed. REPORT ONLY: nothing in the content tree
// is changed; the verdicts go to a JSON file for a person (or a later repair
// step) to act on.
//
// Why: a research pass over 2027 tournament calendars (12-01) found 4 of 17
// existing guides on wrong dates — the BWF had moved its 2027 calendar — and
// the morning's sample found 5 of 22. Guides written from one country-wide
// search keep whatever date that search happened to read.
//
//   node scripts/reverify-upcoming-events.mjs out.json [FROM=YYYY-MM-DD] [TO=YYYY-MM-DD] [LIMIT=n]
// Requests go through the Message Batches API at half price; whatever the
// batch does not return in BATCH_WAIT_MIN (default 60) is asked directly.
import './lib/env.mjs';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import Anthropic from '@anthropic-ai/sdk';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFrontmatter } from './lib/frontmatter-edit.mjs';
import { verifyPrompt, parseVerdict, applyVerdict } from './lib/event-verify.mjs';
import { runBatch } from './lib/claude-batch.mjs';
import { eventSchemaName } from '../src/lib/eventName.mjs';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node scripts/reverify-upcoming-events.mjs out.json'); process.exit(2); }
const POSTS = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
const FROM = process.env.FROM || addDays(today, 3);
const TO = process.env.TO || addDays(today, 120);
const LIMIT = Number(process.env.LIMIT || 1e9);
const MODEL = process.env.WRITER_MODEL || 'claude-sonnet-5';

/** The claim a live guide makes, in the shape lib/event-verify asks about. */
export function claimOf(data) {
  return {
    name: eventSchemaName(data.title),
    city: data.region,
    startDate: iso(data.eventStartDate),
    endDate: iso(data.eventEndDate) || iso(data.eventStartDate),
    venue: typeof data.eventVenue === 'string' ? data.eventVenue : null,
    summary: data.quickAnswer || data.description || null,
  };
}

const guides = [];
for (const f of readdirSync(POSTS).filter((f) => f.endsWith('.md')).sort()) {
  let data;
  try { data = readFrontmatter(readFileSync(join(POSTS, f), 'utf8')); } catch { continue; }
  if (data.category !== 'event' || data.draft === true) continue;
  const start = iso(data.eventStartDate);
  if (!start || start < FROM || start > TO) continue;
  guides.push({ slug: f.replace(/\.md$/, ''), country: data.country, claim: claimOf(data) });
}
guides.sort((a, b) => a.claim.startDate.localeCompare(b.claim.startDate));
const asked = guides.slice(0, LIMIT);
console.log(`REVERIFY ${asked.length} live event guides starting ${FROM}..${TO}`);

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 6 });
const CAN_DISABLE_THINKING = !/opus-5-5|fable-5|mythos-5/.test(MODEL);
const params = (g) => ({
  model: MODEL, max_tokens: 3000,
  ...(CAN_DISABLE_THINKING ? { thinking: { type: 'disabled' } } : {}),
  tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
  messages: [{ role: 'user', content: verifyPrompt(g.claim, g.country) }],
});
const got = await runBatch(client, asked.map((g) => ({ id: g.slug, params: params(g) })), { waitMin: Number(process.env.BATCH_WAIT_MIN || 60) });
const textOf = (m) => (m?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
const results = new Array(asked.length);
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let i = next++; i < asked.length; i = next++) {
    const g = asked[i];
    let v = parseVerdict(textOf(got.get(g.slug)));
    if (!v) { try { v = parseVerdict(textOf(await client.messages.create(params(g)))); } catch (e) { v = null; } }
    const r = v ? applyVerdict({ ...g.claim }, v, g.country) : { ok: false, why: 'no readable verdict' };
    results[i] = { slug: g.slug, country: g.country, claim: g.claim, verdict: v, ok: r.ok, why: r.why ?? null, changed: r.changed ?? [], corrected: r.ok ? { startDate: r.item.startDate, endDate: r.item.endDate, venue: r.item.venue ?? null, city: r.item.city } : null };
  }
}));
const tally = {};
for (const r of results) {
  const k = !r.verdict ? 'unreadable' : r.ok ? (r.changed.length ? 'corrected' : 'confirmed') : (r.verdict.status || 'refused');
  tally[k] = (tally[k] || 0) + 1;
}
writeFileSync(OUT, JSON.stringify({ day: today, from: FROM, to: TO, tally, results }, null, 2));
console.log(`REVERIFY_SUMMARY ${Object.entries(tally).map(([k, v]) => `${k}=${v}`).join(' ')}`);
