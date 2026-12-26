// Small upright copies of the editor's own photos shown in a row on the home page
// (data/editor-row.json, components/home/HomeEditor.astro). The originals are
// 250-370 KB each; six of them would be half the weight of the page.
// Run after changing the list: node scripts/build-editor-row.mjs
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const dir = join(process.cwd(), 'public', 'editor-photos');
mkdirSync(join(dir, 'row'), { recursive: true });
for (const { photo } of JSON.parse(readFileSync(join(process.cwd(), 'data', 'editor-row.json'), 'utf8'))) {
  const to = join(dir, 'row', `${photo}.webp`);
  if (existsSync(to)) continue;
  const { size } = await sharp(join(dir, `${photo}.jpg`)).rotate().resize(480, 640, { fit: 'cover' }).webp({ quality: 78 }).toFile(to);
  console.log(photo, `${Math.round(size / 1024)} KB`);
}
