// TEMPORARY (branch only, never merged): print Bing Webmaster data for an inflow review.
import fs from 'node:fs';
const key = process.env.BING_API_KEY;
const site = 'https://wanderatlasguides.com';
const call = async (m, extra = '') => {
  const r = await fetch(`https://ssl.bing.com/webmaster/api.svc/json/${m}?siteUrl=${encodeURIComponent(site)}&apikey=${encodeURIComponent(key)}${extra}`);
  if (!r.ok) throw new Error(`${m} ${r.status}`);
  return (await r.json()).d ?? [];
};
const d = (s) => { const m = String(s).match(/\d{10,}/); return m ? new Date(+m[0]) : null; };
const HAN = /[一-鿿]/, KANA = /[぀-ヿ]/, HANGUL = /[가-힯]/;
const lang = (q) => KANA.test(q) ? 'ja' : HANGUL.test(q) ? 'ko' : HAN.test(q) ? 'zh' : 'latin';
const catCache = new Map();
const cat = (slug) => {
  if (catCache.has(slug)) return catCache.get(slug);
  let c = '?';
  try { const t = fs.readFileSync(`src/content/posts/${slug}.md`, 'utf8'); c = (t.match(/^category:\s*(\S+)/m) || [])[1] || '?';
    const end = (t.match(/^eventEndDate:\s*'?([\d-]+)/m) || [])[1]; if (c === 'event' && end && end < '2026-12-13') c = 'event-past'; } catch { c = 'gone'; }
  catCache.set(slug, c); return c;
};
const pageKind = (url) => {
  const p = url.replace(site, '');
  const m = p.match(/^\/(ko|ja|es|zh)(\/|$)/); const L = m ? m[1] : 'en';
  const rest = m ? p.slice(m[0].length - 1) : p;
  let k = rest.split('/')[1] || 'home';
  if (k === 'posts') { const slug = rest.split('/')[2]; k = 'post:' + cat(slug); }
  return { L, k };
};
const cutoff = Date.now() - 28 * 864e5;
try {
  const daily = await call('GetRankAndTrafficStats');
  const rows = daily.map((r) => [d(r.Date)?.toISOString().slice(0, 10), r.Clicks, r.Impressions]).sort();
  console.log('DAILY(last 35):', JSON.stringify(rows.slice(-35)));
  const wk = {}; for (const [day, c, i] of rows) { const w = day.slice(0, 7); wk[w] ??= [0, 0]; wk[w][0] += c; wk[w][1] += i; }
  console.log('MONTHLY clicks/imp:', JSON.stringify(wk));
} catch (e) { console.log('daily fail', e.message); }
try {
  const q = await call('GetQueryStats');
  const agg = new Map();
  for (const r of q) { const dt = d(r.Date); if (!dt || dt < cutoff) continue; const a = agg.get(r.Query) || { q: r.Query, i: 0, c: 0, pw: 0 }; a.i += r.Impressions; a.c += r.Clicks; a.pw += (r.AvgImpressionPosition ?? 0) * r.Impressions; agg.set(r.Query, a); }
  const all = [...agg.values()].map((a) => ({ ...a, pos: a.i ? +(a.pw / a.i).toFixed(1) : 0, L: lang(a.q) }));
  const dead = all.filter((a) => a.i >= 250 && a.c * 1000 <= a.i);
  const real = all.filter((a) => !dead.includes(a));
  console.log(`QUERIES 28d: total ${all.length}, dead ${dead.length} imp ${dead.reduce((s, a) => s + a.i, 0)}; real imp ${real.reduce((s, a) => s + a.i, 0)} clicks ${real.reduce((s, a) => s + a.c, 0)}`);
  const byL = {}; for (const a of real) { byL[a.L] ??= { n: 0, i: 0, c: 0 }; byL[a.L].n++; byL[a.L].i += a.i; byL[a.L].c += a.c; }
  console.log('REAL by lang:', JSON.stringify(byL));
  const bucket = {}; for (const a of real) { const b = a.pos <= 3 ? '1-3' : a.pos <= 5 ? '4-5' : a.pos <= 10 ? '6-10' : a.pos <= 20 ? '11-20' : '21+'; bucket[b] ??= { n: 0, i: 0, c: 0 }; bucket[b].n++; bucket[b].i += a.i; bucket[b].c += a.c; }
  console.log('REAL by pos:', JSON.stringify(bucket));
  console.log('TOP CLICK QUERIES:'); for (const a of real.sort((x, y) => y.c - x.c).slice(0, 40)) console.log(`  ${a.c}\t${a.i}\t${a.pos}\t${a.L}\t${a.q}`);
  console.log('HIGH-IMP LOW-CTR REAL (imp>=30, ctr<3%):'); for (const a of real.filter((a) => a.i >= 30 && a.c / a.i < 0.03).sort((x, y) => y.i - x.i).slice(0, 40)) console.log(`  ${a.c}\t${a.i}\t${a.pos}\t${a.L}\t${a.q}`);
  console.log('DEAD TOP:'); for (const a of dead.sort((x, y) => y.i - x.i).slice(0, 15)) console.log(`  ${a.c}\t${a.i}\t${a.pos}\t${a.L}\t${a.q}`);
} catch (e) { console.log('query fail', e.message); }
try {
  const p = await call('GetPageStats');
  const agg = new Map();
  for (const r of p) { const dt = d(r.Date); if (!dt || dt < cutoff) continue; const a = agg.get(r.Query) || { u: r.Query, i: 0, c: 0 }; a.i += r.Impressions; a.c += r.Clicks; agg.set(r.Query, a); }
  const pages = [...agg.values()];
  console.log(`PAGES 28d: ${pages.length}, clicks ${pages.reduce((s, a) => s + a.c, 0)}, imp ${pages.reduce((s, a) => s + a.i, 0)}`);
  const g = {}; for (const a of pages) { const { L, k } = pageKind(a.u); const key = `${L}|${k}`; g[key] ??= { n: 0, i: 0, c: 0 }; g[key].n++; g[key].i += a.i; g[key].c += a.c; }
  console.log('BY LANG|KIND (pages, imp, clicks):'); for (const [k, v] of Object.entries(g).sort((x, y) => y[1].c - x[1].c)) console.log(`  ${k}\t${v.n}\t${v.i}\t${v.c}`);
  const byL = {}; for (const a of pages) { const { L } = pageKind(a.u); byL[L] ??= { n: 0, i: 0, c: 0 }; byL[L].n++; byL[L].i += a.i; byL[L].c += a.c; }
  console.log('BY LANG:', JSON.stringify(byL));
  console.log('TOP PAGES by clicks:'); for (const a of pages.sort((x, y) => y.c - x.c).slice(0, 30)) console.log(`  ${a.c}\t${a.i}\t${a.u.replace(site, '')}`);
  const cl = pages.filter((a) => a.c > 0).length; console.log(`pages with >=1 click: ${cl}`);
} catch (e) { console.log('page fail', e.message); }
try {
  const c = await call('GetCrawlStats');
  console.log('CRAWL(last 10):', JSON.stringify(c.slice(-10).map((r) => [d(r.Date)?.toISOString().slice(0, 10), r.CrawledPages, r.InIndex, r.CrawlErrors, r.BlockedByRobotsTxt])));
} catch (e) { console.log('crawl fail', e.message); }
