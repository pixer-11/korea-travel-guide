#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  FULL CONTENT AUDIT — every live post, two independent AI passes:
//   1) VISION: does the hero image honestly depict this subject?
//      (catches name-collision photos the filename heuristic can't see)
//   2) EDITOR: an AI reads the body like a human editor — flags robotic
//      symbols ("$$"), template/translator chatter, broken markdown,
//      invented-looking specifics (exact prices/schedules), foreign fragments.
//  Output: data/full-audit.json + console summary. READ-ONLY (no fixes) —
//  the report drives the fix batch + new permanent gates per class found.
//  Env: ANTHROPIC_API_KEY. LIMIT, CONCURRENCY (default 6), START (slug offset).
// ─────────────────────────────────────────────────────────────
import './lib/env.mjs';
import { heroTierReason } from './lib/event-hero-tier.mjs';
import regionCovers from '../data/region-covers.json' with { type: 'json' };
import { crowdClaimSupported } from './lib/crowd-claim.mjs';
import { recordBacksQuote, recordFactLines } from './lib/record-claim.mjs';
import { isStableBackground } from './lib/stable-background.mjs';
import { loadFactsChecked, withoutCheckedFacts } from './lib/facts-checked.mjs';

/** An "invented" finding that only repeats the post's own address or event days, or is an event/attraction page's stable background (lib/stable-background, 11-02). */
const backedByRecord = (issue, data) => issue?.type === 'invented-specifics' && (recordBacksQuote(issue.quote, data) || isStableBackground(issue.quote, data.category));
import { tellSpans } from './lib/ai-tells.mjs';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import matter from 'gray-matter';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { verifyHeroImage } from './lib/vision-check.mjs';
import { runBatch } from './lib/claude-batch.mjs';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 6 });
const MODEL = process.env.AUDIT_MODEL || 'claude-sonnet-5';
const LIMIT = Number(process.env.LIMIT ?? Infinity);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 6);
const OUT = 'data/full-audit.json';
const VISION_STORE = 'data/visual-audit.json';

// One request, so a batched first attempt and a direct call cannot drift apart.
function editorParams(post) {
  const body = post.content.slice(0, 9000);
  return {
    model: MODEL,
    // 500 with the model's default reasoning ON: the reasoning ate the budget
    // first and the JSON was cut — ten posts sat in data/full-audit.json with
    // "Expected ',' or ']'" as their verdict, and a reply cut before its first
    // brace parsed as [] and was banked as CLEAN until the body changed
    // (2026-09-02). Reasoning off, room for five issues with quotes, and the
    // cut is named below instead of read as silence.
    max_tokens: 1500,
    thinking: { type: 'disabled' },
    messages: [{
      role: 'user',
      content:
        `You are the strictest copy editor of a travel guide whose #1 rule is accuracy and natural prose. ` +
        `Article: "${post.data.title}" (${post.data.category}, ${post.data.region}, ${post.data.country}).\n` +
        `Scan the body below for ONLY these defect classes:\n` +
        `- symbol-in-prose: rating symbols like "$$"/"★"/price-level codes written into sentences\n` +
        `- template-chatter: leftover AI/template phrases ("Here is", "as an AI", meta-instructions)\n` +
        `- broken-markdown: visible markdown syntax errors, stray **, unclosed brackets, raw HTML\n` +
        `- invented-specifics: exact PRICES, exact OPENING HOURS, or specific MENU ITEMS stated as fact WITHOUT hedging AND not present in the VERIFIED DATA below. ONLY these three: stable encyclopedic background is NOT invented-specifics and must NEVER be flagged — founding, building or opening years and history more than ten years old (an opening, rebuild, renovation or rename within the last ten years MAY be flagged: that is where stale memory goes wrong), seat capacities and sizes, an artist's members, debut or songs, how long to spend, travel times and distances, transit lines, typical weather, what a city or region is known to eat. NOTE: star ratings and review counts (e.g. "4.6 from 8,000 reviews") are VERIFIED live data — NEVER flag those. Hours or price level that AGREE with the VERIFIED DATA are live facts from the venue's own record — NEVER flag those either.\n` +
        `- foreign-fragment: sentences in a language other than the article's (proper nouns/parenthetical native names are FINE)\n` +
        `- other-glaring: anything a reader would screenshot as embarrassing\n` +
        `Respond ONLY JSON: {"issues":[{"type":"...","quote":"<exact short quote>"}]} — empty array if clean. Max 5 issues.\n\n` +
        // The writer is INSTRUCTED to state the venue's live hours and price level
        // (writer.mjs). Without handing the auditor the same record, it flagged
        // those very sentences as invented — 222 of the 241 findings on 08-15
        // were this disagreement, and the repair pass then hedged live data and
        // re-queued four translations per post. One record, one truth.
        verifiedBlock(post) +
        `BODY:\n${body}`,
    }],
  };
}

// `reply`: the answer a batch already fetched for this post.
async function editorCheck(post, reply = null) {
  const msg = reply || await client.messages.create(editorParams(post));
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (msg.stop_reason === 'max_tokens') throw new Error('editor reply cut at max_tokens');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`editor reply had no JSON: ${text.slice(0, 60)}`);
  const parsed = JSON.parse(m[0]);
  if (!Array.isArray(parsed.issues)) throw new Error('editor reply had no issues array');
  return parsed.issues;
}

// The venue's own record, the same one the writer wrote from. Empty when the
// post has no place data (events, placeless guides) — then nothing is exempt.
function verifiedBlock(post) {
  const pl = post.data.place;
  // Address and the event's own facts: without them the check called the
  // venue's address and the event's dates "invented" (lib/record-claim, 10-11).
  const lines = recordFactLines(post.data);
  if (!pl) return lines.length ? `VERIFIED DATA (the post's own record — statements agreeing with this are facts, never "invented"):\n${lines.join('\n')}\n\n` : '';
  if (Array.isArray(pl.openingHours) && pl.openingHours.length) lines.push(`opening hours: ${pl.openingHours.join('; ')}`);
  if (pl.priceLevel != null) lines.push(`price level (0-4): ${pl.priceLevel}`);
  if (pl.rating != null) lines.push(`rating: ${pl.rating} (${pl.userRatingsTotal ?? '?'} reviews)`);
  // The crowd hours belong here too. writer.mjs is told these are "real measured
  // foot-traffic; nobody else publishes it, so it is our most valuable, most
  // quotable fact" — and then the auditor, which never saw them, called every
  // sentence quoting one "invented-specifics" and repair-prose hedged it away.
  // Measured on the 2026-09-05 run: 194 of 226 findings were invented-specifics,
  // 63 of those quoted a clock time, and 57 of those 63 sat on a post carrying
  // this very block. We were paying a model to delete our own differentiator.
  // Same loop closed for hours and price on 2026-08-20 (026ff0a9a); busyness was
  // left out of that fix.
  const bz = pl.busyness;
  if (bz) {
    const hrs = (xs) => (Array.isArray(xs) && xs.length ? xs.map((h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`).join(', ') : null);
    const parts = [
      ['quiet on weekdays at', hrs(bz.weekdayQuiet)],
      ['busy on weekdays at', hrs(bz.weekdayBusy)],
      ['quiet at weekends at', hrs(bz.weekendQuiet)],
      ['busy at weekends at', hrs(bz.weekendBusy)],
    ].filter(([, v]) => v);
    // "forecast", as writer.mjs now says (11-02): handed "measured", a repair
    // could write the word back into the prose the site stopped claiming it in.
    if (parts.length) lines.push(`crowd-hour forecast (BestTime, typical week): ${parts.map(([k, v]) => `${k} ${v}`).join('; ')}`);
  }
  if (!lines.length) return '';
  return `VERIFIED DATA (live venue record — statements agreeing with this are facts, never "invented"):\n${lines.join('\n')}\n\n`;
}

async function main() {
  const files = (await readdir('src/content/posts')).filter((f) => f.endsWith('.md')).sort();
  const posts = [];
  for (const f of files) {
    const g = matter(await readFile(`src/content/posts/${f}`, 'utf8'));
    if (g.data.draft) continue;
    posts.push({ slug: f.replace(/\.md$/, ''), data: g.data, content: g.content });
  }

  // ── Read what has already been judged ────────────────────────────────────
  // This audit used to re-read EVERY live post EVERY week — 1,007 posts × two
  // model calls, and the bill grew with the corpus rather than with the work.
  // Re-reading an unchanged post that already passed cannot surface anything
  // new, so the pass is now keyed to what actually changed. Three guards keep
  // that from becoming a hole:
  //   1. RULES below is part of the key. Edit the editor prompt — add a defect
  //      class, tighten a rule — and every post is re-audited automatically.
  //      A tightened checker that only ever sees new posts is the failure this
  //      prevents (nothing else in the pipeline would notice).
  //   2. A skipped post's previous findings are CARRIED FORWARD into the
  //      report. The translation judge taught this one on 2026-08-16: a
  //      flagged item that silently drops out of the next report reads as
  //      fixed. Skipping the re-read must not un-report the defect.
  //   3. The hero's vision verdict is read from the daily patrol's store
  //      instead of being re-derived. Both passes ask the same question about
  //      the same image; the patrol already skips heroes it has judged, so the
  //      weekly pass was paying a second time for the same answer.
  const RULES = 'editor-v1-2026-08-17';
  const SEEN = 'data/full-audit-seen.json';
  const AUDIT_ALL = process.env.AUDIT_ALL === '1';
  const seen = existsSync(SEEN) ? JSON.parse(await readFile(SEEN, 'utf8')) : {};
  const vision = existsSync(VISION_STORE) ? JSON.parse(await readFile(VISION_STORE, 'utf8')) : {};
  // Guides read against official pages by hand (lib/facts-checked). Loaded first:
  // a list that cannot be read must stop the run before it has cost anything.
  const CHECKED = loadFactsChecked();
  const hashOf = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);

  const carried = [];
  const fresh = [];
  for (const p of posts) {
    const bodyHash = hashOf(p.content);
    const prev = seen[p.slug];
    const unchanged = !AUDIT_ALL && prev && prev.bodyHash === bodyHash && prev.rules === RULES;
    if (unchanged) {
      // Guard 2: re-report what the last pass found here.
      if (prev.result) {
        // An image finding is carried by BODY hash, which says nothing about
        // the photo: four of this week's nine "photo failed" lines were banked
        // on 09-05 and 09-12 and kept being re-sent after the daily patrol had
        // already judged those very heroes CITY-TIER on 09-13 — the third-tier
        // city photo the owner approved on 2026-09-11. Re-read the store.
        // The slug goes with it: the stored result has none, and repair-prose
        // only takes rows that name their post — 186 carried findings sat in
        // the queue unrepairable from 09-12 on (10-11).
        const carriedRow = { slug: p.slug, ...prev.result, carriedFrom: prev.at };
        if (carriedRow.prose) {
          carriedRow.prose = carriedRow.prose.filter((i) => !backedByRecord(i, p.data));
          if (!carriedRow.prose.length) delete carriedRow.prose;
        }
        const heroNow = p.data.heroImage?.url;
        const v = heroNow ? vision[`${p.slug}\x01${heroNow}`] : null;
        if (carriedRow.image && v && v.verdict !== 'MISMATCH') {
          console.log(`    · ${p.slug}: photo since judged ${v.verdict} — dropping the carried finding`);
          delete carriedRow.image;
        }
        if (carriedRow.image || carriedRow.prose || carriedRow.imageError || carriedRow.proseError) carried.push(carriedRow);
      }
      continue;
    }
    p.bodyHash = bodyHash;
    // Guard 3: the daily patrol's verdict for this exact hero, if it has one.
    const heroUrl = p.data.heroImage?.url;
    p.visionVerdict = heroUrl ? vision[`${p.slug}\x01${heroUrl}`] : null;
    fresh.push(p);
  }

  // Newest first. On the first run the store is empty, so `fresh` is the whole
  // corpus and LIMIT spreads the seeding over a few weeks — but the day's new
  // posts must never queue behind a years-old backfill, because they are the
  // ones the pipeline just wrote and the ones most likely to carry a defect.
  fresh.sort((a, b) => new Date(b.data.pubDate || b.data.date || 0) - new Date(a.data.pubDate || a.data.date || 0));
  const todo = fresh.slice(0, LIMIT);
  const skipped = posts.length - fresh.length;
  console.log(`\n🔍 FULL AUDIT — 라이브 ${posts.length}편 중 ${todo.length}편 검사 (변경분·신규분), ${skipped}편은 지난 판정 유지\n`);

  // Nobody waits on this Sunday 03:35 KST run, so the editor pass goes out as
  // one batch at half price ($2.2 a week at full price, 2026-11). The vision
  // calls stay direct: each one downloads an image first. Whatever the batch
  // does not return is asked directly below, so a slow batch costs only time.
  const editorReplies = await runBatch(client, todo.map((p) => ({ id: p.slug, params: editorParams(p) })), { waitMin: 60 });

  const results = [...carried];
  let imgBad = 0, proseBad = 0, doneN = 0;
  const queue = [...todo];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (;;) {
      const p = queue.shift();
      if (!p) return;
      const r = { slug: p.slug, category: p.data.category, region: p.data.region };
      try {
        if (!p.data.heroImage?.url) r.image = 'NO HERO';
        else if (p.visionVerdict) {
          // Already judged by the daily patrol for this exact hero — reuse it
          // rather than paying for the same verdict twice.
          if (p.visionVerdict.verdict === 'MISMATCH') { r.image = p.visionVerdict.reason; imgBad++; }
        } else {
          const subject = p.data.place?.name || p.data.title;
          const vis = await verifyHeroImage({
            url: p.data.heroImage.url, name: subject, category: p.data.category,
            region: p.data.region, country: p.data.country, eventMode: p.data.category === 'event',
          });
          // A download or API failure is not an image defect; as imageError it
          // is retried next week instead of banked as a finding (2026-09-02).
          if (!vis.ok && /vision unavailable|no-api-key|vision check failed/i.test(vis.reason || '')) r.imageError = vis.reason.slice(0, 60);
          else if (!vis.ok && p.data.category === 'event' && heroTierReason(p.data.heroImage.url, p.data, regionCovers)) {
            // Third tier (owner rule 2026-09-11): an event with no photograph
            // of its own may wear a verified photo of its host city. The gate
            // and audit-event-heroes both allow it; this audit used to report
            // it as a failure, which is how "9 photos failed" arrived in the
            // owner's Saturday message with nothing for a patrol to do.
            console.log(`    · ${p.slug}: city photo on an event — third tier, not a failure`);
          }
          else if (!vis.ok) { r.image = vis.reason; imgBad++; }
        }
      } catch (e) { r.imageError = e.message.slice(0, 60); }
      try {
        const issues = await editorCheck(p, editorReplies.get(p.slug) ?? null);
        // The model does not get a vote on numbers we measured. It is handed
        // the crowd hours (verifiedBlock) and STILL reports a sentence quoting
        // them as invented: on the 2026-09-19 queue, 157 findings quoted a
        // clock time and 141 sat on a post whose own busyness covers those
        // hours. Each one would have cost a repair call that waters down the
        // one fact this site has and others do not. Checked against the
        // numbers here, in the direction the sentence claims, so a genuinely
        // wrong claim ("quietest" at a measured-busy hour) still stands.
        const kept = issues.filter((i) => !crowdClaimSupported(i.quote, p.data.place?.busyness) && !backedByRecord(i, p.data));
        const vetoed = issues.length - kept.length;
        if (vetoed) console.log(`    · ${p.slug}: ${vetoed} claim(s) match the post's own record, the measured hours or a page we checked — not a finding`);
        if (kept.length) { r.prose = kept; proseBad++; }
      } catch (e) { r.proseError = e.message.slice(0, 60); }
      const bad = r.image || r.prose || r.imageError || r.proseError;
      if (bad) results.push(r);
      // Record the verdict either way — a clean post is exactly what the next
      // run needs to know it can skip. Only banked when the pass actually
      // completed, so an API failure re-audits next week instead of being
      // remembered as clean.
      if (!r.imageError && !r.proseError) {
        seen[p.slug] = { bodyHash: p.bodyHash, rules: RULES, at: new Date().toISOString(), result: bad ? r : null };
      }
      doneN++;
      if (doneN % 25 === 0) console.log(`  … ${doneN}/${todo.length} (image issues ${imgBad} · prose issues ${proseBad})`);
    }
  }));

  await writeFile(SEEN, JSON.stringify(seen, null, 1) + '\n', 'utf8');
  // Carried-forward findings count toward the reported totals — the numbers
  // describe the corpus's current state, not just this run's calls.
  for (const c of carried) { if (c.image) imgBad++; if (c.prose) proseBad++; }
  // The workflow fails the job when this count is < 1 — the guard against an
  // audit that reports a clean site while reading nothing. Incremental auditing
  // makes "0 calls this run" legitimate, so coverage is what must be counted:
  // posts examined now PLUS posts standing on a still-valid prior verdict.
  // It must NOT be hardcoded to the corpus size — that would report full
  // coverage from an empty store and silently disarm the guard forever (this
  // exact mistake made it into the first draft of this change).
  // ── the banned phrases, for every live post ───────────────────
  // The owner banned these on 2026-09-08; writer.mjs refuses to write one now,
  // but 208 were already published across 199 guides and the weekly count of
  // them went to Telegram and nowhere else. A number nobody can act on is not
  // a check, so they become rows in this queue and repair-prose drains them at
  // its existing sixty a week.
  //
  // Deliberately OUTSIDE the model's queue. Finding them costs no API call, and
  // on 2026-09-20 exactly 3 of 1,719 posts counted as "unchanged" — the em-dash
  // sweep and the tense repairs had touched almost every body since it was last
  // audited — so riding along with the audit would have spread a backlog that
  // needs no model over months of model calls.
  const rowBySlug = new Map(results.map((r) => [r.slug, r]));
  let tellSpanCount = 0;
  for (const p of posts) {
    const tells = tellSpans(p.content);
    if (!tells.length) continue;
    tellSpanCount += tells.length;
    let row = rowBySlug.get(p.slug);
    if (!row) {
      row = { slug: p.slug, category: p.data.category, region: p.data.region };
      results.push(row);
      rowBySlug.set(p.slug, row);
    }
    const hadProse = Boolean(row.prose?.length);
    const already = new Set((row.prose ?? []).map((f) => f.quote));
    const add = tells.filter((t) => !already.has(t.quote));
    if (add.length) row.prose = [...(row.prose ?? []), ...add];
    if (!hadProse && row.prose?.length) proseBad++;
  }
  if (tellSpanCount) {
    const posts_ = results.filter((r) => (r.prose ?? []).some((f) => f.type === 'ai-tell')).length;
    console.log(`🚫 금지 표현 ${tellSpanCount}건 · ${posts_}편 — 모델 호출 없이 큐에 실었다`);
  }

  // ── keep what this run did not look at ────────────────────────
  // The queue was rewritten from scratch on every run, so a run that examined
  // few posts silently DELETED everyone else's outstanding findings. Proven on
  // 2026-09-20: one LIMIT=0 run cut it from 353 findings to 1, and the work
  // came back only because a backup happened to exist. A post this run neither
  // examined nor carried still has whatever was outstanding against it.
  // A post that was examined and came back clean is dropped, as it should be,
  // and so is a row for a slug that is no longer published.
  const examined = new Set(todo.map((p) => p.slug));
  const live = new Set(posts.map((p) => p.slug));
  let keptRows = 0;
  if (existsSync(OUT)) {
    try {
      for (const row of JSON.parse(readFileSync(OUT, 'utf8')).results ?? []) {
        if (!row?.slug || examined.has(row.slug) || rowBySlug.has(row.slug) || !live.has(row.slug)) continue;
        results.push(row);
        rowBySlug.set(row.slug, row);
        keptRows++;
        if (row.prose?.length) proseBad++;
        if (row.image) imgBad++;
      }
    } catch { /* an unreadable queue must not cost this run its own findings */ }
  }
  if (keptRows) console.log(`   ↩ 이번 실행이 보지 않은 ${keptRows}편의 지적을 그대로 유지`);

  // ── what somebody read on an official page is not invented ────
  // Left out here, of the finished list and nowhere earlier: a carried row or a
  // kept one would bring the finding back, and full-audit-seen.json has to
  // remember what the model said, or an unchanged guide would be excused for
  // good after its mark ran out (Codex, 2026-12-24).
  const report = results.flatMap((row) => {
    const { prose, ...rest } = row;
    const stands = withoutCheckedFacts(prose, CHECKED, row.slug);
    if (stands.length) return [{ ...rest, prose: stands }];
    return rest.image || rest.imageError || rest.proseError ? [rest] : [];
  });
  proseBad = report.filter((r) => r.prose).length;

  const covered = todo.length + skipped;
  await writeFile(OUT, JSON.stringify({ audited: covered, checkedNow: todo.length, skipped, at: new Date().toISOString(), imgBad, proseBad, results: report }, null, 2) + '\n', 'utf8');
  console.log(`\n📦 AUDIT DONE — ${covered} posts | image FAIL ${imgBad} | prose issues ${proseBad} → ${OUT}`);
  console.log(`   (이번 실행에서 모델 호출: ${todo.length}편 · 지난 판정 재사용: ${skipped}편)`);
  const types = {};
  for (const r of report) for (const i of r.prose || []) types[i.type] = (types[i.type] || 0) + 1;
  console.log('prose issue types:', JSON.stringify(types));
}

main().catch((e) => { console.error(e); process.exit(1); });
