#!/usr/bin/env node
// 때가 지난 문장 — "1월 11일부터 17일까지 휴관", "12월 30일에 문을 열 예정"처럼 맞게 쓴 문장도 그날이 지나면
// 틀린 문장이 된다. 다른 검사는 글의 모양과 앞뒤 모순만 봐서 아무도 다시 읽지 않았다(2026-12-31, 픽서님:
// "검수 할때마다 계속 오류가 생긴다"). 날짜와 때매김만 보므로 모델도 웹도 부르지 않고 돈이 들지 않는다.
//
// 영어 원문만 본다. 번역은 원문을 고칠 때 함께 고쳐지고, 날짜가 원문과 어긋나는 번역은 audit-translations 가 잡는다.
// 행사 글은 보지 않는다: 날짜가 지나는 것이 당연하고, 끝난 뒤에도 맞도록 따로 쓴다(ended-event 규칙).
// 여행 일정표도 본다: 글과 같은 사실을 되풀이해서, 글만 고치면 일정표에 옛 사실이 남는다(2027-01-01: 새해부터
// 공사로 닫힌 타이베이 현대미술관이 3일 일정에 그대로 있었다).
// 나라 안내(essentials)는 매달 1일에 통째로 다시 쓰므로 줄만 적고 실패로 세지 않는다.
//
//   node scripts/audit-expired-dates.mjs                지난 문장과 앞으로 8일 안에 지나는 문장
//   node scripts/audit-expired-dates.mjs --ahead=30     앞으로 30일
//
// 지난 문장이 하나라도 있으면 1 로 끝나고, 부르는 쪽(full-audit.yml)은 알리기만 한다.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { splitFrontmatter } from './lib/frontmatter-edit.mjs';
import { expiredSentences, readerText } from './lib/expired-dates.mjs';
import { requireExamined } from './lib/examined.mjs';

const ahead = Number(process.argv.find((a) => a.startsWith('--ahead='))?.slice(8) ?? 8);
const kst = (plus = 0) => new Date(Date.now() + 9 * 36e5 + plus * 864e5).toISOString().slice(0, 10);

// 지난 일을 말하는데 기계가 못 가리는 문장. 글 이름과 그 문장의 한 토막.
const KNOWN = { 'incheon-eurwangni-beach': 'part of Jung-gu until July 2026' };

// 날이 지나면 밤 작업(apply-dated-edits.mjs)이 저절로 빼는 문장은 사람이 볼 것이 아니라 수만 적는다. 사흘이
// 지나도 그대로면 그 작업이 못 넣은 것이므로 다시 지난 문장으로 센다.
const waiting = existsSync('data/dated-edits.json') ? JSON.parse(readFileSync('data/dated-edits.json', 'utf8')) : [];
const byNight = (slug, x) => x.day > kst(-3) && waiting.some((w) => w.slug === slug && w.edits.en.some(([from]) => from.includes(x.text) || x.text.includes(from)));

let auto = 0;
let looked = 0;
const past = [];
const soon = [];
const country = [];
for (const dir of ['src/content/posts', 'src/content/itineraries', 'src/content/essentials']) {
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    if (!f.endsWith('.md')) continue;
    const { fm, body } = splitFrontmatter(readFileSync(join(dir, f), 'utf8'));
    const d = yaml.load(fm) ?? {};
    if (d.draft || d.eventStartDate) continue;
    looked++;
    const slug = f.replace(/\.md$/, '');
    const seen = new Set();
    for (const x of expiredSentences(readerText(d, body), kst(ahead))) {
      if (KNOWN[slug] && x.text.includes(KNOWN[slug])) continue;
      if (byNight(slug, x)) { auto++; continue; }
      const line = `${slug} (${x.day}) ${x.text.slice(0, 200)}`;
      if (seen.has(line)) continue;
      seen.add(line);
      (dir.endsWith('essentials') ? country : x.day < kst() ? past : soon).push(line);
    }
  }
}
requireExamined(looked, '장소 글과 일정표와 나라 안내');

if (soon.length) console.log(`앞으로 ${ahead}일 안에 때가 지나는 문장:\n${soon.map((l) => `  · ${l}`).join('\n')}`);
if (country.length) console.log(`나라 안내에서 때가 지났거나 곧 지나는 문장(매달 다시 쓴다):\n${country.map((l) => `  · ${l}`).join('\n')}`);
for (const l of past) console.log(`  ✗ ${l}`);
console.log(`때 지난 문장 ${past.length}곳 · 앞으로 ${ahead}일 안에 지나는 문장 ${soon.length}곳 · 그날 밤 저절로 빠지는 문장 ${auto}곳 (살펴본 글 ${looked}편)`);
process.exit(past.length ? 1 : 0);
