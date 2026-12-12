#!/usr/bin/env node
// Weekly publish-volume autopilot. Owner decision 2026-12-12: keep every post,
// keep publishing, and let Claude move the daily volume itself, inside the
// $400/month Claude budget. Rules and bounds live in lib/auto-throttle.mjs.
//
// Reads  data/claude-cost.jsonl, data/gsc-page-performance.json, src/content/posts
// Writes data/publish-throttle.json (postsPerRun, eventsPerCountry, autoAdjust)
// Tells  the owner on Telegram, in Korean, when a number moved.
//
// --dry prints the decision and writes nothing.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide, costLast30, recentVisibility, BOUNDS, BUDGET_USD } from './lib/auto-throttle.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry');
const THROTTLE = join(ROOT, 'data', 'publish-throttle.json');

function livePosts() {
  const dir = join(ROOT, 'src', 'content', 'posts');
  const out = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.md')) continue;
    const head = readFileSync(join(dir, f), 'utf8').split('\n---', 2)[0];
    const pub = /^pubDate:\s*["']?([0-9]{4}-[0-9]{2}-[0-9]{2})/m.exec(head)?.[1];
    out.push({ slug: f.slice(0, -3), pubDate: pub || '', draft: /^draft:\s*true\b/m.test(head) });
  }
  return out;
}

const today = new Date().toISOString().slice(0, 10);
const throttle = JSON.parse(readFileSync(THROTTLE, 'utf8'));
const cost30 = costLast30(readFileSync(join(ROOT, 'data', 'claude-cost.jsonl'), 'utf8').split('\n'), today);
const perf = JSON.parse(readFileSync(join(ROOT, 'data', 'gsc-page-performance.json'), 'utf8'));
const vis = recentVisibility(livePosts(), perf.pages || {}, perf.measured || today);

const current = {
  postsPerRun: Number(throttle.postsPerRun),
  eventsPerCountry: Number.isInteger(throttle.eventsPerCountry) ? throttle.eventsPerCountry : 4,
};
const next = decide(current, { cost30, visibility: vis.share });
const run = {
  on: today,
  cost30,
  visibility: vis.share == null ? null : Math.round(vis.share * 1000) / 1000,
  visiblePosts: `${vis.seen}/${vis.pool}`,
  gscMeasured: perf.measured || null,
  postsPerRun: `${current.postsPerRun} -> ${next.postsPerRun}`,
  eventsPerCountry: `${current.eventsPerCountry} -> ${next.eventsPerCountry}`,
  postsWhy: next.postsWhy,
  eventsWhy: next.eventsWhy,
};
console.log(JSON.stringify(run, null, 1));
if (DRY) process.exit(0);

const prev = throttle.autoAdjust || {};
throttle.postsPerRun = next.postsPerRun;
throttle.eventsPerCountry = next.eventsPerCountry;
throttle.autoAdjust = {
  approvedBy: 'owner, 2026-12-12 ("자동 생성도 상황봐서 니가 자동으로 올리도록 해야지" / "이 방식으로 진행")',
  what: 'Weekly (index-coverage.yml). postsPerRun and eventsPerCountry move by at most 1 a week inside the bounds; nothing else in this file is touched. To stop it, delete this autoAdjust block and the step in index-coverage.yml.',
  bounds: BOUNDS,
  budgetUsd: BUDGET_USD,
  lastRun: run,
  history: [run, ...(prev.history || [])].slice(0, 12),
};
writeFileSync(THROTTLE, JSON.stringify(throttle, null, 1) + '\n');

const moved = next.postsPerRun !== current.postsPerRun || next.eventsPerCountry !== current.eventsPerCountry;
if (moved && process.env.TELEGRAM_BOT_TOKEN) {
  const { sendTelegram } = await import('./lib/telegram.mjs');
  const text = [
    '여행 블로그 발행량 자동 조절',
    `하루 글 ${current.postsPerRun} → ${next.postsPerRun}개: ${next.postsWhy}`,
    `나라별 행사 ${current.eventsPerCountry} → ${next.eventsPerCountry}개: ${next.eventsWhy}`,
    `최근 30일 Claude 비용 $${cost30} (한도 $${BUDGET_USD})`,
  ].join('\n');
  try { await sendTelegram(text); } catch (e) { console.error('telegram:', e.message); }
}
