#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  TAKE OFF THE PHOTOS WIKIMEDIA NO LONGER HAS (weekly, free)
//
//  What Commons deleted or renamed answers 404 (lib/commons-gone.mjs has the
//  story). A deleted photo is also one we have no right to show: our own copy of
//  it kept the page looking whole while the credit line promised a licence that
//  had been struck out.
//
//  Runs in gallery-patrol.yml just before backfill-gallery, so an in-body photo
//  taken off here is replaced in the same job; covers of guides and of cities are
//  replaced by the nightly photo patrol. A renamed photo comes off as well but is
//  not refused: it may return under its new name if that name still fits the place.
//
//    node scripts/drop-gone-photos.mjs         # apply
//    DRY=1 node scripts/drop-gone-photos.mjs   # report only
// ─────────────────────────────────────────────────────────────
import './lib/env.mjs';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { editFrontmatter, readFrontmatter } from './lib/frontmatter-edit.mjs';
import { photoIdentity } from './lib/photo-verdict.mjs';
import { recordHeroVerdict } from './lib/vision-check.mjs';
import { takeHeroOff } from './lib/take-hero-off.mjs';
import { askCommons } from './lib/commons-gone.mjs';
import { sendTelegram } from './lib/telegram.mjs';

const DIR = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const COVERS = fileURLToPath(new URL('../data/region-covers.json', import.meta.url));
const DRY = process.env.DRY === '1';
const say = async (text) => (DRY ? console.log(text) : sendTelegram(text));
const REFUSED = 'deleted from Wikimedia Commons';
const SANE = 40; // four in five months were gone; forty at once is Commons misanswering, not forty deletions

const uses = new Map(); // file name → where it hangs
const note = (url, use) => {
  const name = photoIdentity(url)?.slice('commons:'.length);
  if (name) uses.set(name, [...(uses.get(name) ?? []), { ...use, url }]);
};
for (const f of readdirSync(DIR)) {
  if (!f.endsWith('.md')) continue;
  const slug = f.slice(0, -3), fm = readFrontmatter(readFileSync(DIR + f, 'utf8'));
  if (!fm || fm.draft === true) continue;
  note(fm.heroImage?.url, { slug, kind: '대표 사진' });
  for (const g of fm.gallery ?? []) note(g?.url, { slug, kind: '본문 사진' });
}
const cities = JSON.parse(readFileSync(COVERS, 'utf8'));
for (const [slug, c] of Object.entries(cities)) note(c?.url, { slug, kind: '도시 표지' });

const names = [...uses.keys()];
const { gone, renamed, unasked } = await askCommons(names);
console.log(`${names.length} Commons photo(s) in use · ${gone.length} deleted · ${renamed.length} renamed · ${unasked.length} not answered`);

const broken = [...gone.map((name) => [name, null]), ...renamed];
if (broken.length > SANE || unasked.length > names.length / 10) {
  await say(`🖼️ 위키미디어 사진 확인을 이번 주에는 못 했습니다 (${names.length}장 중 답을 못 받은 것 ${unasked.length}장, 없다고 나온 것 ${broken.length}장). 글은 바꾸지 않았고 다음 주에 다시 확인합니다.`);
  process.exit(0);
}

const lines = [];
for (const [name, now] of broken) {
  for (const { slug, kind, url } of uses.get(name)) {
    lines.push(`• ${slug} · ${kind} · ${now ? `이름이 바뀜 → ${now}` : '지워짐'}`);
    if (DRY) continue;
    if (kind === '도시 표지') { delete cities[slug]; writeFileSync(COVERS, JSON.stringify(cities, null, 2) + '\n'); }
    else if (kind === '대표 사진') await takeHeroOff(slug, now ? null : REFUSED);
    else {
      const path = `${DIR}${slug}.md`, raw = readFileSync(path, 'utf8');
      writeFileSync(path, editFrontmatter(raw, { gallery: readFrontmatter(raw).gallery.filter((g) => g?.url !== url) }));
      if (!now) await recordHeroVerdict(slug, url, 'MISMATCH', REFUSED);
    }
  }
}
if (lines.length) {
  if (!DRY) console.log(lines.join('\n'));
  await say(`🖼️ 위키미디어에서 사라진 사진 ${lines.length}장을 뺐습니다.\n${lines.join('\n')}\n본문 사진은 바로 이어서, 대표 사진과 도시 표지는 밤 순찰이 새로 찾습니다. 하실 일은 없습니다.`);
}
