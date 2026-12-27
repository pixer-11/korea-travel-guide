#!/usr/bin/env node
// 장소 번호가 없는 장소 글이 새로 생겼는지 일주일에 한 번 본다.
//
// 구글 장소 번호가 없는 글은 매일 새벽의 휴업·영업시간 재확인에서 빠진다(lib/placeless).
// data/placeless-legacy.json 은 2026-12-27 에 이미 있던 글의 목록이다. 그 글들은 장소를
// 차례로 붙이는 중이라 알리지 않는다. 목록에 없는 글이 나오면 1 로
// 끝나고, 부르는 쪽(full-audit.yml)은 알리기만 한다. 읽기만 하고 돈이 들지 않는다.
//
// 고치는 길: geocode-placeless 워크플로(lookup → 주소 대조 → attach). 구글에 없는
// 곳이면 이유를 적고 목록에 더한다.
//
//   node scripts/audit-placeless.mjs
//   node scripts/audit-placeless.mjs --prune   # 해결된 글을 목록에서 지운다(더하지는 않는다)
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { splitFrontmatter } from './lib/frontmatter-edit.mjs';
import { sortPlaceless } from './lib/placeless.mjs';
import { requireExamined } from './lib/examined.mjs';

const POSTS = 'src/content/posts';
const LEGACY = 'data/placeless-legacy.json';

const posts = (existsSync(POSTS) ? readdirSync(POSTS) : [])
  .filter((f) => f.endsWith('.md'))
  .map((f) => ({ slug: f.replace(/\.md$/, ''), data: yaml.load(splitFrontmatter(readFileSync(join(POSTS, f), 'utf8')).fm) ?? {} }));
requireExamined(posts.length, '글');

const file = existsSync(LEGACY) ? JSON.parse(readFileSync(LEGACY, 'utf8')) : { slugs: [] };
const { fresh, waiting, settled } = sortPlaceless(posts, file.slugs);

if (process.argv.includes('--prune') && settled.length) {
  writeFileSync(LEGACY, JSON.stringify({ ...file, slugs: waiting }, null, 1) + '\n');
  console.log(`목록에서 지운 글 ${settled.length}편 (장소 번호가 생겼거나 내려갔다)`);
}
for (const slug of fresh) console.log(`  ✗ ${slug}`);
console.log(
  fresh.length
    ? `❌ 장소 번호 없이 새로 나온 장소 글 ${fresh.length}편 — 휴업·영업시간 재확인에서 빠진다 (이미 아는 글 ${waiting.length}편)`
    : `✅ 글 ${posts.length}편, 장소 번호 없이 새로 나온 장소 글 없음 (장소를 붙일 차례인 글 ${waiting.length}편)`,
);
process.exit(fresh.length ? 1 : 0);
