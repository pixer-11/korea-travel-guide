#!/usr/bin/env node
// Long dashes out of the stored guides and their translations (lib/dash-prose).
//
// Punctuation only and free: the words before and after must match, a file where
// they do not is left alone, and every translation of a changed English guide is
// re-stamped so nothing is sent to be translated again. A translation that was
// already behind its source keeps its old stamp and is redone on its own merits.
// `updatedDate` is not touched: a comma is not news.
//
//   node scripts/clean-dashes.mjs            # report
//   node scripts/clean-dashes.mjs --apply
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFrontmatter, editFrontmatter, splitFrontmatter } from './lib/frontmatter-edit.mjs';
import { srcHashOfPostFile, storedHashIn } from './lib/src-hash.mjs';
import { dashFields, dashBody, wordsOf } from './lib/dash-prose.mjs';

const APPLY = process.argv.includes('--apply');
const POSTS = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const I18N = fileURLToPath(new URL('../src/content/i18n/', import.meta.url));
const LANGS = ['ko', 'ja', 'es', 'zh'];
const dashes = (s) => (s.match(/——|――|—|―/gu) ?? []).length;
const n = { posts: 0, translations: 0, restamped: 0, left_stale: 0, dashes_before: 0, dashes_after: 0, refused: 0 };

function clean(raw, lang) {
  const d = readFrontmatter(raw);
  if (!d) return raw;
  const changes = dashFields(d, lang);
  let out = Object.keys(changes).length ? editFrontmatter(raw, changes) : raw;
  const { body } = splitFrontmatter(out);
  out = out.slice(0, out.length - body.length) + dashBody(body, lang);
  if (out !== raw && wordsOf(out) !== wordsOf(raw)) { n.refused++; return raw; }
  return out;
}

const files = readdirSync(POSTS).filter((f) => f.endsWith('.md'));
if (!files.length) { console.error('CLEAN_DASHES found no guides'); process.exit(1); }
for (const f of files) {
  const raw = readFileSync(POSTS + f, 'utf8');
  const next = clean(raw, 'en');
  const was = srcHashOfPostFile(raw), now = srcHashOfPostFile(next);
  n.dashes_before += dashes(raw); n.dashes_after += dashes(next);
  if (next !== raw) { n.posts++; if (APPLY) writeFileSync(POSTS + f, next); }
  for (const lang of LANGS) {
    const p = `${I18N}${lang}/${f}`;
    if (!existsSync(p)) continue;
    const old = readFileSync(p, 'utf8');
    let out = clean(old, lang);
    n.dashes_before += dashes(old); n.dashes_after += dashes(out);
    if (was !== now) {
      if (storedHashIn(old) === was) {
        out = out.replace(/^srcHash:\s*['"]?[0-9a-f]{12}['"]?[ \t]*$/m, `srcHash: '${now}'`);
        if (storedHashIn(out) !== now) throw new Error(`could not re-stamp ${lang}/${f}`);
        n.restamped++;
      } else n.left_stale++;
    }
    if (out !== old) { n.translations++; if (APPLY) writeFileSync(p, out); }
  }
}
console.log(`CLEAN_DASHES ${Object.entries(n).map(([k, v]) => `${k}=${v}`).join(' ')}${APPLY ? '' : ' (dry run)'}`);
