// places-budget 회귀 테스트.
//
// 이 배분이 조용히 틀어지면 폐업 감지가 다시 굶는다 — 2026-08-05 기준으로
// 536편 중 535편이 한 번도 재검사되지 않은 상태였고, 원인은 앞선 작업들이
// 하루치 100회를 다 써버린 것이었다. 그래서 "몫", "남은 것 물려주기", "바닥나면
// 0" 세 가지를 고정한다.
//
//   node scripts/lib/places-budget.test.mjs
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// 원장 파일 경로가 모듈에 고정돼 있으므로, 임시 저장소를 만들어 그 안에서 돌린다.
function inSandbox(script) {
  const dir = mkdtempSync(join(tmpdir(), 'placesbudget-'));
  try {
    mkdirSync(join(dir, 'data'), { recursive: true });
    mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
    // fileURLToPath, not pathname surgery. Stripping a leading slash turns
    // Windows' "/C:/…" into a usable "C:/…" and Linux's "/home/…" into a broken
    // "home/…" — so this passed locally and failed in CI with ENOENT on every
    // case (2026-08-06).
    const src = fileURLToPath(new URL('./places-budget.mjs', import.meta.url));
    writeFileSync(join(dir, 'scripts', 'lib', 'places-budget.mjs'), readFileSync(src, 'utf8'));
    writeFileSync(join(dir, 'run.mjs'), script);
    return execFileSync(process.execPath, ['run.mjs'], { cwd: dir, encoding: 'utf8' }).trim();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// 기대값을 숫자로 못 박으면 배분을 조정할 때마다 테스트가 깨진다 — 그건 결함이
// 아니라 조정이다. 2026-09-10 스로틀 판정으로 25/10/50/15 → 40/25/20/15 로 바뀌면서
// 세 건이 깨졌다. 검사할 것은 숫자가 아니라 **불변식**이다: 각 작업은 자기 몫으로
// 시작하고, 몫은 정적이며, 검색 주머니는 따로 센다.
const { SHARES, SEARCH_SHARES } = await import('./places-budget.mjs');

const cases = [];
const t = (name, script, expect) => cases.push([name, script, expect]);

t('각 작업은 자기 몫으로 시작한다', `
import { claim } from './scripts/lib/places-budget.mjs';
const p = await claim('publish'), r = await claim('refresh');
console.log(p.allowance + ',' + r.allowance);
`, `${SHARES.publish},${SHARES.refresh}`);

t('몫은 정적이다 — 앞 작업이 아껴도 남의 몫이 늘지 않는다 (이월은 미구현, 2026-08-28 재배분으로 대응)', `
import { claim, record } from './scripts/lib/places-budget.mjs';
await record('publish', 5);            // 25 중 5만 사용
const r = await claim('refresh');       // 자기 몫 50, 남은 총량 95 → 50
console.log(r.allowance + ',' + r.spentToday);
`, `${SHARES.refresh},5`);

t('하루 총량이 바닥나면 0을 준다', `
import { claim, record } from './scripts/lib/places-budget.mjs';
await record('publish', 100);
const r = await claim('refresh');
console.log(r.allowance + ',' + r.remainingToday);
`, '0,0');

t('한 작업이 자기 몫을 다 쓰면 더 받지 못한다', `
import { claim, record } from './scripts/lib/places-budget.mjs';
await record('refresh', 50);
const r = await claim('refresh');
console.log(String(r.allowance));
`, '0');

t('0회를 받았을 때 내가 다 쓴 것인지 남이 쓴 것인지 구분된다', `
import { claim, record } from './scripts/lib/places-budget.mjs';
await record('publish', 100);
const others = await claim('refresh');
await record('refresh', 35);
const own = await claim('refresh');
console.log(others.allowance + ',' + others.mine + ',' + own.allowance + ',' + own.mine);
`, '0,0,0,35');

t('몫 합계가 하루 한도와 같다', `
import { SHARES, DAILY_CAP } from './scripts/lib/places-budget.mjs';
console.log(String(Object.values(SHARES).reduce((a, b) => a + b, 0) === DAILY_CAP));
`, 'true');

// 2026-08-23: 텍스트 검색도 하루 ~100회에서 429가 났다. Details 장부와 같은
// 규칙의 두 번째 주머니 — 발행이 다 쓰면 대량발행이 첫 검색부터 거절당하던 것.
t('검색 주머니는 Details 장부와 따로 센다', `
import { claim, claimSearch, recordSearch, record } from './scripts/lib/places-budget.mjs';
await record('publish', 20);            // Details 20 사용
const s = await claimSearch('publish'); // 검색은 아직 0 사용 → 자기 몫 55
const d = await claim('publish');       // Details 몫 25-20 = 5
console.log(s.allowance + ',' + s.spentToday + ',' + d.allowance);
`, `${SEARCH_SHARES.publish},0,${SHARES.publish - 20}`);

t('발행이 검색 몫을 다 써도 대량발행 몫은 남는다', `
import { claimSearch, recordSearch } from './scripts/lib/places-budget.mjs';
await recordSearch('publish', 55);
const f = await claimSearch('fill');
const p = await claimSearch('publish');
console.log(f.allowance + ',' + p.allowance);
`, '35,0');

t('검색 총량이 바닥나면 0', `
import { claimSearch, recordSearch } from './scripts/lib/places-budget.mjs';
await recordSearch('publish', 100);
const f = await claimSearch('fill');
console.log(f.allowance + ',' + f.remainingToday);
`, '0,0');

t('검색 몫 합계가 검색 한도와 같다', `
import { SEARCH_SHARES, SEARCH_DAILY_CAP } from './scripts/lib/places-budget.mjs';
console.log(String(Object.values(SEARCH_SHARES).reduce((a, b) => a + b, 0) === SEARCH_DAILY_CAP));
`, 'true');

t('모르는 작업 이름은 거부한다', `
import { claim } from './scripts/lib/places-budget.mjs';
try { await claim('nope'); console.log('accepted'); } catch { console.log('rejected'); }
`, 'rejected');

let fail = 0;
t('대량발행이 발행의 남은 검색 몫을 물려받는다 (2026-09-10)', `
import { claimSearch, recordSearch } from './scripts/lib/places-budget.mjs';
await recordSearch('publish', 26);      // 발행이 55 중 26 사용 → 29 남김
const f = await claimSearch('fill');    // 자기 몫 35 + 물려받은 29
console.log(f.allowance + ',' + f.inherited);
`, '64,29');

t('🛑 아직 안 쓴 몫만 물려받는다 — 남의 몫을 빼앗지 않는다', `
import { claimSearch, recordSearch } from './scripts/lib/places-budget.mjs';
await recordSearch('publish', 55);      // 발행이 자기 몫을 다 씀
const f = await claimSearch('fill');
console.log(f.allowance + ',' + f.inherited);
`, '35,0');

t('🛑 이월이 하루 총량을 넘기지 않는다', `
import { claimSearch, recordSearch } from './scripts/lib/places-budget.mjs';
await recordSearch('publish', 1);       // 54 남김
await recordSearch('other', 95);        // 하루 총량 거의 소진
const f = await claimSearch('fill');
console.log(f.allowance);
`, '4');

// 2026-11-01 서머타임이 끝나자 구글의 하루가 17:00 KST 에 바뀌어, 밤의 대량발행이
// 그 태평양 날짜의 발행보다 먼저 돌게 됐다. 아직 안 돈 발행의 55회를 물려받아
// 'fill 몫 90회'가 찍혔다(11-04~07). 큐가 차면 다음 발행에 10회만 남는다.
t('🛑 아직 안 돈 작업의 몫은 물려받지 못한다 (겨울: 대량발행이 먼저 도는 날)', `
import { claimSearch } from './scripts/lib/places-budget.mjs';
const f = await claimSearch('fill');    // 오늘 발행 기록 없음
console.log(f.allowance + ',' + f.inherited);
`, `${SEARCH_SHARES.fill},0`);

t('겨울 순서여도 뒤에 오는 발행은 자기 몫을 그대로 받는다', `
import { claimSearch, recordSearch } from './scripts/lib/places-budget.mjs';
await claimSearch('fill');
await recordSearch('fill', 35);         // 대량발행이 자기 몫을 다 씀
const p = await claimSearch('publish');
console.log(p.allowance + ',' + p.remainingToday);
`, `${SEARCH_SHARES.publish},65`);

// 날짜를 넘겨야 재현되므로 시계만 바꿔 끼운다. 나머지는 실제 모듈 그대로다.
const CLOCK = `
let NOW = Date.parse('2026-11-03T07:37:29Z');
const Real = Date;
globalThis.Date = class extends Real {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
};
const at = (iso) => { NOW = Real.parse(iso); };
`;

t('🛑 자정을 넘겨 끝난 실행은 다음 날의 발행 기록이 아니다 (11-02 실측)', CLOCK + `
const { claimSearch, recordSearch } = await import('./scripts/lib/places-budget.mjs');
await claimSearch('publish');           // 11-02 태평양 날짜에 청구
at('2026-11-03T08:01:29Z');             // 자정(08:00Z)을 넘겨 기록
await recordSearch('publish', 23);
const f = await claimSearch('fill');
const p = await claimSearch('publish');
console.log(f.allowance + ',' + f.inherited + ',' + p.allowance + ',' + p.spentToday);
`, `${SEARCH_SHARES.fill},0,${SEARCH_SHARES.publish},23`);

t('같은 날 안에 끝난 실행은 그대로 그 작업의 기록이다', CLOCK + `
const { claimSearch, recordSearch } = await import('./scripts/lib/places-budget.mjs');
await claimSearch('publish');
at('2026-11-03T07:59:31Z');             // 경계 29초 전 (11-06 실측)
await recordSearch('publish', 26);
const f = await claimSearch('fill');
console.log(f.allowance + ',' + f.inherited);
`, `${SEARCH_SHARES.fill + SEARCH_SHARES.publish - 26},${SEARCH_SHARES.publish - 26}`);

for (const [name, script, expect] of cases) {
  let got;
  try { got = inSandbox(script); } catch (e) { got = `threw: ${String(e.message).split('\n')[0]}`; }
  const ok = got === expect;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(expect)}`}`);
  if (!ok) fail++;
}
console.log(`\n${cases.length - fail}/${cases.length} passed`);
process.exit(fail ? 1 : 0);
