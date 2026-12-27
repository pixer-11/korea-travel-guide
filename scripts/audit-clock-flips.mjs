#!/usr/bin/env node
// 번역이 시각을 열두 시간 옮긴 곳 — "weekends from 11am" 이 「下午11点」, 「오후 11시」가 된 문장.
//
// 숫자는 맞고 문장도 매끄러워서 다른 검사는 모두 지나친다(2026-12-27, 공개 글 20편).
// 번역기는 이제 그 자리에서 한 번 되묻는다(translate-posts, lib/clock-flip). 이 검사는
// 되묻고도 남은 것과 손으로 고친 글을 일주일에 한 번 다시 본다. 읽기만 하고 돈이 들지
// 않는다. 하나라도 있으면 1 로 끝나고, 부르는 쪽(full-audit.yml)은 알리기만 한다.
//
//   node scripts/audit-clock-flips.mjs [글 이름 …]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { splitFrontmatter } from './lib/frontmatter-edit.mjs';
import { flippedTimes } from './lib/clock-flip.mjs';
import { requireExamined } from './lib/examined.mjs';

const POSTS = 'src/content/posts';
const I18N = 'src/content/i18n';
const only = new Set(process.argv.slice(2).filter((a) => !a.startsWith('--')));

const read = (path) => {
  const { fm, body } = splitFrontmatter(readFileSync(path, 'utf8'));
  return { ...yaml.load(fm), body };
};

let looked = 0;
const found = [];
for (const f of existsSync(POSTS) ? readdirSync(POSTS) : []) {
  const slug = f.replace(/\.md$/, '');
  if (!f.endsWith('.md') || (only.size && !only.has(slug))) continue;
  const english = read(join(POSTS, f));
  if (english.draft) continue;
  for (const lang of ['ko', 'ja', 'es', 'zh']) {
    const path = join(I18N, lang, f);
    if (!existsSync(path)) continue;
    looked++;
    const flips = flippedTimes(english, read(path), lang);
    if (flips.length) found.push(`${lang}/${slug}: ${flips.slice(0, 3).map((x) => `「${x.said}」(영어 ${x.english})`).join(' · ')}`);
  }
}
requireExamined(looked, '번역 글');

for (const line of found) console.log(`  ✗ ${line}`);
console.log(found.length ? `❌ 시각이 열두 시간 어긋난 번역 ${found.length}개 (살펴본 번역 ${looked}개)` : `✅ 번역 ${looked}개, 시각이 뒤집힌 곳 없음`);
process.exit(found.length ? 1 : 0);
