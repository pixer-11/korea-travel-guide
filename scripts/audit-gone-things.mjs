#!/usr/bin/env node
// 이미 없어진 것을 지금 있다고 쓴 글 — 표와 까닭은 lib/gone-things.mjs. 영어 원문만 본다(번역은 원문을 고칠 때 함께 고친다).
// 하나라도 있으면 1 로 끝나고, 부르는 쪽(full-audit.yml)은 알리기만 한다. 모델도 웹도 부르지 않아 돈이 들지 않는다.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { splitFrontmatter } from './lib/frontmatter-edit.mjs';
import { readerText } from './lib/expired-dates.mjs';
import { GONE, goneMentions } from './lib/gone-things.mjs';
import { requireExamined } from './lib/examined.mjs';

const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const day = (v) => (v ? new Date(v).toISOString().slice(0, 10) : null);
let looked = 0;
const bad = [];
for (const dir of ['src/content/posts', 'src/content/itineraries']) {
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    if (!f.endsWith('.md')) continue;
    const { fm, body } = splitFrontmatter(readFileSync(join(dir, f), 'utf8'));
    const d = yaml.load(fm) ?? {};
    if (d.draft) continue;
    looked++;
    for (const h of goneMentions({ region: d.region, country: d.country, text: readerText(d, body), today, end: day(d.eventEndDate ?? d.eventStartDate) })) {
      bad.push(`${f.replace(/\.md$/, '')} · ${h.row.what}(${h.row.since} 부터 없음, 기록은 ${h.row.from}) · ${h.sentence.slice(0, 180)}`);
    }
  }
}
requireExamined(looked, '글과 일정표');
for (const row of GONE) if (row.until && today > row.until) console.log(`  · 다시 열었는지 확인할 것: ${row.what} (${row.until})`);
for (const l of [...new Set(bad)]) console.log(`  ✗ ${l}`);
console.log(`없어진 것을 지금 있다고 쓴 글 ${new Set(bad).size}곳 (표 ${GONE.length}줄, 살펴본 글 ${looked}편)`);
process.exit(bad.length ? 1 : 0);
