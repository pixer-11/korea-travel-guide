// Ask gov.uk, once a night, which of our places the UK warns against as a whole, and
// rewrite data/travel-alerts.json when that changed. Free: gov.uk's content API is open.
//
//   node scripts/refresh-travel-alerts.mjs          writes the file when something changed
//   DRY=1 node scripts/refresh-travel-alerts.mjs    only says what it would write
//
// A page that does not answer keeps the entry it had: silence is not an all-clear. When
// more than a third of them do not answer, nothing is written and the run exits 1.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sendTelegram } from './lib/telegram.mjs';
import { adviceSlug, mergeAlerts, readAdvice, toKoreanPlace } from './lib/travel-alerts.mjs';

const FILE = 'data/travel-alerts.json';

export async function run({ dry = Boolean(process.env.DRY), fetchImpl = fetch } = {}) {
  const countries = JSON.parse(readFileSync('data/countries.json', 'utf8')).countries.map((c) => c.name);
  const asked = countries.filter(adviceSlug);
  const before = JSON.parse(readFileSync(FILE, 'utf8'));

  const answers = new Map();
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < asked.length) {
      const name = asked[i++];
      try {
        const res = await fetchImpl(`https://www.gov.uk/api/content/foreign-travel-advice/${adviceSlug(name)}`, {
          headers: { 'user-agent': 'page-check/1.0 (travel advice status)' },
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        answers.set(name, readAdvice(await res.json()));
      } catch (e) {
        console.log(`::warning::${name}: no answer from gov.uk (${e.message}) — keeps what it had`);
      }
    }
  }));

  const silent = asked.length - answers.size;
  if (!asked.length || silent > asked.length / 3) {
    console.error(`gov.uk answered for ${answers.size} of ${asked.length} places — nothing written.`);
    return 1;
  }

  const { alerts, started, ended, changed } = mergeAlerts(before.alerts, answers);
  console.log(`Travel warnings: ${Object.keys(alerts).length} whole place(s) · ${started.length} new · ${ended.length} lifted · ${answers.size}/${asked.length} answered`);
  if (!changed) return 0;
  if (dry) { console.log(JSON.stringify(alerts, null, 2)); return 0; }
  writeFileSync(FILE, JSON.stringify({ ...before, alerts }, null, 2) + '\n');

  if (started.length || ended.length) {
    const lines = [
      '🧭 여행 경보가 바뀌었습니다 (영국 정부 기준)',
      ...started.map((n) => `• ${toKoreanPlace(n)}: ${alerts[n].level === 'all' ? '모든 여행 금지 권고' : '꼭 필요한 여행만'} — 이 나라의 모든 쪽 맨 위에 알림이 붙고, 홈 추천에서 빠집니다`),
      ...ended.map((n) => `• ${toKoreanPlace(n)}: 전역 경보가 풀렸습니다 — 알림이 내려갑니다`),
      '나라 안내 쪽의 안전 문단은 사람이 한 번 확인하세요.',
    ];
    await sendTelegram(lines.join('\n'), { disable_web_page_preview: true }).catch((e) => console.log(`::warning::telegram: ${e.message}`));
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await run();
