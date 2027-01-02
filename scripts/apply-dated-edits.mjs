#!/usr/bin/env node
// Takes out the sentences whose day has passed (data/dated-edits.json, rules in
// lib/dated-edits.mjs), every night in refresh.yml. No model, no web, no cost.
//
//   node scripts/apply-dated-edits.mjs            put in what is due
//   node scripts/apply-dated-edits.mjs --check    does every waiting item still fit its guide?
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { LANGS, applyItem, dueEdits } from './lib/dated-edits.mjs';

const CHECK = process.argv.includes('--check');
const LIST = 'data/dated-edits.json', SEEN = 'data/full-audit-seen.json', QUALITY = 'data/translation-quality.json';
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const save = (p, o) => writeFileSync(p, JSON.stringify(o, null, 1) + (readFileSync(p, 'utf8').endsWith('\n') ? '\n' : ''));
const path = (slug, l) => (l === 'en' ? `src/content/posts/${slug}.md` : `src/content/i18n/${l}/${slug}.md`);

const list = read(LIST);
const now = new Date();
const today = now.toISOString().slice(0, 10);
// The weekly audit writes the same reading stamps on Saturday evening (UTC): a push
// that crosses this one would lose some of what it paid for. Tomorrow is soon enough.
if (!CHECK && now.getUTCDay() === 6) { console.log('Saturday: left for tomorrow'); process.exit(0); }
const seen = read(SEEN), quality = read(QUALITY);
// --check puts all of them in, in the order of their days, without writing anything:
// the second edit of a guide has to fit what the first one leaves.
const due = (CHECK ? [...list] : dueEdits(list, today)).sort((a, b) => a.after.localeCompare(b.after));
const text = new Map();
const open = (p) => text.get(p) ?? (existsSync(p) ? readFileSync(p, 'utf8') : '');
const done = new Set();
let bad = 0;
for (const item of due) {
  const files = Object.fromEntries(LANGS.map((l) => [l, open(path(item.slug, l))]));
  const r = applyItem(files, item, { today, ...(CHECK ? {} : { seen, quality }) });
  if (r.why) { bad++; console.log(`  ·  ${item.slug} (${item.after}) — ${r.why}`); continue; }
  for (const l of LANGS) {
    text.set(path(item.slug, l), r.files[l]);
    if (!CHECK && r.files[l] !== files[l]) writeFileSync(path(item.slug, l), r.files[l]);
  }
  done.add(item);
  if (!CHECK) console.log(`  ✂️  ${item.slug} — right until ${item.after}`);
}
if (!CHECK && done.size) {
  save(LIST, list.filter((x) => !done.has(x)));
  save(SEEN, seen);
  save(QUALITY, quality);
}
console.log(CHECK ? `${list.length} waiting, ${bad} no longer fit` : `${done.size} put in, ${bad} left for a person, ${list.length - done.size} waiting`);
// What did not fit stays in the list and in the weekly digest (audit-expired-dates),
// where a person sees it; the nightly job goes on.
if (CHECK && bad) process.exit(1);
