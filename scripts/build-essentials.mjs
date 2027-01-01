#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  BUILD / REFRESH per-country "Essentials" guides (web search)
//  For each ACTIVE country, uses Claude's web-search tool to research CURRENT
//  visa/entry, transport, money, best time, and emergency info, and writes a
//  Markdown essentials guide to src/content/essentials/<country>.md.
//
//  SAFETY: visa/legal specifics are summaries only — the guide always links the
//  official sources and tells readers to confirm there, and stamps a
//  "lastReviewed" date. Re-runs within REFRESH_DAYS are skipped (monthly cron).
//  Usage:  node scripts/build-essentials.mjs            (all active)
//          COUNTRY=Japan FORCE=1 node scripts/build-essentials.mjs
// ─────────────────────────────────────────────────────────────
import './lib/env.mjs';
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { slugify } from './lib/slugify.mjs';
import { HOUSE_STYLE } from './lib/prose-style.mjs';
import { editFrontmatter, readFrontmatter } from './lib/frontmatter-edit.mjs';
import { dropDeadSources } from './lib/official-link.mjs';
import { REQUIRED_H2, carryExtraSections, datedSentences, keepQuotedSection, requiredOnly } from './lib/essentials-sections.mjs';
import { runBatch } from './lib/claude-batch.mjs';
import { withArticle } from '../src/i18n/country-article.mjs';
import { stripToolMarkup } from './lib/tool-spill.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT_DIR = join(ROOT, 'src', 'content', 'essentials');
const COUNTRIES_FILE = join(ROOT, 'data', 'countries.json');

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 6 });
const MODEL = process.env.WRITER_MODEL || 'claude-sonnet-5';
const REFRESH_DAYS = Number(process.env.REFRESH_DAYS ?? 25);
const FORCE = process.env.FORCE === '1';
const ONLY_MISSING = process.env.ONLY_MISSING === '1';
// Room, not length: only what is written is billed. At 8000 the same guides ran out of
// it every month (Taiwan and Macau on 11-01 and 12-02, Argentina on 12-02), so each was
// paid for, thrown away, and stood unrefreshed since September. The SDK refuses a plain
// (not streamed) request above 21,333.
const MAX_TOKENS = 16000;

function recentlyReviewed(md) {
  const m = md.match(/^lastReviewed:\s*"?(\d{4}-\d{2}-\d{2})/m);
  if (!m) return false;
  const days = (Date.now() - new Date(m[1]).getTime()) / 86400000;
  return days < REFRESH_DAYS;
}

// One request, so a batched first attempt and a direct call cannot drift apart.
function researchParams(country, baseline) {
  const now = new Date();
  const monthYear = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  // The existing guide goes in as the starting point. Writing from nothing each
  // month threw away every correction: on 2026-09-30, 44 facts in the 09-28
  // guides were checked against official pages and found wrong (Japan's visa
  // list at 68 countries, not 74; Indonesia's ambulance at 118, not 119), and a
  // blank-page rewrite would simply roll the dice again.
  const dated = baseline ? datedSentences(baseline.body, now) : [];
  const base = baseline
    ? `\n\nCURRENT GUIDE (last updated ${baseline.reviewed}; it may still contain errors). Update it rather than starting over: check its specific facts (numbers, fees, country lists, dates, phone numbers) with your searches, correct anything an official source contradicts, drop a specific you cannot confirm rather than repeat it, and add anything important that is missing. Keep its wording where it is still right.\n\n<current_guide>\n${baseline.body}\n</current_guide>\n${dated.length
      ? `\nSearch for these first. Each hangs on a date that has come or is about to, so find out what holds now (extended, ended, replaced, started, or still open) and write that with its new date:\n${dated.map((s) => `- ${s}`).join('\n')}\n`
      : ''}`
    : '';
  const prompt =
    `You are writing a factual "Know Before You Go" travel essentials guide for international visitors to ${country}, current as of ${monthYear}. ` +
    `Use web search to confirm CURRENT (${now.getUTCFullYear()}) entry/visa rules, public transport, money/cards, best time to visit, and emergency numbers.${base}\n\n` +
    `Write a well-structured GitHub-flavored Markdown guide of about 700–1000 words with EXACTLY these H2 sections in order:\n` +
    `## Visa & entry\n## Getting around\n## Money & costs\n## Best time to visit\n## Emergencies & safety\n## Official sources\n\n` +
    `Rules:\n` +
    `- Start with a single line: **Quick answer:** followed by a 1–2 sentence summary.\n` +
    `- Give concrete, current facts (real emergency numbers, typical visa-free lengths, transport passes, currency).\n` +
    `- For visa/entry: summarize, but explicitly tell readers to CONFIRM on the official links because rules change.\n` +
    // Eleven of thirty-three guides said nothing of areas a government told its citizens to stay out of (found 2027-01-02).
    `- If a government travel advisory (the UK's at gov.uk/foreign-travel-advice, for example) now advises against travel to all or part of the country, name those areas and the reason in "Emergencies & safety" with the month of the advice, and list that page under "Official sources". Take out a warning that no longer stands.\n` +
    `- "## Official sources" must list REAL official government / tourism-board links as markdown links (immigration, e-visa/ETA portal, transport, tourism board).\n` +
    `- Do NOT invent specifics you couldn't verify. No preamble; output ONLY the markdown guide.\n` +
    HOUSE_STYLE;

  return {
    model: MODEL,
    // 3000 truncated guides mid-section (south-korea.md shipped with only 2 of 6
    // H2s), so this was raised to 5000 — and on 2026-09-01 japan and vietnam
    // ran past 5000 too. japan.md ended on a bare "**Note" and vietnam.md on
    // "...are accepted at", and BOTH passed the completeness gate below,
    // because all six H2s were present and only the tail was missing. Five
    // languages of each then shipped that cut sentence: the gate checks that
    // the sections exist, not that the writing finished.
    max_tokens: MAX_TOKENS,
    tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6 }],
    messages: [{ role: 'user', content: prompt }],
  };
}

// `reply`: the answer a batch already fetched for this country.
async function research(country, baseline, reply = null) {
  const msg = reply || await client.messages.create(researchParams(country, baseline));
  // The ceiling will be too low again for some future country. This is the
  // check that does not care: the API states plainly when it stopped because it
  // ran out of room, and a guide cut off mid-sentence must never be written to
  // disk, whatever the ceiling happens to be that day.
  if (msg.stop_reason === 'max_tokens') {
    throw new Error(`output hit the ${MAX_TOKENS}-token ceiling and was cut mid-sentence`);
  }
  return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
}

const esc = (s) => String(s).replace(/"/g, '\\"');

async function main() {
  if (!existsSync(OUT_DIR)) await mkdir(OUT_DIR, { recursive: true });
  const { countries } = JSON.parse(await readFile(COUNTRIES_FILE, 'utf8'));
  const seasonRows = JSON.parse(await readFile(join(ROOT, 'data', 'season-regions.json'), 'utf8'));
  const only = process.env.COUNTRY;
  const active = countries.filter((c) => c.active && (!only || c.name === only));

  console.log(`\n📘  Essentials — ${active.map((c) => c.name).join(', ')}${FORCE ? ' (FORCE)' : ''}\n`);
  let made = 0, skipped = 0, failed = 0;

  // Decided before any model call, so a batch can carry exactly these countries.
  const due = [];
  for (const c of active) {
    const file = join(OUT_DIR, `${c.slug}.md`);
    const existing = existsSync(file) ? await readFile(file, 'utf8') : null;
    // publish.yml calls this to fill a NEW country's guide. Without this, the
    // call also rewrote every guide older than REFRESH_DAYS (2026-09-28: adding
    // Australia rewrote all twenty).
    if (ONLY_MISSING && existing) { skipped++; continue; }
    if (!FORCE && existing && recentlyReviewed(existing)) {
      console.log(`  ⏭️   ${c.name} — reviewed recently`); skipped++; continue;
    }
    const oldFm = existing ? readFrontmatter(existing) : null;
    const oldBody = existing ? existing.slice(existing.indexOf('\n---', 3) + 4).trim() : '';
    try {
      const baseline = existing && oldFm?.lastReviewed
        ? { reviewed: new Date(oldFm.lastReviewed).toISOString().slice(0, 10), body: requiredOnly(oldBody) }
        : null;
      due.push({ c, file, existing, oldFm, oldBody, baseline });
    } catch (e) {
      failed++;
      console.log(`  ⚠️  ${c.name} — ${e.message}`);
    }
  }

  // The monthly refresh has no one waiting on it, so its first attempts go out
  // as one batch at half price (web search is still billed per search). Asked
  // for by that workflow only: publish.yml calls this for a new country inside
  // a job that budgets its own time. Whatever the batch does not return is
  // researched directly below, so a slow batch costs only time.
  const firsts = process.env.ESSENTIALS_BATCH === '1'
    ? await runBatch(client, due.map(({ c, baseline }) => ({ id: c.name, params: researchParams(c.name, baseline) })), { waitMin: 60 })
    : new Map();

  for (const { c, file, existing, oldFm, oldBody, baseline } of due) {
    try {
      let body = await research(c.name, baseline, firsts.get(c.name) ?? null);
      // strip an accidental leading markdown fence
      body = body.replace(/^```(markdown)?\n/i, '').replace(/\n```\s*$/i, '').trim();
      // Stray tool tags in the prose ("for a year</parameter>, with", India, 2027-01-01).
      body = stripToolMarkup(body);
      // A web-search run interleaves the model's working notes between tool
      // calls — "Now I have enough information to write the guide." — and
      // joining every text block published them: 29 of these meta-sentences
      // shipped across five languages (2026-08-01). The guide proper always
      // opens with the required Quick answer line; everything before it is
      // the model talking to itself, not the guide.
      const qa = body.search(/\*\*Quick answer:?\*\*/i);
      if (qa > 0) body = body.slice(qa).trim();
      // A bare "~" pairs with the next one into strikethrough. Every other
      // writer escapes it (translate-essentials, generate, discover-events);
      // this one did not, and the 11-01 refresh shipped "(~USD 10)" on the
      // Indonesia guide (validate-content TILDE warning, 11-02).
      body = body.replace(/(?<!\\)~/g, '\\~');
      // Completeness gate: a guide missing any of the 6 required sections (usually
      // from truncation) must NOT ship — the topic hubs deep-link to these anchors,
      // and a half-written essentials page is worse than none on a young domain.
      const missing = REQUIRED_H2.filter((h) => !body.includes(h));
      if (body.length < 400 || missing.length) {
        console.log(`  ⚠️  ${c.name} — incomplete (${missing.length ? 'missing: ' + missing.join(', ') : 'too thin'})`); failed++; continue;
      }
      if (existing) body = carryExtraSections(oldBody, body);
      const quotes = seasonRows[c.name]?.quotes;
      if (existing && quotes) {
        const kept = keepQuotedSection(oldBody, body, '## Best time to visit', quotes);
        if (kept !== body) console.log(`  ${c.name} — "Best time to visit" kept as it was: the season rows quote it`);
        body = kept;
      }
      const sources = await dropDeadSources(body);
      if (sources.dropped.length) console.log(`  ${c.name} — source page gone, line left out: ${sources.dropped.join(' · ')}`);
      body = sources.md;
      const today = new Date().toISOString().slice(0, 10);
      const fm =
        `---\n` +
        `country: "${esc(c.name)}"\n` +
        `title: "${esc(c.name)} Travel Essentials: Visa, Transport & More"\n` +
        `description: "${withArticle(`Know before you go to ${esc(c.name)}`)} — current visa & entry, getting around, money, best time to visit, and emergency numbers, with official sources."\n` +
        `lastReviewed: ${today}\n` +
        `draft: false\n` +
        `---\n\n`;
      let out = fm + body + '\n';
      // The carried sections keep their own review dates.
      if (oldFm?.sectionsReviewed) {
        const kept = Object.fromEntries(Object.entries(oldFm.sectionsReviewed)
          .map(([k, v]) => [k, new Date(v).toISOString().slice(0, 10)]));
        out = editFrontmatter(out, { sectionsReviewed: kept });
      }
      await writeFile(file, out, 'utf8');
      made++;
      console.log(`  ✅  ${c.slug}.md`);
    } catch (e) {
      failed++;
      console.log(`  ⚠️  ${c.name} — ${e.message}`);
    }
  }
  console.log(`\n📦  ${made} written · ${skipped} skipped · ${failed} failed\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
