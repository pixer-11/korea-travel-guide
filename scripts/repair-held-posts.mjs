// Close the loop the gate opened.
//
// The gate quarantines a post whose prose contradicts its opening hours, and
// its Telegram message promises "자동 수리 순찰이 고친 뒤 다시 발행합니다" — but
// no machinery did that: the hours fixer finds its targets through the audit,
// and the audit skips drafts, so a held post was invisible to its own repair.
// The first real night the gate ran, five posts went into quarantine with no
// way back out.
//
// This runs the loop end to end: find quarantined posts whose problem is an
// hours contradiction → rewrite the offending prose against the real hours →
// re-check EVERY recorded reason → republish only what clears all of them →
// refresh its four translations.
//
// Release fails CLOSED (Codex second pass, 2026-09-02): the gate records every
// reason (`heldReason: hours+wrong-region`), each reason maps to a checker that
// can see drafts, a reason with no such checker keeps the post held and says
// so, and a checker that crashes (non-zero exit with no findings on stdout)
// clears nothing. Before this, an hours fix released a post with its wrong
// region — or any other defect — intact, and a dead checker read as "clean".
//
//   node scripts/repair-held-posts.mjs           (used by publish.yml, after the gate)
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs';
import { createHash } from 'crypto';
import { editFrontmatter, readFrontmatter, DELETE } from './lib/frontmatter-edit.mjs';
import { liveTwinIndex, liveTwinOf, noteLive } from './lib/live-twin.mjs';
import { isRatingHold, FLOOR, RECOVER } from './lib/rating-floor.mjs';
import { join } from 'path';
import { execSync } from 'child_process';

const DIR = 'src/content/posts';
const run = (cmd) => {
  try { return execSync(cmd, { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return String(e.stdout ?? ''); }
};

// A checker that finds something PRINTS its findings and exits 1; one that
// exits non-zero without naming a single post has died. This helper only
// reports the exit — recheck() decides, because "did it name a post" is the
// pick pattern's question, not this helper's.
//
// 2026-09-03 (Codex 3차): `crashed` used to mean "stdout was empty", so a
// checker that printed one progress line and THEN died read as a clean verdict
// and released the post. Any output at all was enough to fail open.
const runChecked = (cmd) => {
  try { return { out: execSync(cmd, { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] }), failed: false }; }
  catch (e) { return { out: String(e.stdout ?? ''), failed: true }; }
};

// Every reason the gate can write → the checker that re-tests DRAFTS for it.
// `content` (validate-content) and the photo reasons deliberately have none:
// validate-content skips drafts and the photo patrol holds the API keys, so a
// post carrying them stays held until that tool releases it.
// 이 사유들은 **다른 순찰이 맡는다.** 여기서 "재검사할 도구가 없음" 으로 ✗ 를
// 찍으면 매일 밤 실패가 다섯 줄씩 쌓이고, 진짜로 손볼 것 하나가 그 사이에
// 묻힌다 — 경고에는 기계가 못 고친 것만 남아야 한다(2026-09-13).
// 격리는 그대로 유지된다. 달라지는 것은 보고 줄뿐이다.
const OWNED_ELSEWHERE = new Map([
  ['content', 'validate-content 는 초안을 보지 않는다 — 사람이 볼 자리'],
  ['wrong-venue-photo', '사진 순찰이 새 히어로를 찾으면 푼다'],
  ['no-photo', '사진 순찰 담당'],
]);

const CHECKERS = {
  hours: { cmd: 'node scripts/audit-hours-claims.mjs --drafts', pick: /^HOURS-CONTRADICTION:\s*(\S+)\.md/ },
  'wrong-region': { cmd: 'node scripts/audit-region-outliers.mjs --drafts', pick: /^REGION-OUTLIER:\s*(\S+)\.md/ },
  // closed 는 2026-09-10 에 합류했다. 게이트는 OPERATIONAL 이 아닌 장소를 격리하면서
  // heldReason: closed 를 적었지만 그 필드를 초안에 대해 다시 읽는 것이 아무것도 없어,
  // 이 순찰은 매일 밤 '재검사할 도구가 없음' 만 찍었다. refresh.mjs 가 이미 초안까지
  // businessStatus 를 12주 주기로 갱신해 두므로, 아래 검사기는 그 값을 읽기만 한다 —
  // 쿼터를 한 번도 쓰지 않고, 장소가 다시 열리면 그날로 격리가 풀린다.
  closed: { cmd: 'node scripts/audit-closed-venues.mjs --drafts', pick: /^NON-OPERATIONAL-VENUE:\s*(\S+)\.md/ },
  // 2026-09-21: 치앙마이 나잇바자르가 실측 없는 "7–9시가 가장 붐빈다" 로 격리됐는데,
  // 사유가 'content' 로 적혀 사람 몫으로 넘어갔다 — 전용 검사기가 있는데도.
  'crowd-claims': { cmd: 'node scripts/audit-crowd-claims.mjs --drafts', pick: /^INVENTED-CROWD-CLAIM:\s*(\S+)\.md/ },
  // 2026-09-22: 평점이 기준 아래로 떨어져 내려간 글은, 평점이 다시 오르면 돌아와야 한다.
  // refresh 가 12주 주기로 초안까지 평점을 갱신하므로 이 검사기는 그 값을 읽기만 한다(쿼터 0).
  rating: { cmd: 'node scripts/audit-rating-floor.mjs --drafts', pick: /^RATING-BELOW-FLOOR:\s*(\S+)\.md/ },
  // 같은 보류의 다른 철자. 09-16 의 수기 보류가 'below-rating-floor' 로 적혔고,
  // 이 표에 없으면 그 글은 매일 밤 "재검사할 도구가 없음" 만 찍으며 영영 안 풀린다.
  // 앞으로 기계가 적는 철자는 rating-floor.mjs 의 HOLD_REASON 하나다.
  'below-rating-floor': { cmd: 'node scripts/audit-rating-floor.mjs --drafts', pick: /^RATING-BELOW-FLOOR:\s*(\S+)\.md/ },
};
// 여기 실린 명령은 전부 초안을 판정해야 한다. 초안을 건너뛰는 검사기는 "지적 없음"을
// 돌려주고, 그건 이 순찰에게 "결함이 사라졌다"로 읽혀 격리가 풀린다 — 아래 테스트가
// 모든 cmd 에 --drafts 가 붙어 있는지 지킨다(scripts/repair-held-posts.test.mjs).
// A held draft whose reason no tool can ever clear is not "pending repair" — it
// is a decision, and reprinting it every night as a failed repair buries the
// lines that mean something. `heldFinal: <why>` records the decision and this
// patrol stops retrying it, so the report shows only what a machine could still
// fix.
//
// The FILE stays. A draft post is what generates the 302 from its old URL to the
// region hub (astro.config.mjs), so deleting one turns a visitor rescue into a
// 404 — which is why "clean up the queue" is not the same as "delete the files".
const finalNote = (raw) => (raw.match(/^heldFinal:(.*)$/m)?.[1] ?? '').trim();
const isFinal = (slug) => finalNote(readFileSync(join(DIR, `${slug}.md`), 'utf8')) !== '';

// 게이트는 어떤 사유는 따옴표로 적고(heldReason: ''closed'') 어떤 사유는 맨몸으로 적는다.
// 벗기지 않으면 CHECKERS 조회 키가 따옴표째 들어가 아무 항목과도 맞지 않고,
// 검사기가 있는 사유가 영영 "재검사할 도구가 없음" 으로 읽힌다(2026-09-10).
const unquote = (s) => String(s).trim().replace(/^['"]|['"]$/g, '').trim();
const reasonsOf = (raw) => (raw.match(/^heldReason:\s*(.+)$/m)?.[1] ?? '').split('+').map(unquote).filter(Boolean);

// Quarantined posts the hours audit flags. Photo quarantines are NOT touched —
// they belong to the photo patrol, which has the API keys this script does not.
const flagged = run('node scripts/audit-hours-claims.mjs --drafts')
  .split('\n')
  .map((l) => l.match(/^HOURS-CONTRADICTION:\s*(\S+)\.md/)?.[1])
  .filter(Boolean)
  .filter((slug) => /^draft:\s*true/m.test(readFileSync(join(DIR, `${slug}.md`), 'utf8')))
  .filter((slug) => !isFinal(slug));

// Every other held draft — one the hours audit does not flag. It needs no
// rewrite, only a re-check of the reasons the gate recorded: the loop below
// releases it if every one of them clears, and holds it otherwise. Without
// this branch an hours hold that healed by another route stayed held forever
// with nothing wrong (nice-parc-ph-nix, 2026-08-08).
//
// 2026-09-03: it used to require 'hours' among the reasons, so the
// wrong-region checker registered in CHECKERS could never run — a post held
// for wrong-region ALONE never entered `before` at all. Every one of the 14
// posts in quarantine that day was held for a non-hours reason, and this
// script answered "수리할 격리 글 없음" to all of them: the same "no way back
// out" the file was written to end, reopened for the newer reasons. Reasons
// with no checker (photo, content, duplicate…) still stay held — that is the
// fail-closed rule, not a reason to keep them out of the loop.
const healed = readdirSync(DIR)
  .filter((f) => f.endsWith('.md'))
  .map((f) => f.replace(/\.md$/, ''))
  .filter((slug) => !flagged.includes(slug))
  .filter((slug) => {
    const raw = readFileSync(join(DIR, `${slug}.md`), 'utf8');
    return /^draft:\s*true/m.test(raw) && reasonsOf(raw).length > 0 && finalNote(raw) === '';
  });

const finalHeld = readdirSync(DIR)
  .filter((f) => f.endsWith('.md'))
  .map((f) => f.replace(/\.md$/, ''))
  .map((slug) => [slug, finalNote(readFileSync(join(DIR, `${slug}.md`), 'utf8'))])
  .filter(([, note]) => note !== '');
// The decision itself lives in each file's heldFinal line, and it does not
// change: printing all eleven of them in full every night buried the two or
// three lines that were actually about tonight. The names are enough to look
// one up; a NEW decision is called out, because that one is news.
if (finalHeld.length) {
  const today = new Date().toISOString().slice(0, 10);
  const fresh = finalHeld.filter(([, note]) => note.includes(today));
  console.log(`영구 격리 ${finalHeld.length}편 (재시도 안 함, 사유는 각 글의 heldFinal): ` +
    finalHeld.map(([slug]) => slug).join(', '));
  for (const [slug, note] of fresh) console.log(`  · 오늘 결정: ${slug} — ${note}`);
}

const before = [...flagged, ...healed];
if (!before.length) { console.log('수리할 격리 글 없음'); process.exit(0); }
console.log(`격리 글 ${before.length}편 수리 시도: ${before.join(', ')}` +
  (healed.length ? ` (영업시간 수리 없이 사유 재검사만 필요: ${healed.join(', ')})` : ''));

// An hours fix that already failed on this exact file is not retried until the
// file changes (its body, its hours, anything). Two posts failed the same
// Claude rewrite twice a day from 10-02 — publish and backfill each paid for
// it, and each time "수리 후에도 영업시간 모순 남음" (cost review, 2026-10-05).
const HOURS_MEMO = 'data/hours-fix-failed.json';
const hoursMemo = (() => { try { return JSON.parse(readFileSync(HOURS_MEMO, 'utf8')); } catch { return {}; } })();
const fileHash = (slug) => createHash('sha1').update(readFileSync(join(DIR, `${slug}.md`), 'utf8')).digest('hex').slice(0, 16);
// A remembered failure also expires: the model may do better next month, and
// a memo must never become a permanent hold (Codex, 10-05).
const MEMO_DAYS = 14;
const memoHit = (s) => {
  const m = hoursMemo[s];
  const fresh = (Date.now() - Date.parse(m?.at ?? '')) / 86_400_000 < MEMO_DAYS;
  return !!m?.hash && m.hash === fileHash(s) && fresh;
};
const toFix = flagged.filter((s) => !memoHit(s));
if (flagged.length > toFix.length) console.log(`영업시간 수리 생략 ${flagged.length - toFix.length}편 — 같은 내용으로 이미 실패함(${HOURS_MEMO})`);
const fixOut = toFix.length ? run(`node scripts/fix-hours-claims.mjs --drafts --only=${toFix.join(',')}`) : '';
// Only a rewrite the model produced and the auditor refused is worth
// remembering. Out of credit, a 529 or a dropped connection leaves the file
// unchanged too, and memoising that skipped the post after the API came back
// (Codex, 10-05). Nor is one the fixer had no turn left for ("not attempted",
// 12-24). The fixer prints "✗ <file>: <reason>" for every one of them.
const transient = new Set([...fixOut.matchAll(/^\s*✗ ([^:\s]+?)(?:\.md)?: (.*)$/gm)]
  .filter((m) => /not attempted|credit|rate.?limit|overloaded|\b(?:429|5\d\d)\b|ECONN|ETIMEDOUT|fetch failed|network|timed? ?out|socket|APIError|Connection/i.test(m[2]))
  .map((m) => m[1]));

// Re-check each recorded reason once, lazily. A result is {still: Set} or
// {crashed: true}; a crash clears nobody.
const verdicts = new Map();
const recheck = (reason) => {
  if (verdicts.has(reason)) return verdicts.get(reason);
  const c = CHECKERS[reason];
  let v;
  if (!c) v = { noChecker: true };
  else {
    const r = runChecked(c.cmd);
    const still = new Set(r.out.split('\n').map((l) => l.match(c.pick)?.[1]).filter(Boolean));
    // A non-zero exit that named nobody is a death, not a clean bill of health.
    v = r.failed && !still.size ? { crashed: true } : { still };
  }
  verdicts.set(reason, v);
  return v;
};

const repaired = [];
const elsewhere = [];
const waiting = []; // 평점이 오르기를 기다리는 정상 보류 — 아래 루프의 주석 참조
// 고친 결함은 발행 허가가 아니다. 같은 장소를 다룬 글이 이미 공개 중이면 이 글을
// 되살리는 순간 한 가게에 두 페이지가 된다 — 2026-09-22 에 네 편이 그 한 걸음
// 앞에 서 있었다. 발행 게이트가 쓰는 두 열쇠(place.id, 제목+지역)를 그대로 쓴다.
const LIVE_TWINS = liveTwinIndex(DIR);
const twinned = [];
for (const slug of before) {
  const p = join(DIR, `${slug}.md`);
  const raw = readFileSync(p, 'utf8');
  const liveTwin = liveTwinOf(slug, readFrontmatter(raw), LIVE_TWINS);
  if (liveTwin) {
    twinned.push(`${slug} — ${liveTwin}`);
    console.log(`  ✗ ${slug} — 같은 장소의 글 ${liveTwin} 이 이미 공개 중, 격리 유지`);
    continue;
  }
  // A post the hours audit flagged but that carries no marker (legacy hold)
  // is judged on hours alone, as before.
  const reasons = reasonsOf(raw);
  const toClear = reasons.length ? reasons : ['hours'];
  // 다른 순찰 담당이면 여기서 손대지 않는다 — 실패가 아니다.
  const ownedBy = toClear.map((r) => OWNED_ELSEWHERE.get(r)).find(Boolean);
  if (ownedBy) { elsewhere.push(`${slug} — ${ownedBy}`); continue; }
  let blocked = null;
  // A rating hold is not a defect this patrol can fix — the post came down
  // because Google's rating fell below FLOOR, and it comes back when that
  // rating climbs to RECOVER, nothing else. Reporting it as "✗ 결함이 여전함"
  // every night (2026-09-23: three posts, daily) read as a failing patrol when
  // the hold was doing exactly its job. It is waiting on the world, so it is
  // listed apart and left out of the "could act on" count — but only when it
  // is the ONLY thing still wrong: a post that is below the floor AND has a
  // real defect is a real ✗, so every reason is checked, not just the first.
  let waitsOnRating = false;
  for (const reason of toClear) {
    const v = recheck(reason);
    if (v.noChecker) { blocked = `${reason} 사유는 초안을 재검사할 도구가 없음`; break; }
    if (v.crashed) { blocked = `${reason} 검사기가 결과 없이 죽음 — 통과로 치지 않음`; break; }
    if (!v.still.has(slug)) continue;
    if (isRatingHold(reason)) { waitsOnRating = true; continue; }
    blocked = reason === 'hours' ? '수리 후에도 영업시간 모순 남음' : `${reason} 결함이 여전함`;
    break;
  }
  if (blocked) { console.log(`  ✗ ${slug} — ${blocked}, 격리 유지`); continue; }
  if (waitsOnRating) {
    const r = readFrontmatter(raw)?.place?.rating;
    waiting.push(`${slug} — 평점 ${r ?? '?'}`);
    continue;
  }
  // 공용 편집기를 쓴다. 예전 정규식은 본문 코드예제의 `draft: true`를 대신 고쳤고
  // `heldReason : x`(콜론 앞 공백)을 못 봤다 — 둘 다 보류된 글을 잘못 되살리는 자리였다.
  let next;
  try {
    next = editFrontmatter(raw, { draft: false, heldReason: DELETE });
  } catch (err) {
    console.log(`  ✗ ${slug} — 프론트매터를 안전하게 고치지 못함(${err.message}), 격리 유지`);
    continue;
  }
  writeFileSync(p, next);
  noteLive(LIVE_TWINS, slug, readFrontmatter(next)); // 이제 공개 — 다음 초안이 봐야 한다
  repaired.push(slug);
  console.log(`  ✓ ${slug} — 수리 완료(${toClear.join('+')} 전부 통과), 재발행`);
}

// Remember an hours fix that did not take, keyed to the file as it now is.
{
  const still = verdicts.get('hours')?.still;
  let memoChanged = false;
  for (const s of flagged) {
    const failedNow = still ? still.has(s) : !repaired.includes(s);
    if (transient.has(s) || (memoHit(s) && !toFix.includes(s))) continue; // not judged this run, or still remembered
    if (failedNow && toFix.includes(s) && existsSync(join(DIR, `${s}.md`))) { hoursMemo[s] = { hash: fileHash(s), at: new Date().toISOString() }; memoChanged = true; }
    else if (hoursMemo[s]) { delete hoursMemo[s]; memoChanged = true; }
  }
  if (memoChanged) writeFileSync(HOURS_MEMO, JSON.stringify(hoursMemo, null, 1) + '\n');
}

// Only a post whose English the hours fixer REWROTE needs its four
// translations redone. A post released because its recorded reason re-checked
// clean has the same prose as its translations — forcing them cost four Opus
// calls a day on the Tan Teng Niah loop (cost review, 2026-10-05).
const rewritten = repaired.filter((s) => flagged.includes(s));
if (rewritten.length) {
  // The English prose changed; the four translations must follow or the fixed
  // sentence ships in one language and the wrong one in four.
  const targets = rewritten.flatMap((s) => ['ko', 'ja', 'es', 'zh'].map((l) => `${l}/${s}`)).join(',');
  run(`node scripts/translate-posts.mjs --force --only=${targets}`);
  console.log(`번역 4개 언어 갱신: ${rewritten.length}편`);
}

if (twinned.length) {
  console.log(`
같은 장소의 글이 이미 공개 중이라 격리를 유지한 ${twinned.length}편 — 어느 쪽을 남길지는 편집 판단이다:`);
  for (const t of twinned) console.log(`  · ${t}`);
}

if (elsewhere.length) {
  console.log(`\n다른 순찰이 맡은 ${elsewhere.length}편 — 이 순찰이 할 일은 없다:`);
  for (const e of elsewhere) console.log(`  · ${e}`);
}
if (waiting.length) {
  console.log(`\n평점 미달로 내려둔 ${waiting.length}편 — 결함이 아니라 정상 보류다. 구글 평점이 ${RECOVER.toFixed(1)} 이상으로 오르면 이 순찰이 자동으로 되올린다(기준 ${FLOOR.toFixed(1)}):`);
  for (const w of waiting) console.log(`  · ${w}`);
}
console.log(`\nREPAIRED ${repaired.length} of ${before.length - elsewhere.length - waiting.length} held post(s) this patrol could act on.`);
