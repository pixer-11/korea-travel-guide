#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  IN-BODY PHOTO RETRY PATROL (weekly)
//
//  The second photo (gallery[0], rendered inside the prose) is attempted
//  exactly ONCE, at publish time, and never again — the hero patrol only
//  cares about posts with NO hero at all. So a landmark like Mui Ne Fishing
//  Village, whose Commons category keeps growing, stays a one-photo page
//  forever because its publish-day attempt happened to fail (owner noticed
//  three such pages in a row, 2026-08-15). Hit rate at publish is ~60-70%;
//  this patrol gives the other third more chances.
//
//  The GATE IS IDENTICAL to generate.mjs's in-body block on purpose —
//  lib/inbody-candidates (Commons ≥1200px up to 3, venue photos; events: act
//  and event Commons categories), gated by pickFirstPassing,
//  vision-verified with hedged verdicts rejected ("probably" = no). One
//  correct photo or none; a doubtful second photo is worse than none. Only
//  the RETRY CADENCE is new, never the bar.
//
//    node scripts/backfill-gallery.mjs            # apply, cap GALLERY_LIMIT (default 40)
//    DRY=1 node scripts/backfill-gallery.mjs      # report only
// ─────────────────────────────────────────────────────────────
import './lib/env.mjs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { venueInBodyCandidates, eventInBodyCandidates, pickFirstPassing, isLandmarkPost } from './lib/inbody-candidates.mjs';
import { eventSchemaName } from '../src/lib/eventName.mjs';
import { verifyGalleryImage } from './lib/vision-check.mjs';
import { isImageAllowed } from './lib/guardrails.mjs';
import { isUsedImage, markUsedImage } from './lib/hero-url.mjs';
import { sendTelegram } from './lib/telegram.mjs';
import { editFrontmatter } from './lib/frontmatter-edit.mjs';
import { identityRejection } from './lib/photo-verdict.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const POSTS_DIR = join(ROOT, 'src', 'content', 'posts');
const STATE = join(ROOT, 'data', 'gallery-retry.json');
const LIMIT = Number(process.env.GALLERY_LIMIT || 0) || 40;
const DRY = process.env.DRY === '1';
// ONLY=slug,slug — retry just these (owner-pointed), ignoring the rest cadence.
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",").map((s) => s.trim()).filter(Boolean)) : null;
const RETRY_DAYS = 21; // a failed venue rests three weeks before its next try
const VENUE = new Set(['restaurant', 'trendy', 'hidden-gem', 'attraction']);

if (!process.env.ANTHROPIC_API_KEY) { console.error('ANTHROPIC_API_KEY missing'); process.exit(1); }

const state = existsSync(STATE) ? JSON.parse(await readFile(STATE, 'utf8')) : {};

// Site-wide image dedup: no photo may appear on two posts. Collect EVERY
// image url (hero + gallery), not just heroes — the second photo must not
// duplicate another post's second photo either.
const usedUrls = new Set();
const files = (await readdir(POSTS_DIR)).filter((f) => f.endsWith('.md'));
const candidates = [];
for (const f of files) {
  const raw = await readFile(join(POSTS_DIR, f), 'utf8');
  for (const m of raw.matchAll(/^\s+(?:- )?url:\s*"?([^"\n]+?)"?\s*$/gm)) markUsedImage(usedUrls, m[1].trim());
  let data, content;
  try { ({ data, content } = matter(raw)); } catch { continue; }
  // Events joined 2026-10-17: 305 of 305 since 10-01 had one photo, because
  // neither their publish path nor this patrol ever looked.
  const isEvent = data.category === 'event';
  if (data.draft === true || !(VENUE.has(data.category) || isEvent)) continue;
  if (!data.heroImage?.url || data.heroImage.license === 'placeholder' || (data.gallery || []).length) continue;
  if (!isEvent && !data.place?.name) continue; // nothing to anchor a search on
  const slug = f.replace(/\.md$/, '');
  if (ONLY && !ONLY.has(slug)) continue;
  const last = state[slug]?.lastTried;
  if (!ONLY && last && (Date.now() - Date.parse(last)) < RETRY_DAYS * 864e5) continue;
  candidates.push({ f, data, content });
}

// Two lanes. Posts published in the last 14 days go first, newest first —
// they sit in the home page's "latest guides" row and carry the freshness
// traffic, and a publish-day miss (Commons 429s cluster around the 16:19
// publish) otherwise put them behind ~300 older posts for two months
// (owner saw the whole "latest" row at one photo, 2026-08-19). Then the
// rest oldest-first, as before: those have waited longest since their try.
const FRESH_MS = 14 * 864e5;
const when = (d) => Date.parse(d.pubDate || d.date || 0) || 0;
// Lane zero (2026-10-28): posts the weekly core-set ruler found INDEXED but not
// re-crawled for 90+ days (data/logs/index-core-set.jsonl, last line). A verified
// second photo plus a changed sitemap date is the one real content change this
// patrol can give such a page, and the ruler then reads whether Google comes
// back for it (its photoRefresh cohort). Before the ledger exists this lane is
// simply empty and the two older lanes run as they always did.
const STALE_LEDGER = join(ROOT, 'data', 'logs', 'index-core-set.jsonl');
const staleSlugs = new Set();
if (existsSync(STALE_LEDGER)) {
  const last = (await readFile(STALE_LEDGER, 'utf8')).trim().split('\n').at(-1);
  try {
    for (const u of JSON.parse(last || '{}').staleUrls || []) {
      const m = /\/posts\/([a-z0-9-]+)\/?$/.exec(u);
      if (m) staleSlugs.add(m[1]);
    }
  } catch { /* an unreadable ledger line must not stop the patrol */ }
}
const isStale = (f) => staleSlugs.has(f.replace(/\.md$/, ''));
candidates.sort((a, b) => {
  const sa = isStale(a.f), sb = isStale(b.f);
  if (sa !== sb) return sa ? -1 : 1;
  const fa = Date.now() - when(a.data) < FRESH_MS, fb = Date.now() - when(b.data) < FRESH_MS;
  if (fa !== fb) return fa ? -1 : 1;
  return fa ? when(b.data) - when(a.data) : when(a.data) - when(b.data);
});
if (staleSlugs.size) console.log(`stale-indexed lane: ${candidates.filter((c) => isStale(c.f)).length} of ${staleSlugs.size} ruler-flagged posts are eligible here`);

console.log(`${candidates.length} one-photo venue/event post(s) eligible · trying up to ${LIMIT}${DRY ? ' (dry-run)' : ''}`);
let tried = 0, added = 0;
const wins = [];
// Photos already judged to show another place, per post (data/visual-audit.json).
const verdicts = await (async () => {
  try { return JSON.parse(await readFile(join(ROOT, 'data', 'visual-audit.json'), 'utf8')); } catch { return {}; }
})();

for (const { f, data, content } of candidates) {
  if (tried >= LIMIT) break;
  tried++;
  const slug = f.replace(/\.md$/, '');
  const heroUrl = data.heroImage.url;
  const isEvent = data.category === 'event';
  // The event's own name, not the SEO title ("Higantes Festival", not
  // "Higantes Festival: Dates, Tickets & Venue (Angono)") — and the WHOLE
  // name, the form discover-events had as item.name. eventProperName stops at
  // five words, and "Sun Moon Lake Music" no longer fits the festival's own
  // Commons category (review, 10-17).
  const name = isEvent ? eventSchemaName(data.title) : data.place.name;
  const why = [];
  // Same sources and the same gate as publish (lib/inbody-candidates): only
  // the retry cadence is this file's.
  const offered = isEvent
    ? eventInBodyCandidates({ name, region: data.region || '', country: data.country || '', performer: data.eventPerformer?.name || '', heroUrl, context: `${data.title} ${content}` }, why)
    : venueInBodyCandidates({ name, region: data.region, country: data.country, lat: data.place.lat, lng: data.place.lng, heroUrl, landmark: isLandmarkPost(data.category, data.heroImage.license, name) }, why);
  const picked = await pickFirstPassing(offered, {
    used: usedUrls, why, allowed: isImageAllowed,
    rejected: (url) => Boolean(identityRejection(verdicts, slug, url, data.category)),
    verify: (c) => verifyGalleryImage({
      url: c.url, heroUrl, name,
      category: data.category, region: data.region, country: data.country, eventMode: isEvent,
    }),
  });

  state[slug] = { lastTried: new Date().toISOString() };
  if (!picked) { console.log(`  – ${slug}: no candidate cleared the gate — ${why.join(' · ').slice(0, 200)}`); continue; }

  if (!DRY) {
    // Textual splice keeps the frontmatter byte-stable except the one line —
    // gray-matter round-trips reorder keys and have bitten before.
    const p = join(POSTS_DIR, f);
    const raw = await readFile(p, 'utf8');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const { entry } = picked;
    const yq = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
    const block = ['gallery:', `  - url: ${yq(entry.url)}`, `    credit: ${yq(entry.credit)}`,
      `    license: ${yq(entry.license)}`, `    source: ${yq(entry.source)}`].join(eol);
    let out = raw.replace(/^gallery: \[\]\s*$/m, block);
    if (out === raw) {
      // 153 older posts predate the gallery key entirely (the schema defaults
      // it to []). Anchor on the heroImage line instead — every candidate here
      // is guaranteed one, since hero-less posts are the other patrol's job.
      out = raw.replace(/^heroImage:\s*$/m, `${block}${eol}heroImage:`);
    }
    if (out === raw) { console.log(`  ⚠ ${slug}: no anchor for gallery — left untouched`); continue; }
    // Stamp the content change so the sitemap <lastmod> moves (astro.config takes
    // the newest date a file carries). Not updatedDate: the byline reads that as
    // the day the facts were re-checked, which a photo is not. A stamp failure
    // must not cost the photo — the page is better with it either way.
    try { out = editFrontmatter(out, { galleryAddedOn: new Date().toISOString().slice(0, 10) }); }
    catch (e) { console.log(`  ⚠ ${slug}: galleryAddedOn not stamped (${String(e.message).split('\n')[0]}) — photo still added`); }
    await writeFile(p, out, 'utf8');
  }
  // Recorded only after the file actually changed — a splice failure above
  // must read as "not added" so the next run retries it properly.
  state[slug].added = true;
  markUsedImage(usedUrls, picked.entry.url);
  added++;
  wins.push(`  + ${slug} ← ${picked.reason.slice(0, 60)}`);
  console.log(`  🖼  ${slug}: ${picked.reason.slice(0, 70)} ← ${picked.entry.url}`);
  await new Promise((r) => setTimeout(r, 300));
}

if (!DRY) await writeFile(STATE, JSON.stringify(state, null, 1) + '\n');
console.log(`\nGALLERY_PATROL_SUMMARY tried=${tried} added=${added} eligible=${candidates.length}`);

// Telegram (Korean), same pattern as the other patrols: say what happened AND
// what happens next, so the list never reads as a to-do for the owner.
if (!DRY && added > 0) {
  const text = `🖼️ Wander Atlas — 본문 사진 주간 순찰\n` +
    `1장짜리 글 ${tried}편 재시도 → ${added}편에 검증 통과한 본문 사진 추가\n` +
    `${wins.slice(0, 10).join('\n')}\n` +
    `나머지는 ${RETRY_DAYS}일 뒤 자동 재시도합니다. 하실 일은 없습니다.`;
  // The .catch(() => {}) that used to sit here made a lost report read as a
  // delivered one. The state file is already written above, so a refusal here
  // fails the run without costing the patrol its work.
  await sendTelegram(text);
}
