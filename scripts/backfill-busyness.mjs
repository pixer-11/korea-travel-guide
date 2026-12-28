// Crowd forecasts (BestTime.app) for guides that have none. New guides ask from generate.mjs the
// minute they are written; this asks again, two weeks on and then every three months
// (scripts/lib/busyness-backlog.mjs says why), and runs every day in publish.yml. Honest data
// only: a place BestTime has nothing for gets nothing, and an answer about another place is not
// used.
//
//   node scripts/backfill-busyness.mjs                    # today's places; asks nothing
//   node scripts/backfill-busyness.mjs --apply            # asks, and writes what comes back
//   node scripts/backfill-busyness.mjs --only=a,b --apply # these guides, whenever they were asked,
//                                                         # their words having been read by somebody
//   node scripts/backfill-busyness.mjs --limit=20         # another number than eight
//
// A forecast costs 2 credits, "nothing for this place" 1, a server error nothing.
import './lib/env.mjs'; // loads .env (BESTTIME_API_KEY) before besttime.mjs reads it
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFrontmatter } from './lib/frontmatter-edit.mjs';
import { busynessReport, fetchBusyness, isAnswer, lastMiss } from './lib/besttime.mjs';
import { contradicted, ledgerText, pickBacklog, withBusyness, shutNow } from './lib/busyness-backlog.mjs';

const DIR = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const LEDGER = fileURLToPath(new URL('../data/busyness-asked.json', import.meta.url));
const APPLY = process.argv.includes('--apply');
const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = option('only')?.split(',').map((s) => s.trim()).filter(Boolean);
const perDay = option('limit') ? Number(option('limit')) : undefined;
const today = new Date().toISOString().slice(0, 10);

/** @type {import('./lib/busyness-backlog.mjs').Asked} */
const asked = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : {};
const day = (v) => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 10);
const guides = [];
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.md'))) {
  const d = readFrontmatter(readFileSync(join(DIR, f), 'utf8'));
  if (!d || d.eventStartDate || d.category === 'event') continue; // an occasion has no weekly rhythm
  const p = d.place ?? {};
  guides.push({
    slug: f.slice(0, -3), pubDate: day(d.pubDate), reviews: p.userRatingsTotal ?? 0, place: p,
    updated: p.busyness ? day(p.busyness.updated) || day(d.pubDate) : null,
    askable: !d.draft && Boolean(p.name && p.address) && !shutNow(p),
  });
}

const list = only
  ? guides.filter((g) => only.includes(g.slug) && g.askable && !g.updated)
  : pickBacklog(guides, asked, { today, perDay });
const waiting = guides.filter((g) => g.askable && !g.updated && !asked[g.slug]).length;
console.log(`Crowd forecasts, second question: ${list.length} place(s) today, ${waiting} without an answer yet.`);

const got = [], none = [], kept = [], failed = [];

/** Into the guide, or into the ledger where the guide says otherwise: it has been paid for. */
function put(slug, forecast, since) {
  const file = join(DIR, `${slug}.md`);
  const raw = readFileSync(file, 'utf8');
  let says = only ? [] : contradicted(raw, forecast);
  if (!says.length) {
    try {
      writeFileSync(file, withBusyness(raw, forecast, since));
      delete asked[slug];
      got.push(slug);
      return;
    } catch (e) { says = [`not written: ${e.message}`]; }
  }
  asked[slug] = { day: since, forecast, says };
  kept.push(slug);
}

async function ask(g) {
  const before = asked[g.slug];
  if (before && typeof before !== 'string') return put(g.slug, before.forecast, before.day); // named by --only
  const forecast = await fetchBusyness(g.place.name, g.place.address, g.place);
  if (forecast) return put(g.slug, forecast, today);
  // One question at a time: lastMiss() speaks of the last one.
  if (isAnswer(lastMiss())) { asked[g.slug] = today; none.push(g.slug); } else failed.push(`${g.slug} (${lastMiss()})`);
}

if (!APPLY) {
  for (const g of list) console.log(`  ${g.slug} (${g.reviews})`);
} else {
  // The words of a guide may have been corrected since its forecast was kept back.
  for (const [slug, a] of only ? [] : Object.entries(asked)) {
    if (typeof a === 'string') continue;
    const g = guides.find((x) => x.slug === slug);
    if (!g || g.updated) delete asked[slug]; else put(slug, a.forecast, a.day);
  }
  try {
    for (const g of list) {
      // Nobody answering is not the places' fault: the rest wait for tomorrow.
      if (busynessReport().away) break;
      await ask(g);
    }
  } finally {
    writeFileSync(LEDGER, ledgerText(asked));
  }
  console.log(`  ✓ ${got.length} with a forecast: ${got.join(', ') || '—'}`);
  console.log(`  – ${none.length} nothing for this place: ${none.join(', ') || '—'}`);
  const fresh = kept.filter((slug) => asked[slug].day === today);
  for (const slug of fresh) console.log(`  ⏸ ${slug} says otherwise itself, forecast kept in data/busyness-asked.json: ${asked[slug].says[0].slice(0, 200)}`);
  if (kept.length > fresh.length) console.log(`  ⏸ ${kept.length - fresh.length} kept from other days, until their words are corrected`);
  if (failed.length) console.log(`  ⚠ ${failed.length} not answered, asked again another day: ${failed.join(', ')}`);
  const report = busynessReport();
  if (report.asked) console.log(`📊 busy-times, second question: ${report.line}`);
  // A service that is away needs nobody's hand: the same places are asked tomorrow.
  if (report.lockedOut) console.log('⚠️  BUSYTIMES-BLOCKED: the second questions went without an answer.');
}
