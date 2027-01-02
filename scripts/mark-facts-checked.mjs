#!/usr/bin/env node
// Say that a guide's facts were read against official pages today, so that the
// weekly repair does not delete them as invented (lib/facts-checked.mjs).
//
//   node scripts/mark-facts-checked.mjs <slug> [<slug> …]
//   node scripts/mark-facts-checked.mjs --remove <slug> …   # rewritten since
//   node scripts/mark-facts-checked.mjs --hours <slug> …    # only its opening hours were read
import { existsSync, writeFileSync } from 'node:fs';
import { FACTS_CHECKED_PATH, HOURS_CHECKED_PATH, loadFactsChecked } from './lib/facts-checked.mjs';

const remove = process.argv.includes('--remove');
const path = process.argv.includes('--hours') ? HOURS_CHECKED_PATH : FACTS_CHECKED_PATH;
const slugs = process.argv.slice(2).filter((a) => !a.startsWith('--')).flatMap((a) => a.split(',')).map((s) => s.trim().replace(/\.md$/, '')).filter(Boolean);
if (!slugs.length) { console.error('which guides? node scripts/mark-facts-checked.mjs <slug> …'); process.exit(1); }
const missing = slugs.filter((s) => !existsSync(`src/content/posts/${s}.md`));
if (missing.length) { console.error(`no such guide: ${missing.join(', ')}`); process.exit(1); }

const store = loadFactsChecked(path);
const today = new Date().toISOString().slice(0, 10);
for (const s of slugs) if (remove) delete store[s]; else store[s] = today;
writeFileSync(path, JSON.stringify(Object.fromEntries(Object.entries(store).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1) + '\n');
console.log(`${remove ? 'removed' : 'marked'} ${slugs.length}, ${Object.keys(store).length} in all`);
