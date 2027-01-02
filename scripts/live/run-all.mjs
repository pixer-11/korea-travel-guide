// Runs every live check in this folder against one base URL, one after the
// other, and says which failed (2026-10-01, owner: "검증할 때마다 오류가 새로
// 생기잖아" — the checks written by hand for each redesign now run twice a day
// from live-checks.yml instead of only on the day they were written).
//
//   node scripts/live/run-all.mjs [base]        (default: the live site)
//   LIVE_ONLY=home-day node scripts/live/run-all.mjs   only the checks whose file name matches
//     (the workflow's "only" field: a fault that shows on the Linux runner alone, in two
//     minutes instead of thirty)
//
// Writes, for the workflow's Telegram step:
//   $LIVE_OUT/summary.txt — one line per check, ✓/✗, and every ✗ line it printed;
//   $LIVE_OUT/warn.txt    — WARN lines (country data gaps): reported, never failing.
// Exit code 1 when any check failed twice (lib/second-look.mjs). No AI, no paid API: a headless browser
// with the analytics endpoints blocked (lib.mjs).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withSecondLook } from '../lib/second-look.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.argv[2] || process.env.LIVE_BASE || 'https://wanderatlasguides.com';
const OUT = process.env.LIVE_OUT || path.join(os.tmpdir(), 'wa-live');
fs.mkdirSync(OUT, { recursive: true });

// Cheapest first, so a dead site fails fast; the sweeps last.
const CHECKS = [
  ['analytics-silence.mjs', '검사가 방문자 통계에 안 잡히는지'],
  ['country-coverage.mjs', '나라별 허브 데이터(경고만)'],
  ['travel-alert.mjs', '여행 경보가 걸린 나라의 모든 쪽에 경보 줄이 있고 홈 추천에서 빠진다×5개 언어'],
  ['ads-code.mjs', '광고 코드가 읽는 화면에는 있고 도구·목록·약관에는 없다, ads.txt 가 우리 번호를 댄다'],
  ['header-nav.mjs', '상단 메뉴'],
  ['home-v3.mjs', '홈 v3(사진 벽·3갈래 선택기·연휴·나라 사진)×5개 언어'],
  ['home-wall-click.mjs', '홈 사진 벽 클릭이 겨냥한 글을 연다'],
  ['home-day.mjs', '홈 하루 그림·이번 달·일정 지도·나라 목록·에디터 사진(PC·폰, 링크 전부)×5개 언어'],
  ['regressions-2026-10-01.mjs', '10-01 회귀 묶음'],
  ['audit-2026-10-05.mjs', '10-05 전수검증 회귀(깨진 글자·헤더·별칭 허브·분석·팝업·제목·가입 Origin)'],
  ['audit-2026-12-22.mjs', '12-22 점검 회귀(예약 버튼 아이콘·끝난 행사 접기·언제 갈까 폭·중국 지도 링크·구독 칸·홈 달 선택)'],
  ['events-now.mjs', '이벤트 진행 중'],
  ['hubs-checklist-itinerary.mjs', '허브·체크리스트·일정'],
  ['my-trip.mjs', '내 여행'],
  ['essentials-topics.mjs', '필수정보 주제 6종'],
  ['topics-mobile.mjs', '주제 페이지 모바일'],
  ['redesigns-2026-10-02.mjs', '10-01/02 개편 페이지 8종×5개 언어'],
  ['mobile-sweep.mjs', '페이지 종류 35개×5개 언어 휴대폰 넘침·12px 미만 글자·얇은 터치 영역'],
  ['phone-fit.mjs', '흔한 휴대폰 폭(360·390px)과 PC(1100px) 카드 잘림·칸 넘침·사진 출처 잘림·월별 막대×5개 언어'],
  ['contrast.mjs', '글자 대비 AA(일정·eSIM·소개·행사·홈 등 19쪽 × 라이트·다크)'],
  ['wtg-photos.mjs', '언제 갈까 첫 화면(나라 사진, 달을 누르면 좋은 곳이 위로, 되돌리기, 주소의 달, 360px)×5개 언어'],
  ['station-climate.mjs', '글·나라·도시 페이지의 날씨가 그 도시 관측소 값이다(남의 도시 값·빈 자리 표시·옛 출처 없음)×5개 언어'],
  ['city-map.mjs', '도시 페이지 지도(그림·번호 핀·목록 짝·출처·넘침, 날마다 다른 도시)×5개 언어'],
  ['phone-photo.mjs', '폰용 대표 사진(표본 40장 파일·폰은 작은 것·작은 것이 막혀도 큰 사진) 글·도시·나라·필수정보'],
  ['outside-photos-blocked.mjs', '바깥 사진이 막힌 독자(중국)에게 빈 상자가 안 남는다: 본문 사진·지도, 거절·무응답·우리 사본 없음 세 가지'],
  ['route-map.mjs', '일정 하루 동선 지도(그림·번호·화살표·여유 일정·넘침, 날마다 다른 일정)×5개 언어'],
  ['affiliate-surfaces.mjs', '제휴 링크 위치(짐보관·명소·호주)'],
  ['esim-pages.mjs', 'eSIM 나라 페이지(추천기·내 폰 확인·체크리스트·SubID)×5개 언어'],
  ['flights-page.mjs', '항공권 페이지(목적지 칩·월별 띠·기본 출발지·가격 미표기)×5개 언어'],
  ['essentials-hub.mjs', '필수정보 허브'],
  ['checklist.mjs', '체크리스트'],
  ['crowd-wording.mjs', '혼잡 데이터는 「예측」 — 실측·실시간·Live 금지어 0건, 그래프에 받은 날짜×5개 언어'],
  ['guide-crowd.mjs', '장소 글의 혼잡 그림(사람 수=예측, 요일 표시, 누르기·화살표, 360px)×5개 언어, 날마다 다른 글'],
  ['guide-side.mjs', '글 옆 칸(예약 카드·차례가 온전히, 핀이 읽는 단락에, 낮은 노트북 창)과 없는 주소 화면×5개 언어'],
  ['line-breaks.mjs', '중국어·일본어 제목이 낱말 가운데서 끊기지 않고, 낱말 꼬리표가 어디서도 글자를 감추지 않는다'],
  ['heading-font.mjs', '한·중·일 제목 글꼴이 그 쪽에 쓰인 글자를 다 담고 파일 하나(150KB 아래)로 온다'],
  ['cjk-quotes.mjs', '중국어·한국어 따옴표 여닫이(”光之雨”·“빛의 비(…)“ 아닌 “…”)'],
  ['cjk-clock.mjs', '한·중·일 시각 표기(본문 9am 아닌 上午9点·午前9時·오전 9시, 상자 띄어쓰기 없음)'],
  ['essentials-countries.mjs', '나라별 필수정보 전수'],
  ['events-pages.mjs', '이벤트 페이지 전수'],
  ['itineraries.mjs', '일정 페이지 전수'],
];
const TIMEOUT = 20 * 60_000;
const ONLY = process.env.LIVE_ONLY?.trim();
const TODO = ONLY ? CHECKS.filter(([file]) => new RegExp(ONLY).test(file)) : CHECKS;
if (!TODO.length) { console.error(`✗ LIVE_ONLY=${ONLY} matches no check: nothing was looked at`); process.exit(1); }

function run(file) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [path.join(DIR, file), BASE], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; process.stdout.write(d); });
    child.stderr.on('data', (d) => { out += d; process.stderr.write(d); });
    const timer = setTimeout(() => { out += `\n✗ timed out after ${TIMEOUT / 60_000} min`; child.kill('SIGKILL'); }, TIMEOUT);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, out, secs: Math.round((Date.now() - t0) / 1000) }); });
  });
}

const summary = [];
const warns = [];
let failed = 0;
const results = await withSecondLook(TODO, ([file, label], again) => {
  console.log(`\n### ${file} (${label})${again ? ' — once more' : ''}`);
  return run(file);
});
for (const [check, r] of results) {
  const [file, label] = check;
  const bad = r.code !== 0;
  if (bad) failed++;
  if (r.again && !bad) console.log(`::warning::${file} failed once and passed on the second look`);
  summary.push(`${bad ? '✗' : '✓'} ${label} (${r.secs}s${r.again && !bad ? ', 한 번 실패한 뒤 다시 보니 통과' : ''})`);
  if (bad) {
    // The check's own failure lines; a crash prints none, so keep its last lines.
    const lines = r.out.split('\n').filter((l) => /✗|FAIL|Error|problems [1-9]/.test(l)).slice(0, 8);
    const tail = lines.length ? lines : r.out.trim().split('\n').slice(-4);
    for (const l of tail) summary.push(`   ${l.trim().slice(0, 220)}`);
  }
  for (const l of r.out.split('\n')) if (l.startsWith('WARN ')) warns.push(l.slice(5).trim());
}

const head = `${TODO.length - failed}/${TODO.length} 통과 · ${BASE}${ONLY ? ` · ${ONLY} 만` : ''}`;
console.log(`\n${head}\n${summary.join('\n')}`);
fs.writeFileSync(path.join(OUT, 'summary.txt'), `${head}\n${summary.join('\n')}\n`);
fs.writeFileSync(path.join(OUT, 'warn.txt'), warns.join('\n'));
if (failed) process.exitCode = 1;
