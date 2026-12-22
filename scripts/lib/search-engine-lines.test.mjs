import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { searchEngineLines } from './search-engine-lines.mjs';
const row = (s, n) => ({ dimensions: [s], metrics: [n] });

test('search engines are compared with the week before; other sources are left out', () => {
  const out = searchEngineLines([row('Bing', 300), row('Sogou', 50), row('Direct / None', 900), row('Threads', 20), row('yahoo.co.jp', 4), row('Yahoo!', 6)], [row('Bing', 310), row('Google', 12)]);
  assert.deepEqual(out, ['  • 빙 300명 (지난주 310명)', '  • 소구(중국) 50명 (지난주 0명)', '  • 야후 10명 (지난주 0명)', '  • 구글 0명 (지난주 12명)']);
  assert.deepEqual(searchEngineLines([], []), []);
});
test('the daily report asks for it on Mondays and prints it', () => {
  const src = readFileSync(new URL('../analytics-report.mjs', import.meta.url), 'utf8');
  assert.match(src, /searchLines = searchEngineLines\(/);
  assert.match(src, /검색엔진별 방문자/);
});
