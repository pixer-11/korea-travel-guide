// Audit every published hero by its FILE NAME.
//
// The vision gate judges what a photo shows, and it is right about that — but a
// picture of the Chicago skyline taken while standing under Cloud Gate is a real
// photo of a real thing, so it passes. The file name is what gives it away:
// "Chicago from under the Cloud Gate" says outright that the landmark is where
// the camera was, not what it was pointed at. That hero headed the Cloud Gate
// guide, and then led the Instagram carousel, with no sculpture in the frame.
//
// A photo a person picked (data/hero-pins.json) is not judged by its name: a
// person has looked at it. AsiaWorld-Expo's own front wall is called "… Hong
// Kong Logo" on Commons after the sign on it, and on 2026-12-27 the owner got
// "the photo does not show the place, queued for replacement" about a picture
// that showed the place and that nothing had queued.
//
// Run: node scripts/audit-hero-titles.mjs [--fix]
//   (no flag)  list what is wrong
//   --fix      queue the failures for re-resolution in data/photo-requeue.json
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';
import yaml from 'js-yaml';
import { heroTitleProblem } from './lib/commons.mjs';
import { isPinnedHero, loadHeroPins } from './lib/hero-pins.mjs';
import { requireExamined } from './lib/examined.mjs';
import { writeAuditStoreSync } from './lib/visual-audit-store.mjs';

const POSTS_DIR = 'src/content/posts';
// The same store the vision audit writes and backfill-photos-alt.mjs drains, so
// these land in the existing re-resolution run instead of a queue nothing reads.
const QUEUE = 'data/visual-audit.json';
const pins = loadHeroPins(join('data', 'hero-pins.json'));
const fix = process.argv.includes('--fix');
const loose = process.argv.includes('--loose');

const bad = [];
// Count what was EXAMINED, not just what was found. "0 heroes named as
// something else" reads like a clean result whether the audit checked 355
// Commons heroes or none at all — and a checker that reports zero after
// looking at nothing is the failure this whole repo spent 2026-08-05 on.
let examined = 0;
// 커먼즈 사진이 한 장도 없는 코퍼스는 정상이다 — 판정할 게 없을 뿐.
// 계약이 물어야 할 건 "글을 읽기는 했나" 쪽이다(코덱스 09-08: 4sqi 사진만 있는
// 저장소에서 이 검사가 NOTHING-EXAMINED 로 죽었고, 발행 워크플로가 그걸 부른다).
let postsRead = 0;
for (const f of readdirSync(POSTS_DIR).filter((x) => x.endsWith('.md'))) {
  const m = readFileSync(join(POSTS_DIR, f), 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) continue;
  let fm;
  try { fm = yaml.load(m[1]); } catch { continue; }
  if (fm?.draft) continue;
  postsRead++;

  const url = fm.heroImage?.url || '';
  if (!/wikimedia|wikipedia/.test(url)) continue;   // only Commons names are descriptive
  examined++;
  if (isPinnedHero(pins, f.replace(/\.md$/, ''), url)) continue;   // chosen by hand, seen by a person
  const subject = fm.place?.name || String(fm.title || '').split(/[:—]/)[0].trim();
  const fileName = decodeURIComponent(url.split('/').pop() || '')
    .replace(/^\d+px-/, '').replace(/\.(jpe?g|png)$/i, '').replace(/_/g, ' ');

  const problem = heroTitleProblem(fileName, subject);
  // "off-subject" alone is not evidence of anything: Commons names the Siena
  // cathedral "Duomo di Siena" and Hwaseong Fortress without its city, so 94 of
  // 95 first-run hits were correct photos under a local or shorter name. Only
  // the two conclusive verdicts fail the audit; --loose shows the rest to read.
  if (!problem) continue;
  if (problem === 'off-subject' && !loose) continue;
  bad.push({ f, subject, fileName, problem, url });
}

const store = existsSync(QUEUE) ? JSON.parse(readFileSync(QUEUE, 'utf8')) : {};
const keyOf = (b) => `${b.f.replace(/\.md$/, '')}\x01${b.url}`;
let added = 0;
if (fix) for (const b of bad) {
  // Same shape visual-audit.mjs writes: key is `slug \x01 heroUrl`, and the
  // verdict must contain MISMATCH for backfill-photos-alt.mjs to pick it up.
  if (store[keyOf(b)]) continue;
  store[keyOf(b)] = { slug: b.f.replace(/\.md$/, ''), verdict: 'MISMATCH', reason: `hero file name reads as ${b.problem}: "${b.fileName}"` };
  added++;
}
// What happens to it next, on the line itself: the alert used to say "queued"
// about every photo, also about one an earlier verdict had kept out of the queue.
const fate = (b) => {
  const v = store[keyOf(b)]?.verdict;
  return !v ? '' : /MISMATCH/.test(v) ? ' (교체 대기)' : ' (사진 검사는 맞다고 봄, 눈으로 확인)';
};
for (const b of bad) console.log(`${b.problem.padEnd(12)} ${b.f}${fate(b)}\n             "${b.fileName}"  (subject: ${b.subject})`);
requireExamined(postsRead, '발행된 글', 'src/content/posts 가 비어 있나?');
console.log(`\n${bad.length} of ${examined} Commons hero(es) named as something other than a photo of the place.`);

if (added) writeAuditStoreSync(store, QUEUE);
if (fix && bad.length) console.log(`queued ${added} for re-resolution → ${QUEUE}`);

process.exit(bad.length ? 1 : 0);
