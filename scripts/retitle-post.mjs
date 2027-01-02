#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  RETITLE A POST FOR CLICK-THROUGH — title + description, in all five
//  languages, WITHOUT re-translating the article.
//
//  GSC (07-27→08-22): 270 pages in Google's top 10 drew 685 impressions and
//  8 clicks — 1.2% where 3–5% is normal for those positions. The queries are
//  the venue's name plus "menu", "reviews", "hours", the neighbourhood; the
//  titles said "Pak Gula in Bali". This tool sets a new English title and
//  description, asks the translator model for just those two fields in each
//  language that has a translation, and re-stamps the translations' srcHash
//  to the new English fingerprint — because a title change alone otherwise
//  re-queues the WHOLE post (title, description, quickAnswer, faq, body) in
//  four languages on the next translate-posts run (~$ per post, for two lines).
//  A translation that was ALREADY stale gets its new title but keeps its old
//  stamp: its body still has to be redone, and a fresh stamp would hide that.
//
//    node scripts/retitle-post.mjs --file=retitles.json [--dry]
//      retitles.json: [{ "slug": "...", "title": "...", "description": "..." }]
// ─────────────────────────────────────────────────────────────
import { thinkingOff } from './lib/thinking.mjs'; // reasoning off for a mechanical call (2026-10-05)
import './lib/env.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { setFrontmatterField } from './lib/frontmatter-field.mjs';
import { carrySrcHash, srcHashOfPostFile, storedHashIn } from './lib/src-hash.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const DRY = process.argv.includes('--dry');
const FILE = arg('file');
if (!FILE) { console.error('usage: node scripts/retitle-post.mjs --file=retitles.json [--dry]'); process.exit(1); }
// An item may carry its own translations — `i18n: { ko: { title, description }, … }`
// — written by the editor rather than the model (2026-10-09: seven ranking
// pages retitled from a session with no API key). Then no model call is made
// for that language, and the key is only required when some item lacks them.
const itemsEarly = JSON.parse(readFileSync(FILE, 'utf8'));
const needsModel = itemsEarly.some((it) => ['ko', 'ja', 'es', 'zh'].some((l) => !it.i18n?.[l]?.title || !it.i18n?.[l]?.description));
if (needsModel && !process.env.ANTHROPIC_API_KEY) { console.error('ANTHROPIC_API_KEY missing (some items have no i18n fields)'); process.exit(1); }
const MODEL = process.env.TRANSLATE_MODEL || 'claude-sonnet-5';
const LANGS = { ko: 'Korean', ja: 'Japanese', es: 'Spanish', zh: 'Simplified Chinese' };
const client = needsModel ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 6 }) : null;

const TOOL = {
  name: 'submit_fields',
  description: 'Return the translated title and description.',
  input_schema: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string' } }, required: ['title', 'description'] },
};

async function translateFields(lang, title, description, placeName) {
  const msg = await client.messages.create({
    model: MODEL, ...thinkingOff(MODEL), max_tokens: 400, tools: [TOOL], tool_choice: { type: 'tool', name: TOOL.name },
    messages: [{ role: 'user', content:
`Translate a travel guide's page TITLE and META DESCRIPTION into ${LANGS[lang]}.
Rules: natural written ${LANGS[lang]} as a local travel site would phrase it; keep the venue name "${placeName}" recognisable (established local rendering if one exists, otherwise keep it and add the original in parentheses on first mention if a reader would need it to find the place); keep numbers, ratings and the ★ exactly; the title stays one line and under 70 characters where the language allows; the description stays under 160 characters; no added facts, no translator's note.

TITLE: ${title}
DESCRIPTION: ${description}` }],
  });
  const use = msg.content.find((b) => b.type === 'tool_use');
  if (!use?.input?.title || !use?.input?.description) throw new Error(`no fields back for ${lang}`);
  return { title: String(use.input.title).trim(), description: String(use.input.description).trim() };
}

const items = itemsEarly;
let done = 0, translated = 0, failed = 0;
for (const it of items) {
  const enPath = join(ROOT, 'src', 'content', 'posts', `${it.slug}.md`);
  if (!existsSync(enPath)) { console.log(`  ✗ ${it.slug}: no such post`); failed++; continue; }
  const before = readFileSync(enPath, 'utf8');
  const placeName = (before.match(/^\s+name:\s*'?(.+?)'?\s*$/m) || [])[1] || it.slug;
  let en = setFrontmatterField(before, 'title', it.title);
  en = setFrontmatterField(en, 'description', it.description);
  const hash = srcHashOfPostFile(en);
  console.log(`\n${it.slug}\n  EN  ${it.title}\n      ${it.description}\n  srcHash ${hash}`);
  const writes = [[enPath, en]];
  let ok = true;
  for (const lang of Object.keys(LANGS)) {
    const tp = join(ROOT, 'src', 'content', 'i18n', lang, `${it.slug}.md`);
    if (!existsSync(tp)) continue;
    try {
      const given = it.i18n?.[lang];
      const f = given?.title && given?.description
        ? { title: String(given.title).trim(), description: String(given.description).trim() }
        : await translateFields(lang, it.title, it.description, placeName);
      let t = readFileSync(tp, 'utf8');
      t = setFrontmatterField(t, 'title', f.title);
      t = setFrontmatterField(t, 'description', f.description);
      const wasCurrent = storedHashIn(t) === srcHashOfPostFile(before);
      t = carrySrcHash(t, before, en);
      if (wasCurrent && storedHashIn(t) !== hash) throw new Error('srcHash did not stamp');
      if (!wasCurrent) console.log(`  ${lang}  (stale before this edit; old stamp kept, the translator will redo it)`);
      writes.push([tp, t]);
      translated++;
      console.log(`  ${lang}  ${f.title}\n      ${f.description}`);
    } catch (e) {
      ok = false; failed++;
      console.log(`  ✗ ${lang}: ${e.message.slice(0, 80)} — post left untouched`);
      break;
    }
  }
  // All five files or none: a half-retitled post would re-queue the rest.
  if (ok && !DRY) { for (const [p, body] of writes) writeFileSync(p, body, 'utf8'); done++; }
  else if (ok) done++;
}
console.log(`\nRETITLE_SUMMARY posts=${done} translations=${translated} failed=${failed}${DRY ? ' (dry)' : ''}`);
