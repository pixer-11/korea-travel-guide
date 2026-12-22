// Monday: visitors by search engine, this week against the one before. The
// report's daily line shows the top five sources, so an engine that grows from
// 38 to 202 visitors a month (Sogou, December 2026) or dies (Google, September)
// was never on it.
const ENGINES = [
  [/^bing$/i, '빙'], [/^google$/i, '구글'], [/^sogou/i, '소구(중국)'], [/^baidu/i, '바이두(중국)'],
  [/^(360|so\.com|haosou)/i, '360(중국)'], [/^yahoo/i, '야후'], [/^naver/i, '네이버'], [/^daum/i, '다음'],
  [/^duckduckgo/i, '덕덕고'], [/^yandex/i, '얀덱스'], [/^ecosia/i, '에코시아'],
  [/^(chatgpt|openai|perplexity|copilot|gemini|claude|doubao|deepseek)/i, 'AI 답변'],
];
const nameOf = (source) => ENGINES.find(([re]) => re.test(String(source ?? '').trim()))?.[1] ?? null;

/** @param {{dimensions: string[], metrics: number[]}[]} now @param {typeof now} before @returns {string[]} */
export function searchEngineLines(now, before) {
  const sum = (rows) => {
    const by = new Map();
    for (const r of rows ?? []) { const n = nameOf(r.dimensions?.[0]); if (n) by.set(n, (by.get(n) ?? 0) + (r.metrics?.[0] ?? 0)); }
    return by;
  };
  const a = sum(now), b = sum(before);
  // An engine that sent readers last week and none this week is the line that matters most.
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((n) => ({ n, a: a.get(n) ?? 0, b: b.get(n) ?? 0 }))
    .sort((x, y) => y.a - x.a || y.b - x.b)
    .map(({ n, a: x, b: y }) => `  • ${n} ${x}명 (지난주 ${y}명)`);
}
