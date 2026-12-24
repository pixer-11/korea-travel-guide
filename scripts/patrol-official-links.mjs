#!/usr/bin/env node
// Let go of official pages that no longer exist, on guides of events still to come.
//
// Free: plain requests, no model. A page is let go only when it was gone on an
// earlier run too (lib/official-link). A guide that loses its ticket page falls
// back to the organiser's site by itself, and its re-check stamp is taken off:
// a sale page that vanished is also how a cancelled or moved show looks, and the
// step after this one in discover-events.yml then asks about it the same night.
//
//   node scripts/patrol-official-links.mjs            # act (CI)
//   REPORT_ONLY=1 node scripts/patrol-official-links.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFrontmatter, editFrontmatter, DELETE } from './lib/frontmatter-edit.mjs';
import { checkLinks, patrolVerdict } from './lib/official-link.mjs';

const REPORT_ONLY = process.env.REPORT_ONLY === '1';
const POSTS = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const BOOK = fileURLToPath(new URL('../data/official-link-health.json', import.meta.url));
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));
const today = new Date().toISOString().slice(0, 10);

const guides = [];
for (const f of readdirSync(POSTS).filter((f) => f.endsWith('.md'))) {
  let d;
  try { d = readFrontmatter(readFileSync(join(POSTS, f), 'utf8')); } catch { continue; }
  if (d?.category !== 'event' || d.draft === true || (iso(d.eventEndDate) || iso(d.eventStartDate)) < today) continue;
  if (d.eventOffers?.url || d.eventOrganizer?.url) guides.push({ f, d });
}
const urls = guides.flatMap(({ d }) => [d.eventOffers?.url, d.eventOrganizer?.url]).filter(Boolean);
if (!urls.length) { console.log('OFFICIAL_LINKS nothing to check'); process.exit(1); }

const states = await checkLinks(urls);
const count = (s) => [...states.values()].filter((x) => x === s).length;
const book = existsSync(BOOK) ? JSON.parse(readFileSync(BOOK, 'utf8')) : {};
const v = patrolVerdict(book, states, today);
if (v.skipped) { console.log(`OFFICIAL_LINKS ${count('dead')} of ${states.size} pages look gone at once: our own line, nothing changed`); process.exit(0); }

const gone = new Set(v.gone);
let changed = 0;
for (const { f, d } of guides) {
  const changes = {};
  if (gone.has(d.eventOffers?.url)) {
    // "Free entry" is a fact of its own and outlives the page it was read on.
    const { url, ...rest } = d.eventOffers;
    changes.eventOffers = Object.keys(rest).length ? rest : DELETE;
    changes.eventVerifiedOn = DELETE;
    changes.eventCheckedOn = DELETE;
  }
  if (gone.has(d.eventOrganizer?.url)) changes.eventOrganizer = { name: d.eventOrganizer.name };
  if (!Object.keys(changes).length) continue;
  changed++;
  console.log(`  ✂  ${f.slice(0, -3)}: ${[d.eventOffers?.url, d.eventOrganizer?.url].filter((u) => gone.has(u)).join(' · ')}`);
  if (!REPORT_ONLY) writeFileSync(join(POSTS, f), editFrontmatter(readFileSync(join(POSTS, f), 'utf8'), changes));
}
for (const [url, since] of Object.entries(v.book)) console.log(`  ·  not found since ${since}: ${url}`);
if (!REPORT_ONLY) writeFileSync(BOOK, `${JSON.stringify(v.book, null, 1)}\n`);
console.log(`OFFICIAL_LINKS guides=${guides.length} pages=${states.size} alive=${count('alive')} unmeasured=${count('unmeasured')} dead=${count('dead')} let_go=${gone.size} guides_changed=${changed}`);
