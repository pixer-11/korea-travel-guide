// Live check (2026-12-29, owner: "애드센스 확인해보고, 오류 없는지 다 잘 고쳐봐"):
// the ad code is where ads may stand and nowhere else, and ads.txt names us.
//
// Nothing on the site shows when the loader goes missing: the pages look the
// same and only the income stops. The other way round, a tool or an index page
// that loads it gives Auto ads room between its fields and its answer, on
// screens Google's policy excludes. Which page carries it is decided in one
// place, src/lib/ads.mjs, and this holds the built pages to that rule.
// Fetch only: no browser, no JS, so nothing reaches the analytics or Google.
//
// Run: node scripts/live/ads-code.mjs [base]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BASE, ROOT, verdict, deployLag } from './lib.mjs';
import { adsAllowedOn, adsenseClient, adsTxtLines } from '../../src/lib/ads.mjs';

const ads = JSON.parse(readFileSync(path.join(ROOT, 'data', 'ads.json'), 'utf8'));
const client = adsenseClient(ads);

const PAGES = [
  '', 'ko/', 'posts/paris-eiffel-tower/', 'ja/posts/paris-eiffel-tower/', 'regions/tokyo/', 'ko/regions/tokyo/things-to-do/',
  'destinations/japan/', 'essentials/japan/', 'itinerary/bali-3-days/', 'events/', 'zh/tools/when-to-go/japan/april/', 'day-trips/tokyo/',
  'tools/esim/', 'ko/tools/esim/japan/', 'tools/best-time/', 'tools/whats-closed/', 'es/tools/when-to-go/', 'flights/',
  'destinations/', 'ja/regions/', 'essentials/', 'itinerary/', 'continents/asia/', 'privacy/', 'my-trip/',
];

const get = (p) => fetch(`${BASE}/${p}${p.endsWith('.txt') ? '' : `?v=${Date.now()}`}`, { headers: { 'user-agent': 'Mozilla/5.0 (WanderAtlas live check)' }, redirect: 'manual' });
const { lag } = await deployLag();
const say = (line, bad) => (bad && lag ? console.log(`WARN ${line.replace(/^✗ /, '')} (배포 전)`) : verdict(line, bad));

const txt = await get('ads.txt');
const have = txt.status === 200 ? (await txt.text()).split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
const missing = adsTxtLines(ads).filter((l) => !have.includes(l));
if (client) say(missing.length ? `✗ /ads.txt ${txt.status} — 빠진 줄: ${missing.join(' / ')}` : '✓ /ads.txt', missing.length > 0);

let read = 0;
await Promise.all(PAGES.map(async (p) => {
  const r = await get(p);
  if (r.status !== 200) { console.log(`- /${p} ${r.status} (건너뜀)`); return; }
  const html = await r.text();
  read++;
  const loads = html.includes('pagead/js/adsbygoogle.js');
  const ours = Boolean(client) && html.includes(`adsbygoogle.js?client=${client}`);
  const want = Boolean(client) && adsAllowedOn(`/${p}`);
  const bad = want ? !ours : loads;
  say(`${bad ? '✗' : '✓'} /${p}${bad ? (want ? ' 광고 코드가 없다' : ' 광고 코드가 있으면 안 되는 화면이다') : ''}`, bad);
}));
// Nothing read is not a pass (scripts/audit-checkers.mjs contract).
if (read < PAGES.length / 2) verdict(`✗ ${PAGES.length}쪽 가운데 ${read}쪽만 읽었다 — 통과가 아니다`, true);
