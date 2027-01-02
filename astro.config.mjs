// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { readFileSync, readdirSync, writeFileSync, statSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { isRecurringEvent } from './src/lib/eventRecurrence.mjs';
import { groupUrls, newestLastmod, renderSitemap, renderIndex } from './src/lib/sitemap-split.mjs';
import { hubPathsFor, dayTripHubDates } from './src/lib/hub-lastmod.mjs';
import { computeDayTrips } from './src/lib/dayTrips.mjs';
import { parseSourceFile } from './scripts/lib/src-hash.mjs';
import { mergeRedirectRules } from './src/lib/redirect-rules.mjs';
import { REGION_ALIAS } from './src/lib/region-alias.mjs';
import { adsTxtLines } from './src/lib/ads.mjs';
import { MONTHS, monthSlug, eligibleCountries, whenToGo } from './src/lib/when-to-go.mjs';
import { isIndexableMonthPage, monthPageSignals } from './src/lib/thin-page-policy.mjs';
// Region URLs switched from raw `region.toLowerCase()` (spaces left as %20 on 32
// of 125 pages, e.g. /regions/abu%20dhabi/) to a proper slug; regionRedirects()
// below emits the 301s from the old encoded paths. This was a hand-copied body
// told by comment to stay identical to src/lib/slug.ts. Three such copies
// existed and one had quietly drifted (src/lib/hub-lastmod.mjs), which sent
// three regions' sitemap lastmod to a URL no route builds. One definition now:
// src/lib/slug.ts (the routes) and src/lib/hub-lastmod.mjs (the sitemap's hub
// dates) call this same function.
import { slugify as regionSlug } from './scripts/lib/slugify.mjs';


// IMPORTANT: change this to your real domain before deploying.
// It is used for canonical URLs, sitemap, and Open Graph tags.
const SITE = process.env.SITE_URL || 'https://wanderatlasguides.com';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Build a pathname → last-modified date map from content frontmatter, so the
// sitemap can advertise REAL freshness (updatedDate ?? pubDate ?? lastReviewed).
// Only pages with a genuine content date get a <lastmod>; hubs/index pages are
// left blank on purpose rather than stamped with the daily build time, which
// would look manipulative to search engines and dilute the freshness signal.
function contentLastmod() {
  const map = new Map();
  /** @param {string} dir @param {(slug: string) => string} toPath */
  const grab = (dir, toPath) => {
    let files = [];
    try { files = readdirSync(dir); } catch { return; }
    for (const f of files) {
      if (!f.endsWith('.md')) continue;
      let fm = '';
      try { fm = readFileSync(join(dir, f), 'utf8').split('---')[1] || ''; } catch { continue; }
      /** @param {string} k */
      const pick = (k) => new RegExp(`(?:^|\\n)${k}:\\s*['"]?(\\d{4}-\\d{2}-\\d{2})`).exec(fm)?.[1];
      // The newest of the dates a file carries, not the first one found: a post
      // whose Places facts were re-checked in August and whose in-body photo was
      // added in November last changed in November. galleryAddedOn is stamped
      // by backfill-gallery.mjs (2026-10-28) so a real content addition reaches
      // the sitemap without pretending the facts were re-checked that day.
      const date = [pick('updatedDate'), pick('pubDate'), pick('lastReviewed'), pick('galleryAddedOn')]
        .filter(Boolean).sort().at(-1);
      if (date) map.set(toPath(f.replace(/\.md$/, '')), date);
    }
  };
  // Post + essentials routes both use the filename slug as the URL segment
  // (posts: params.slug = post.id; essentials: params.country = entry.id).
  grab(join(__dirname, 'src/content/posts'), (/** @type {string} */ slug) => `/posts/${slug}`);
  grab(join(__dirname, 'src/content/essentials'), (/** @type {string} */ slug) => `/essentials/${slug}`);
  // The six topic hubs share that namespace — /essentials/visa, /essentials/money
  // — but live in a different collection, so they were the only /essentials/
  // URLs the sitemap submitted with no date. They now carry lastReviewed too.
  grab(join(__dirname, 'src/content/essentials-topics'), (/** @type {string} */ slug) => `/essentials/${slug}`);
  return map;
}

// Slugs the site itself marks noindex, so the sitemap never contradicts the page.
// Past events go noindex and drop out of every listing the moment their end date
// passes, but were still being submitted — Search Console flags each one.
// The page's own rule (PostArticle.astro) exempts RECURRING events: an annual
// festival keeps its page indexed after this year's edition ends. This filter
// did not know that and dropped them anyway — indexable pages we never
// submitted (found 2026-08-06). Both sides now read isRecurringEvent.
// ONE "today" for the whole build (2026-10-03). The sitemap's noindex list is
// computed when this file loads; the event pages decide their own noindex
// while rendering, minutes later; the feed audit runs after both. A build that
// crossed 00:00 UTC (09:00 KST) put two events that ended on 10-02 in the
// sitemap (still "today") while their pages said noindex (already "past").
// Fixed here, read by src/lib/eventStatus.ts, and written to dist/build-day.txt
// for scripts/audit-feed-noindex.mjs.
process.env.WA_BUILD_DAY ||= new Date().toISOString().slice(0, 10);
export const BUILD_DAY = process.env.WA_BUILD_DAY;

function noindexSlugs() {
  const out = new Set();
  const today = BUILD_DAY;
  try {
    const dir = join(__dirname, 'src/content/posts');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.md')) continue;
      const raw = readFileSync(join(dir, f), 'utf8');
      const fm = raw.slice(4, raw.indexOf(String.fromCharCode(10) + '---', 3));
      /** @param {string} k */
      const val = (k) => {
        const line = fm.split(String.fromCharCode(10)).find((l) => l.trimStart().startsWith(k + ':'));
        return line ? line.trimStart().slice(k.length + 1).trim().replace(/^["']|["']$/g, '') : '';
      };
      if (val('category') !== 'event') continue;
      // Same resolver the page uses, so the two can't disagree: the stored
      // eventRecurring when the discovery search answered, the title heuristic
      // otherwise. `val` returns strings, hence the explicit parse.
      const stored = val('eventRecurring');
      if (isRecurringEvent({
        category: 'event',
        title: val('title'),
        ...(stored === 'true' || stored === 'false' ? { eventRecurring: stored === 'true' } : {}),
      })) continue;
      const end = (val('eventEndDate') || val('eventStartDate')).slice(0, 10);
      if (end && end < today) out.add('/posts/' + f.replace(/.md$/, ''));
    }
  } catch { /* partial checkout */ }
  return out;
}

// Task 6 (2026-09-01 SEO uniformity plan, task-6-brief.md, decided 2026-08-31):
// 45 of the 240 when-to-go country x month pages have neither a public holiday
// nor an event that month — nothing beyond the climate numbers every other
// month for that country already carries. Those get noindex'd and dropped
// from the sitemap here; WhenToGoPage.astro noindexes the same pages at
// render time using the identical predicate (isIndexableMonthPage /
// monthPageSignals, src/lib/thin-page-policy.mjs) so the sitemap and the page
// can't disagree — this repo already shipped that exact bug once for event
// posts (see the isRecurringEvent comment on noindexSlugs() above).
//
// whenToGoPages() (src/lib/when-to-go-paths.mjs) cannot be called from here:
// it imports `astro:content`, a virtual module that only exists inside an
// Astro build, not in this plain-Node config file. So this calls the pure
// function it wraps, whenToGo() (src/lib/when-to-go.mjs), directly, feeding
// it the same three JSON files and a hand-built posts DTO — the same
// frontmatter-scanning convention noindexSlugs() above uses, since a config
// file has no collection to read from either.
//
// Getting the SLUG list wrong here — pages/countries this predicate should
// cover but silently skips — has less blast radius than getting it wrong in
// the route: at worst a page that should be noindexed still gets submitted
// (caught by the reversibility check below), whereas noindexSlugs() drifting
// would submit and hide the same set of URLs inconsistently across the two
// files. Kept as its own function, reversible to zero by deleting the one
// line that folds its result into NOINDEX_SLUGS below.
export function thinMonthPageSlugs() {
  const out = new Set();
  try {
    const countryFacts = JSON.parse(readFileSync(join(__dirname, 'data/country-facts.json'), 'utf8'));
    const eventsData = JSON.parse(readFileSync(join(__dirname, 'data/events.json'), 'utf8'));
    const countriesData = JSON.parse(readFileSync(join(__dirname, 'data/countries.json'), 'utf8'));
    const slugOf = new Map(countriesData.countries.map((/** @type {{name: string, slug: string}} */ c) => [c.name, c.slug]));

    // Same frontmatter-scanning convention as noindexSlugs() above (a config
    // file has no `astro:content` collection to read from), but the DTO shape
    // whenToGo() needs: category/draft/country, the title, the event's dates and
    // eventRecurring. Not answered stays undefined, as the page reads it: the title
    // then decides (lib/eventRecurrence).
    /** @type {{ data: { category: string, title: string, draft: boolean, country: string | undefined, eventStartDate: string | undefined, eventEndDate: string | undefined, eventRecurring?: boolean } }[]} */
    const posts = [];
    const dir = join(__dirname, 'src/content/posts');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.md')) continue;
      const raw = readFileSync(join(dir, f), 'utf8');
      const fm = raw.slice(4, raw.indexOf(String.fromCharCode(10) + '---', 3));
      /** @param {string} k */
      const val = (k) => {
        const line = fm.split(String.fromCharCode(10)).find((l) => l.trimStart().startsWith(k + ':'));
        return line ? line.trimStart().slice(k.length + 1).trim().replace(/^["']|["']$/g, '') : '';
      };
      const stored = val('eventRecurring');
      posts.push({
        data: {
          category: val('category'),
          title: val('title'),
          draft: val('draft') === 'true',
          country: val('country') || undefined,
          eventStartDate: val('eventStartDate') || undefined,
          eventEndDate: val('eventEndDate') || undefined,
          ...(stored === 'true' || stored === 'false' ? { eventRecurring: stored === 'true' } : {}),
        },
      });
    }

    for (const country of eligibleCountries(countryFacts)) {
      const countrySlug = slugOf.get(country);
      if (!countrySlug) continue;
      for (const month of MONTHS) {
        // whenToGo()'s `posts` default (`= []`) makes TS infer its parameter
        // type as `never[]` for any caller with no JSDoc override — the same
        // reason when-to-go-paths.mjs (its only other caller) has no
        // `// @ts-check`. This file does, so the options object is cast
        // rather than reshaping the shared pure function's inferred type for
        // every caller.
        const data = whenToGo(country, month, /** @type {any} */ ({ countryFacts, events: eventsData, posts, now: Date.parse(`${BUILD_DAY}T12:00:00Z`) }));
        if (!data) continue;
        if (!isIndexableMonthPage(monthPageSignals(data))) {
          out.add(`/tools/when-to-go/${countrySlug}/${monthSlug(month)}`);
        }
      }
    }
  } catch { /* partial checkout */ }
  return out;
}

// A city hub whose every live guide is an ended one-off is a page of links to
// noindexed pages (12-01: 5 of 20 sampled such hubs, e.g. Ahmedabad, Dallas,
// Newark, Arlington). It stays built — those guides link to it — but it is
// not submitted, and RegionHub.astro marks the same hubs noindex with the same
// rule (every live post isNoindexedPost), so the sitemap and the page agree.
/** @param {Set<string>} noindexPosts */
function noindexHubs(noindexPosts) {
  const tally = new Map(); // region -> [live, noindexed]
  try {
    const dir = join(__dirname, 'src/content/posts');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.md')) continue;
      const raw = readFileSync(join(dir, f), 'utf8');
      const fm = raw.slice(4, raw.indexOf(String.fromCharCode(10) + '---', 3)).split(String.fromCharCode(10));
      /** @param {string} k */
      const val = (k) => { const l = fm.find((x) => x.startsWith(k + ':')); return l ? l.slice(k.length + 1).trim().replace(/^["']|["']$/g, '') : ''; };
      if (val('draft') === 'true') continue;
      const region = val('region');
      if (!region) continue;
      const t = tally.get(region) || [0, 0];
      t[0]++;
      if (noindexPosts.has('/posts/' + f.replace(/.md$/, ''))) t[1]++;
      tally.set(region, t);
    }
  } catch { /* partial checkout */ }
  return new Set([...tally].filter(([, [live, off]]) => live > 0 && live === off).map(([r]) => '/regions/' + regionSlug(r) + '/'));
}
const NOINDEX_SLUGS = new Set([...noindexSlugs(), ...thinMonthPageSlugs()]);
const NOINDEX_HUBS = noindexHubs(NOINDEX_SLUGS);

const LASTMOD = contentLastmod();

// Freshness for pages that aren't a file: region, country, continent, roundup,
// events and when-to-go hubs. Each takes the newest date among the posts it
// covers, which is what "when did this page last change" actually means for a
// listing.
function hubLastmod() {
  const map = new Map();
  /** @param {string} path @param {string | undefined} date */
  const bump = (path, date) => {
    if (!date) return;
    const prev = map.get(path);
    if (!prev || date > prev) map.set(path, date);
  };
  try {
    const dir = join(__dirname, 'src/content/posts');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.md')) continue;
      const raw = readFileSync(join(dir, f), 'utf8');
      const fm = raw.slice(4, raw.indexOf(String.fromCharCode(10) + "---", 3));
      if (/^draft:\s*true/m.test(fm)) continue;
      /** @param {string} k */
      const val = (k) => {
        const line = fm.split('\n').find((l) => l.trimStart().startsWith(k + ':'));
        if (!line) return '';
        return line.trimStart().slice(k.length + 1).trim().replace(/^["']|["']$/g, '');
      };
      const date = (val('updatedDate') || val('pubDate') || '').slice(0, 10);
      if (!date) continue;
      for (const path of hubPathsFor({
        region: val('region'),
        country: val('country'),
        category: val('category'),
        eventStartDate: val('eventStartDate'),
        eventEndDate: val('eventEndDate'),
      })) bump(path, date);
    }
  } catch { /* a partial checkout just means no hub dates */ }

  // Day-trip hubs need the geography, not the post. /day-trips/kyoto/ renders
  // guides from Nara and Osaka and none of Kyoto's own, so no per-post rule can
  // reach it — all 27 of them were in the sitemap dateless in five languages.
  // This pass parses the frontmatter properly (the line reader above cannot see
  // place.lat/lng, which is nested) and hands the real graph the same shape the
  // route does, so the hubs and their post slices are identical to the built
  // pages. pubDate is coerced to a Date because the collection schema does the
  // same, and computeDayTrips orders neighbour cards by String(pubDate) —
  // feeding raw strings would pick a different six than the page shows.
  try {
    const dir = join(__dirname, 'src/content/posts');
    const dto = [];
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.md')) continue;
      const raw = readFileSync(join(dir, f), 'utf8');
      const parsed = parseSourceFile(raw);
      if (!parsed || parsed.fm.draft === true) continue;
      const fm = parsed.fm;
      // js-yaml gives a string for a quoted date and a Date for a bare one, and
      // the corpus has both. String(Date) is "Sun Jul 26 2026…", not a date.
      const stamped = fm.updatedDate ?? fm.pubDate;
      const lastmod = stamped instanceof Date
        ? stamped.toISOString().slice(0, 10)
        : String(stamped ?? '').slice(0, 10);
      dto.push({
        id: f.replace(/\.md$/, ''),
        data: {
          region: fm.region,
          country: fm.country,
          category: fm.category,
          place: fm.place,
          pubDate: fm.pubDate ? new Date(fm.pubDate) : undefined,
          lastmod: /^\d{4}-\d{2}-\d{2}$/.test(lastmod) ? lastmod : undefined,
        },
      });
    }
    for (const [path, date] of dayTripHubDates(dto, computeDayTrips)) bump(path, date);
  } catch { /* a partial checkout just means no day-trip dates */ }

  return map;
}
const HUB_LASTMOD = hubLastmod();

// Region NAME normalizations: an old region spelling 301s to the canonical city
// so an indexed URL keeps its equity.
//
// Module scope, not inside regionRedirects(), because the SITEMAP needs it too.
// The region route builds a page for every raw region string it finds, so each
// alias source got both a built page AND a 301 over it — and the sitemap, which
// could not see this map from in there, submitted all of them. A live HEAD
// census of the sitemap on 2026-08-07 returned 6,125 × 200 and exactly 10 × 301:
// new-york-city and pasay-city, in five languages each.
/** @type {Record<string, string>} */
// The alias table lives in src/lib/region-alias.mjs: the publish gate retags
// new posts with it, so the build and the gate can never disagree.
export { REGION_ALIAS };

export function regionRedirects() {
  const dir = join(__dirname, 'src/content/posts');
  let files = [];
  try { files = readdirSync(dir); } catch { return []; }
  const regions = new Set();
  // Region hubs are built from LIVE posts only. A redirect may only point at a
  // region that still has one — Gardena's single post was quarantined, its hub
  // was therefore never built, and the "rescue" 301 delivered visitors to a
  // 404 in five languages.
  const liveRegions = new Set();
  const drafts = []; // quarantined posts — temporarily unpublished, not deleted
  for (const f of files) {
    if (!f.endsWith('.md')) continue;
    let fm = '';
    try { fm = readFileSync(join(dir, f), 'utf8').split('---')[1] || ''; } catch { continue; }
    // Capture the whole line, then strip wrapping quotes. The old character
    // class [^'"\n] stopped at the FIRST quote of any kind, so `region: Xi'an`
    // was read as "Xi" — the live hub check then couldn't see Xi'an existed,
    // and a quarantined Xian post fell back to the homepage instead of its hub.
    const m = /(?:^|\n)region:\s*(.+)/.exec(fm);
    const r = m?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (r && !r.includes('/')) regions.add(r);
    if (/(?:^|\n)draft:\s*true/.test(fm)) drafts.push({ slug: f.replace(/\.md$/, ''), region: r || '' });
    else if (r && !r.includes('/')) liveRegions.add(r);
  }
  const lines = [];
  // Host normalization (www -> apex) deliberately does NOT live here. This
  // project deploys as a WORKER with static assets, and absolute-URL sources in
  // _redirects are a Pages-only feature — the deploy validator refused the file
  // and every build after this line landed failed, freezing the site at the
  // morning's version while the day's fixes piled up unpublished. The www 301
  // belongs in a Cloudflare dashboard Redirect Rule, set once by the owner.
  // Quarantined (draft:true) posts render no page, which would 404 any visitor
  // holding the old link — the user hit exactly that on the Manseok post. Send
  // them to the region hub instead; the moment the post is un-drafted the page
  // is back and this redirect is no longer generated.
  //
  // 302, NOT 301 (2026-08-27). A 301 tells Google the page moved PERMANENTLY, so
  // it drops the original URL and ranks the hub in its place — and the hub never
  // names the venue that earned the ranking, so the ranking does not transfer, it
  // ends. That is the measured cause of the 07-27 collapse (11.8 -> 57.4 average
  // position, never recovered; see scripts/audit-retired-redirects.mjs). But
  // quarantine is TEMPORARY — the repair patrol un-drafts these — so 301 was the
  // wrong verb all along. 302 keeps the visitor rescue and tells Google to hold
  // the original URL, which is exactly what a quarantine means. 120 posts x 5
  // languages were sitting on the permanent verb when this was found.
  // Region NAME normalizations: old region pages 301 to the canonical city so
  // an indexed URL keeps its equity. Defined before the drafts loop because the
  // drafts loop must apply it too — a quarantined Xian post used to redirect to
  // /regions/xian/, a spelling whose hub never existed.
  const alias = REGION_ALIAS;
  /** @param {string} name */
  const canon = (name) => {
    const raw = regionSlug(name);
    return alias[raw] ?? raw;
  };
  // Region hubs are built from LIVE posts only, so a redirect may only point at
  // one that still has a live post: Gardena's single post was quarantined, its
  // hub was therefore never built, and the "rescue" 301 delivered visitors to a
  // 404 in five languages. No live hub → fall back to the homepage, a poor
  // landing but an existing one.
  const liveHubs = new Set([...liveRegions].map(canon));
  // The quarantine rescue no longer lives in _redirects (2026-10-05): five lines
  // per held post reached 1,520 of the file's 2,027 lines, past Cloudflare's
  // 2,000-rule cap, and the build stopped. quarantineRedirectMap() below hands
  // the same slug → hub table to the worker, which applies it on a 404 with
  // the same 302 — no cap, however many posts are held.
  for (const r of regions) {
    const oldEnc = encodeURI(r.toLowerCase()); // what the old href resolved to
    const next = regionSlug(r);
    // The normalized hub only exists while the region has a LIVE post. Le
    // Castellet's one guide went into photo quarantine, its hub stopped being
    // built, and /regions/le%20castellet/ kept 301ing to a page that wasn't
    // there — a redirect chain ending in a 404 (UX audit, 2026-08-13). Same
    // rule as the drafts loop above: no live hub → send the visitor home.
    if (oldEnc !== next) {
      lines.push(`/regions/${oldEnc}/ ${liveHubs.has(canon(r)) ? `/regions/${next}/` : '/'} 301`);
    }
  }
  // Spellings folded into their canonical city on 2026-10-02. Their raw-name
  // URLs (/regions/m%C3%A1laga/ …) were generated above while the spelling had
  // posts; with the posts retagged they would silently drop out.
  for (const [from, to] of [['Málaga', 'malaga'], ['San Sebastián', 'san-sebastian'], ['Ha Long', 'ha-long-bay'], ['Goyang-si', 'goyang'], ['Washington', 'washington-dc']]) {
    const oldEnc = encodeURI(from.toLowerCase());
    // An alias key is already redirected below; a second line for it is a
    // duplicate Cloudflare refuses the whole deploy over.
    if (oldEnc === to || regions.has(from) || oldEnc in alias) continue;
    for (const p of ['', '/ko', '/ja', '/es', '/zh']) lines.push(`${p}/regions/${oldEnc}/ ${p}/regions/${to}/ 301`);
  }
  // The alias lines used to exist only for the English path, so
  // /ko/regions/xian/ (reachable from redirected localized post URLs) 404ed.
  for (const [from, to] of Object.entries(alias)) {
    for (const p of ['', '/ko', '/ja', '/es', '/zh']) lines.push(`${p}/regions/${from}/ ${p}/regions/${to}/ 301`);
  }
  // A PARKED itinerary (draft) renders no page either — Seoul's and Bangkok's
  // 3-day plans went 404 the moment quarantine pulled one of their stops
  // (2026-08-03). Point them at the itinerary index rather than nowhere; the
  // redirect disappears by itself when build-itineraries republishes the plan.
  // 302 for the same reason as the drafts loop above: parking is temporary, and
  // the permanent verb would hand the plan's URL to the index page for good.
  try {
    const itinDir = join(__dirname, 'src/content/itineraries');
    for (const f of readdirSync(itinDir)) {
      if (!f.endsWith('.md')) continue;
      const fm = readFileSync(join(itinDir, f), 'utf8').split('---')[1] || '';
      if (!/(?:^|\n)draft:\s*true/.test(fm)) continue;
      const slug = f.replace(/\.md$/, '');
      for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
        lines.push(`${p}/itinerary/${slug}/ ${p}/itinerary/ 302`);
      }
    }
  } catch { /* no itineraries dir */ }
  // Deleted duplicate event post → its kept twin.
  const twinned = [
    // Monza GP discovered a second time on 08-27 under an F1 phrasing — the
    // anchored duplicate detector is blind to all-stop-word names (the 08-16
    // lesson: 'Italian Grand Prix' anchors to nothing), so the newborn
    // shipped photoless next to the 07-21 original that carries the rescued
    // hero and the ranking history. KEPT: the older, indexed one — the 08-07
    // lesson that 301s do not inherit rankings decides it, overriding the
    // usual newer-wins convention (owner caught the bare twin, 2026-08-28).
    ['monza-italian-grand-prix-f1', 'monza-italian-grand-prix-formula-1'],
    ['multiple-cities-tour-de-france-femmes', 'nice-finish-various-french-stages-tour-de-france-femmes-avec-zwift'],
    // The same MAMAMOO Manila show, discovered twice five days apart under
    // different phrasings — and with contradicting dates (8/8 vs 8/8–10). The
    // owner spotted the pair side by side on the Philippines events hub.
    ['quezon-city-mamamoo-world-tour-manila-stop', 'quezon-city-mamamoo-2026-world-tour'],
    // Nine more of the same disease, found by the sitewide anchored-duplicate
    // sweep the MAMAMOO pair triggered: each event discovered twice days apart
    // under different phrasings. Newer discovery kept in every pair.
    ['alcaniz-motogp-gran-premio-de-aragon', 'alcaniz-motogp-aragon-grand-prix'],
    ['bangkok-f-forever-concert-2026-bangkok', 'nonthaburi-f-forever-1st-world-tour-in-bangkok'],
    ['bhubaneswar-world-athletics-continental-tour-silver-meet', 'bhubaneswar-world-athletics-continental-tour-silver-meet-indian-open'],
    ['dubai-def-leppard-live', 'dubai-def-leppard-live-in-concert'],
    ['goyang-bigbang-20th-anniversary-world-tour-opener', 'goyang-bigbang-2026-2027-world-tour-xx-cosmos-goyang-opening-shows'],
    ['istanbul-eurovolley-women-2026-final-round', 'istanbul-eurovolley-women-2026-final-stage'],
    ['kuala-lumpur-honne-10-year-anniversary-tour', 'kuala-lumpur-honne-10-year-anniversary-world-tour-kuala-lumpur'],
    ['multiple-cities-across-spain-andorra-entry-through-andalusia-finishing-in-granad', 'multiple-cities-la-vuelta-a-espana-2026'],
    ['taipei-official-hige-dandism-asia-tour-2026', 'taipei-official-hige-dandism-asia-tour-2026-taipei'],
    ['venice-venice-international-film-festival-mostra', 'venice-venice-international-film-festival-mostra-del-cinema'],
    // The twelfth pair, five days after the sweep above was supposed to have
    // sealed the class: the same Weeknd nights at Jakarta International
    // Stadium, discovered again on 2026-08-05 as "…World Tour". The detector
    // DID flag it — the publish gate read only the first filename on that
    // line, which is always the older twin and therefore outside the
    // just-published scope, so nothing was held. Gate fixed alongside this.
    // Kept the earlier post here: identical dates, so the "fuller date range"
    // tie-breaker does not apply and the longer-indexed URL wins.
    ['jakarta-the-weeknd-after-hours-til-dawn-world-tour', 'jakarta-the-weeknd-after-hours-til-dawn-tour'],
    // Pairs 13–14, flagged by the 2026-08-07 evening publish report: the same
    // Aaron Kwok KL night and the same Awa Odori festival, re-discovered on
    // 08-05 under longer phrasings. Identical dates in both pairs, so as with
    // the Weeknd pair the fuller-date-range tie-breaker does not apply and the
    // longer-indexed URL (the earlier pubDate) wins.
    ['kuala-lumpur-aaron-kwok-iconic-world-tour-2026-live-in-malaysia', 'kuala-lumpur-aaron-kwok-iconic-world-tour-2026'],
    ['tokushima-tokushima-awa-odori-festival', 'tokushima-tokushima-awa-odori'],
    // Not an event, but the same disease on 2026-09-15: Burj Park written twice
    // under two Google place.ids. The first copy was filed under Dubai Marina and
    // held; refiling it to Downtown Dubai made it the twin of the post generated
    // 16 minutes later. Neither was indexed yet, so the rankings rule does not
    // decide it: KEPT the one with the correct slug and a hero of the park itself
    // (the gone twin showed the tower from Safa Park).
    ['dubai-marina-burj-park', 'downtown-dubai-burj-park'],
    // Three duplicate EVENT drafts, quarantined since August and reported every
    // night as unrepairable: each is the second write-up of a festival or tour
    // date that already has a published guide. The events have ended, so there
    // is nothing left to merge — the losing files are deleted and their URLs
    // point at the twin that kept the coverage (2026-09-16).
    ['jakarta-lalala-fest-2026', 'jakarta-lalala-festival-2026'],
    ['jakarta-the-sounds-project-2026', 'jakarta-the-sounds-project-vol-9'],
    ['kuala-lumpur-f-forever-world-tour-kuala-lumpur', 'kuala-lumpur-f-forever-1st-world-tour'],
    // Not an event either: SAMAA_, a Sangenjaya coffee bar, written twice six
    // days apart. The first copy shipped PLACELESS, so it carried no place.id
    // for the publish de-dupe to see, and the topic key — the layer that is
    // supposed to cover exactly that hole — missed it because Google returned
    // the venue as "Samaa (SAMAA_)" and then as "SAMAA_": the alias repeats the
    // name, and the key sorted tokens without collapsing repeats (fixed in
    // scripts/lib/topic-key.mjs alongside this line). Neither URL is indexed
    // ("Discovered - currently not indexed", both, 09-22), so the rankings rule
    // does not decide it. KEPT the 09-09 copy: its hero shows the restored
    // 70-year-old interior the piece is actually about, no paragraph runs past
    // 70 words, and the quality audit has nothing on it — where the 09-16 copy
    // carries a logged "other-glaring" line ("A short WhatsApp-free spontaneous
    // walk past the door") and a storefront photo with the photographer
    // reflected in the glass. Retiring it clears that defect for free: the kept
    // post needs no body edit, so nothing re-translates.
    ['tokyo-samaa', 'tokyo-samaa-samaa'],
    // Dubai Marina Walk, written twice two days apart — the pair the
    // repeat-collapsing topic key surfaced the moment it landed. Both copies
    // describe the same 7km canal promenade; Google just files it under a
    // second listing, "Marina Walk", whose address is the Marina Mall CAR
    // PARK and whose 116 reviews are the car park's. The retired post wore
    // that listing: its title advertised (4.7★) from a parking entry, it was
    // filed as a hidden-gem, and its own body admits the anchor ("listed as
    // the address anchor for this stretch"). KEPT the 08-11 copy on the real
    // listing — 28,608 reviews, category attraction, the promenade's own
    // address. Neither URL is indexed and neither has had an impression in 30
    // days, so the 08-07 rankings rule has nothing to decide with; the data
    // being right decides it instead.
    ['dubai-marina-marina-walk', 'dubai-marina-dubai-marina-walk'],
    // Eight event pairs found by eye and then by sweep on 2026-12-24. In each the
    // held copy had a fact wrong: the city (the WTA Finals were in Indian Wells,
    // the ATP Finals in Turin), the days (Las Vegas ran November 19-21, Zamna
    // November 20-22, Chinggis Khaan's birthday fell on November 10 by the lunar
    // calendar, the ice festival copy carried 2025's dates) or the name (Hue).
    ['paris-wta-finals', 'indian-wells-wta-finals'],
    ['london-atp-finals', 'turin-nitto-atp-finals'],
    ['las-vegas-f1-las-vegas-grand-prix', 'las-vegas-formula-1-las-vegas-grand-prix'],
    ['austin-f1-united-states-grand-prix', 'austin-formula-1-united-states-grand-prix'],
    ['sharm-el-sheikh-zamna-sharm-el-sheikh-2026', 'sharm-el-sheikh-zamna-south-sinai-khoroum-valley'],
    ['ulaanbaatar-genghis-khan-birthday-commemoration', 'ulaanbaatar-genghis-khan-s-birthday'],
    ['khatgal-blue-pearl-ice-festival', 'khatgal-khovsgol-ice-festival-blue-pearl-ice-festival'],
    ['hue-hong-kong-open-badminton-note-vietnam-international-series', 'hue-felet-vietnam-international-series-2026-badminton'],
    // The four QUARANTINED twins, found the same day by the check that now
    // refuses to release one (scripts/lib/live-twin.mjs). Each was a second
    // write-up of a venue the site already covered, held for an unrelated
    // reason — so only one page rendered and nothing flagged the pair. A
    // patrol clearing the hold would have published the duplicate.
    //
    // Lau Pa Sat: the draft was filed under Sentosa, which is not where the
    // hawker centre is (18 Raffles Quay is Downtown Core). Its twin is indexed.
    ['sentosa-lau-pa-sat', 'singapore-lau-pa-sat'],
    // El Campero: the draft is placeless and titled "El Campero Madrid in
    // Madrid". Neither URL is indexed as a post; the live one wins by being
    // the one with a page.
    ['madrid-el-campero-madrid', 'madrid-el-campero'],
    // House of Tan Yeok Nee, written twice with the tenant businesses spelled
    // out in brackets the second time. Both placeless; the live one wins.
    ['singapore-house-of-tan-yeok-nee-loca-niru-bar-kap-jing-studio', 'singapore-house-of-tan-yeok-nee'],
    // Smith & Wollensky Ginza — the one pair where the LIVE post loses. The
    // quarantined twin is "Submitted and indexed" and ranks at position 1.67;
    // the live one is "URL unknown to Google". Retiring the indexed URL would
    // hand a ranking to a page Google has never seen, which is the 08-07
    // lesson exactly. So the indexed slug survives and keeps its hold: the
    // venue is recorded at 3.9 with a heldFinal saying the 4.0 floor is a fact
    // about the venue, and the ONLY reason it was on the site anyway was this
    // duplicate, published a month later with a refreshed 4.1 that nobody
    // reconciled against the hold. One venue, one URL, and the floor decision
    // is applied instead of quietly bypassed. When the refresh re-reads the
    // rating the page comes back on the URL that already ranks.
    ['tokyo-smith-wollensky-ginza', 'tokyo-smith-wollensky'],
    // Same event published twice (2026-10-05 audit): the anchor-word twin
    // check compared "edc" with "electric", "5sos" with "5 seconds", and missed
    // city aliases (Pasay/Manila, Lombok/Mandalika). Two newer copies carried a
    // wrong date; the older ones are right. The newer twin of each retires.
    ['incheon-electric-daisy-carnival-edc-korea-2026', 'incheon-edc-korea-electric-daisy-carnival'],
    ['goyang-charlie-puth-concert', 'goyang-charlie-puth-seoul-2026'],
    ['pasay-5-seconds-of-summer-everyone-s-a-star-world-tour', 'manila-5sos-everyone-s-a-star-world-tour'],
    ['lombok-motogp-indonesia-pertamina-grand-prix-of-indonesia', 'mandalika-pertamina-grand-prix-of-indonesia-motogp-mandalika'],
    // One marathon under its township and under its county (2026-11-09): the
    // older copy said Nov 7, the race was Nov 8. Neither was indexed yet, so
    // the older URL has no ranking to protect and the right date stays.
    ['tianzhong-taiwan-s-rice-heaven-tianzhong-marathon', 'changhua-tianzhong-marathon-rice-heaven-marathon'],
    // 2026-12-22: same city, first day and last day under two names or two
    // spellings (the twin rule compares those now). Bing, 17 weeks to
    // 18 Dec: the kept page has the clicks (Kuala Lumpur 19 to none, Hong Kong
    // 10 to none, Jakarta 3 to 1); Berlin and Tashkent have no row for either.
    ['kuala-lumpur-malaysia-open-bwf-super-1000', 'kuala-lumpur-2027-malaysia-open-petronas-malaysia-open-badminton'],
    ['tashkent-skriptonit-tashkent-concert', 'tashkent-skryptonite-tashkent-concert'],
    ['berlin-berlin-weihnachtszauber-gendarmenmarkt', 'berlin-gendarmenmarkt-christmas-market-berlin'],
    ['jakarta-babymonsta-2026-27-world-tour-choom-in-jakarta', 'jakarta-babymonster-jakarta-concert'],
    ['hong-kong-hong-kong-tennis-open', 'hong-kong-atp-hong-kong-tennis-open'],
    // One night (Jan 4) of an eleven-night run, and the run (Dec 22 – Jan 9).
    ['milan-max-pezzali-unipol-dome-milan', 'milan-max-pezzali-concert'],
    // The concert was moved from 28 November 2026 to 2 April 2027; the first guide
    // still told it as a night that had happened.
    ['giza-shakira-las-mujeres-ya-no-lloran-world-tour-pyramids-of-giza', 'giza-shakira-las-mujeres-ya-no-lloran-tour-pyramids-of-giza'],
    // One place under two Google listings, so it was written twice (found 24 Dec by
    // comparing coordinates). Lighthouse: Bing has 65 views and a click for the kept
    // address and none for the other, so the kept page took over the corrected text.
    ['byron-bay-cape-byron-lighthouse', 'byron-bay-byron-bay-lighthouse'],
    // No record for either in Google or Bing: the plain address stays.
    ['matamata-hobbitontm-movie-set-tours', 'matamata-hobbiton-movie-set'],
    // Nine more of the same kind (25 Dec): one sight, two listings, two guides. The three
    // that needed it were written again from official sources: palace, tomb, city wall.
    ['beijing-the-palace-museum', 'beijing-forbidden-city'],
    ['konya-mevlana-museum', 'konya-tomb-of-mevlana-rumi'],
    ['xian-ancient-city-wall', 'xi-an-fortifications-of-xi-an'],
    ['lantau-island-big-buddha', 'lantau-island-tian-tan-buddha'],
    ['taipa-taipa-food-street', 'taipa-village-rua-do-cunha'],
    ['central-stone-slab-street', 'central-pottinger-street'],
    ['cusco-vinicunca-rainbow-mountain', 'vinicunca-vinicunca'],
    // The canal down the middle of Königsallee, and a pin inside the Philae complex.
    ['dusseldorf-stadtgraben-konigsallee', 'dusseldorf-konigsallee'],
    ['aswan-temple-of-horus', 'aswan-philae-temple'],
    // Three more (26 Dec), found by asking what a map pin with a bare name really marks:
    // the ruins above Pisac, the rebuilt quarter on Al Seef, the lake park in Taiping.
    ['pisac-pisac', 'pisac-parque-arqueologico-pisac'],
    ['jumeirah-dubai-old-village', 'dubai-dubai-old-city'],
    ['taiping-taiping-lake-garden', 'taiping-taiping-lake-gardens'],
    // Same guide, right address: the car museum is in Konaev, on the road out of Almaty.
    // It was filed under Charyn, a canyon 170 km away (26 Dec, the day it was published).
    ['charyn-retro-museum', 'almaty-tulpar-retro-car-museum'],
    // The Paris nights were cancelled on 2026-12-08 and the ceremony moved to Incheon.
    ['nanterre-d-awards-txt-ateez-p1harmony-k-pop-concert', 'incheon-d-awards-2027'],
    // Six venues that two trend lists had named differently, so each was written twice
    // (27 Dec). No record in Google or Bing for either half: the older address stays.
    ['istanbul-lina-anatolian-kitchen', 'istanbul-lina-anatolian'],
    ['los-angeles-broken-mouth-lee-s-homestyle', 'los-angeles-broken-mouth'],
    ['singapore-milli-sky-dining-bar', 'singapore-milli'],
    ['tashkent-caravan', 'tashkent-restaurant-caravan'],
    ['dubai-nobu-the-link-one-za-abeel', 'dubai-nobu-one-za-abeel'],
    ['istanbul-kinu-cafe', 'istanbul-kinu'],
    // One event told twice under two names, each time with two different dates or
    // acts (31 Dec, found by comparing every pair of upcoming events in one city).
    // No Google record for either half: the guide with the confirmed facts stays.
    ['hong-kong-t-coliseum-live-2027-aaron-kwok-various-cantopop-acts', 'hong-kong-gareth-t-coliseum-live-2027'],
    ['new-taipei-city-taiwan-lantern-festival-new-taipei-pingxi-sky-lantern-festival', 'new-taipei-pingxi-sky-lantern-festival'],
    ['hong-kong-boynextdoor-knock-on-vol-2-tour', 'hong-kong-boynextdoor-knock-on-vol-2-world-tour-in-hong-kong'],
  ];
  // Resolve one hop at build time: when the KEPT twin is itself quarantined,
  // pointing at it produced a 301→301 chain ending wherever the draft rule
  // sent it — for bangkok-f-forever that was the HOMEPAGE (Nonthaburi has no
  // live hub), a context-free landing flagged by the 2026-08-03 live audit.
  // Send the gone twin straight to the kept twin's CURRENT destination; the
  // daily rebuild re-points it at the post automatically when it revives.
  const draftBySlug = new Map(drafts.map((d) => [d.slug, d]));
  for (const [gone, kept] of twinned) {
    const dk = draftBySlug.get(kept);
    for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
      if (dk) {
        // The gone twin still has its own held file, so the worker table already
        // sends it to the hub like every other held post (2026-12-27, the first
        // time the guide that stayed closed after its twin had been merged away).
        if (draftBySlug.has(gone)) continue;
        const reg = canon(dk.region);
        // The kept twin is in quarantine, so this destination is temporary too —
        // 302 for the same reason as the drafts loop (see its note).
        lines.push(`${p}/posts/${gone}/ ${reg && liveHubs.has(reg) ? `${p}/regions/${reg}/` : (p || '/')} 302`);
      } else {
        lines.push(`${p}/posts/${gone}/ ${p}/posts/${kept}/ 301`);
      }
    }
  }
  // Same venue, two posts: the 2026-07-28 geocode backfill gave the older,
  // weakly-titled placeless post the same Google place.id as the newer guide,
  // surfacing a duplicate validate-content had no way to see before. Kept the
  // better-titled one; the retired slug 301s to it in every locale.
  for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
    lines.push(`${p}/posts/gyeongju-donggung-and-wolji/ ${p}/posts/gyeongju-donggung-palace-wolji-pond/ 301`);
  }
  // Comiket 108 twins (2026-08-09): two generator runs wrote the same event
  // under different word orders; the anchor-based duplicate check compared
  // 'comiket' vs 'comic' and stayed quiet. Kept the older post with the
  // CORRECT dates (Aug 15–16 per the Comic Market Committee); the retired one
  // said Aug 14 and wore a 1978 archival hero by the end.
  for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
    lines.push(`${p}/posts/tokyo-comiket-comic-market-108/ ${p}/posts/tokyo-comic-market-108-summer-comiket/ 301`);
  }
  // Lijiang Old Town twins (2026-08-12): the daily publish shipped "Old Town of
  // Lijiang" and the bulk fill shipped "Lijiang Old Town" the same evening —
  // same city, same 4.6★, but Google files the place under two ids, so the
  // place.id de-dupe could not see them and the title de-dupe was only running
  // on posts WITHOUT an id. Kept the older post: it carries the far larger
  // review count (1,441 vs 220), which is the entry Google itself treats as
  // canonical.
  for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
    lines.push(`${p}/posts/lijiang-lijiang-old-town/ ${p}/posts/lijiang-old-town-of-lijiang/ 301`);
  }
  // Kurashiki Bikan and the Ohara Museum (2026-10-12): born in the Okayama
  // pilot run tagged Okayama, though both are in Kurashiki, a separate city
  // 17 km west. Kurashiki became a region; the slugs followed after one day.
  for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
    lines.push(`${p}/posts/okayama-kurashiki-bikan-historical-quarter/ ${p}/posts/kurashiki-kurashiki-bikan-historical-quarter/ 301`);
    lines.push(`${p}/posts/okayama-ohara-museum-of-art/ ${p}/posts/kurashiki-ohara-museum-of-art/ 301`);
    // Mongolian Military Museum (2026-10-21): born tagged Terelj, though it is
    // in Bayanzurkh, eastern Ulaanbaatar; held as wrong-region, never live.
    lines.push(`${p}/posts/terelj-mongolian-military-museum/ ${p}/posts/ulaanbaatar-mongolian-military-museum/ 301`);
  }
  // Chichu Art Museum (2026-10-11): born in the Takamatsu pilot run tagged
  // Takamatsu, though the museum is on Naoshima, a ferry ride away (its own
  // text said so). Naoshima became a region of its own; the slug followed
  // after one day live.
  for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
    lines.push(`${p}/posts/takamatsu-chichu-art-museum/ ${p}/posts/naoshima-chichu-art-museum/ 301`);
  }
  // Chinatown Singapore (2026-09-23): the guide was born tagged Marina Bay and
  // slugged from that tag; the region was corrected to Chinatown and the slug
  // followed. The old URL was never live — the publish gate held it at birth
  // and the patrol released it only after the fix — so this is insurance for
  // the one build in between, not a rescue of indexed traffic.
  for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
    lines.push(`${p}/posts/marina-bay-chinatown-singapore/ ${p}/posts/chinatown-chinatown-singapore/ 301`);
  }
  // Business-card QR target: /card stays printed on physical cards forever, so
  // it must never 404. 302 (not 301) so the destination can be repointed later
  // (e.g. to a newsletter page) without reprinting cards.
  lines.push('/card /?utm_source=business_card&utm_medium=offline&utm_campaign=card2026 302');
  // Instagram bio link (wander_atlas_guides): repointable without editing the bio.
  lines.push('/ig /?utm_source=instagram&utm_medium=social&utm_campaign=bio 302');
  // Retired posts (photo-unfixable venues deleted for regeneration, 2026-07-26):
  // each old URL 301s to its region hub so any indexed link keeps landing well.
  try {
    const retired = JSON.parse(readFileSync(join(__dirname, 'data/retired-posts.json'), 'utf8'));
    for (const r of retired) {
      // Same alias + live-hub rule as the drafts loop above: a retired post
      // whose whole city has since gone dark lands on the homepage, not a 404.
      const reg = canon(r.region || '');
      const ok = reg && liveHubs.has(reg);
      for (const p of ['', '/ko', '/ja', '/es', '/zh']) {
        lines.push(`${p}/posts/${r.slug}/ ${ok ? `${p}/regions/${reg}/` : (p || '/')} 301`);
      }
    }
  } catch { /* no retired list */ }
  return lines.sort();
}

/**
 * Quarantined (draft:true) posts → where their old URL should land:
 * { slug: regionSlug } for a region with a live hub, { slug: '' } for the
 * homepage. The worker (worker/index.mjs) reads it from
 * dist/quarantine-redirects.json and answers a would-be 404 on
 * [/<lang>]/posts/<slug>/ with a 302 there — the rule that used to be five
 * _redirects lines per post (see regionRedirects). 302 for the reason given
 * there: quarantine is temporary, and the URL must keep its ranking.
 */
export function quarantineRedirectMap() {
  const dir = join(__dirname, 'src/content/posts');
  let files = [];
  try { files = readdirSync(dir); } catch { return {}; }
  const liveRegions = new Set();
  const drafts = [];
  for (const f of files) {
    if (!f.endsWith('.md')) continue;
    let fm = '';
    try { fm = readFileSync(join(dir, f), 'utf8').split('---')[1] || ''; } catch { continue; }
    const m = /(?:^|\n)region:\s*(.+)/.exec(fm);
    const r = m?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (/(?:^|\n)draft:\s*true/.test(fm)) drafts.push({ slug: f.replace(/\.md$/, ''), region: r || '' });
    else if (r && !r.includes('/')) liveRegions.add(r);
  }
  /** @param {string} name */
  const canon = (name) => { const raw = regionSlug(name); return REGION_ALIAS[raw] ?? raw; };
  const liveHubs = new Set([...liveRegions].map(canon));
  // A retired twin has its own _redirects rule to the post that stayed. Left in
  // this table as well, the worker answered its slashless URL first and sent it
  // to the hub (five posts, Codex 11-09). Off the table, the slash fix reaches the rule.
  const ruled = new Set(regionRedirects().map((l) => l.split(' ')[0]));
  /** @type {Record<string, string>} */
  const out = {};
  for (const d of drafts) {
    if (ruled.has(`/posts/${d.slug}/`)) continue;
    const reg = canon(d.region);
    out[d.slug] = reg && liveHubs.has(reg) ? reg : '';
  }
  return out;
}
// Custom integration: after the build, append the region 301s to dist/_redirects
// (Cloudflare Workers static-assets honours this file). Runs every build so new
// multi-word regions are covered automatically — no hand-maintained list.
function regionRedirectsIntegration() {
  return {
    name: 'region-redirects',
    hooks: {
      'astro:build:done': (/** @type {{ dir: URL }} */ { dir }) => {
        // The quarantine table for the worker (see quarantineRedirectMap).
        writeFileSync(fileURLToPath(new URL('quarantine-redirects.json', dir)), JSON.stringify(quarantineRedirectMap()));
        const out = fileURLToPath(new URL('_redirects', dir));
        let existing = '';
        try { existing = readFileSync(out, 'utf8').replace(/\s*$/, '') + '\n\n'; } catch { /* none yet */ }
        // Cloudflare rejects the whole deploy over one repeated source path,
        // and only at the upload step (see src/lib/redirect-rules.mjs).
        const merged = mergeRedirectRules(existing, regionRedirects());
        if (merged.conflicts.length) {
          throw new Error(`_redirects: the same path is sent to two places:\n  ${merged.conflicts.join('\n  ')}`);
        }
        const lines = merged.lines;
        if (!lines.length) return;
        writeFileSync(out, existing + '# region slug 301s (auto-generated)\n' + lines.join('\n') + '\n');
        // Cloudflare caps _redirects at 2,000 static rules and SILENTLY IGNORES the
        // overflow — the symptom would be quarantined posts 404ing again with
        // nothing in any log to say why. Quarantine alone writes 5 lines per post
        // (120 posts = 600 lines as of 2026-08-27), so the ceiling is reachable on
        // a bad week, not theoretical. Warn while there is still room to act.
        const rules = (existing + lines.join(String.fromCharCode(10)))
          .split(String.fromCharCode(10))
          .filter((l) => l.trim() && !l.startsWith('#')).length;
        // Past the cap Cloudflare drops the overflow silently, so a build that
        // ships it has already broken quarantined URLs. Fail here instead: a red
        // build is recoverable, a site quietly serving 404s is not.
        if (rules > 2000) {
          throw new Error(
            `_redirects: ${rules} rules exceeds Cloudflare's 2,000 cap. The overflow would be dropped ` +
            `without warning and redirected URLs would 404. Quarantine no longer writes here (the worker ` +
            `handles it); look at retired posts and region aliases, five lines each.`,
          );
        }
        if (rules > 1600) {
          console.warn(`⚠️  _redirects: ${rules}/2000 rules — Cloudflare drops the rest without saying so.`);
          console.warn('   Retired posts and region aliases write 5 lines each; quarantine is served by the worker.');
        }
      },
    },
  };
}

// Custom integration: normalize INTERNAL link hrefs to trailing-slash form in
// the built HTML. Canonicals/sitemap use "/path/" but templates all over the
// codebase write "/path", so every internal click cost a 307/308 redirect hop
// (crawl-budget + latency waste). Fixing it here — instead of in ~30 templates —
// also covers every FUTURE template automatically (regression-proof).
function trailingSlashIntegration() {
  /** @param {string} url */
  const fixUrl = (url) => {
    if (!url.startsWith('/') || url.startsWith('//')) return url; // internal abs paths only
    const hashAt = url.indexOf('#');
    const hash = hashAt === -1 ? '' : url.slice(hashAt);
    let rest = hashAt === -1 ? url : url.slice(0, hashAt);
    const qAt = rest.indexOf('?');
    const query = qAt === -1 ? '' : rest.slice(qAt);
    let path = qAt === -1 ? rest : rest.slice(0, qAt);
    if (path === '' || path.endsWith('/')) return url;
    const last = path.slice(path.lastIndexOf('/') + 1);
    if (last.includes('.')) return url; // real files: .xml .ics .txt .md .jpg …
    return `${path}/${query}${hash}`;
  };
  /** @param {string} dir @param {string[]} out @returns {string[]} */
  const walk = (dir, out = []) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (f.endsWith('.html')) out.push(p);
    }
    return out;
  };
  return {
    name: 'trailing-slash-links',
    hooks: {
      'astro:build:done': (/** @type {{ dir: URL }} */ { dir }) => {
        const root = fileURLToPath(dir);
        let files = 0, links = 0;
        for (const file of walk(root)) {
          const html = readFileSync(file, 'utf8');
          const next = html.replace(/href="(\/[^"]*)"/g, (m, u) => {
            const fixed = fixUrl(u);
            if (fixed !== u) links++;
            return `href="${fixed}"`;
          });
          if (next !== html) { writeFileSync(file, next); files++; }
        }
        console.log(`[trailing-slash-links] normalized ${links} link(s) in ${files} file(s)`);
      },
    },
  };
}

// Custom integration: split the sitemap by language and page type. Search
// Console reports coverage PER SITEMAP, so the single 10,454-URL file could
// only ever say "some of the site is not indexed". Thirty-five files say
// which type and which language — see src/lib/sitemap-split.mjs. Runs after
// @astrojs/sitemap's own build:done hook because it is registered later in
// the integrations array.
function sitemapSplitIntegration() {
  return {
    name: 'sitemap-split',
    hooks: {
      'astro:build:done': (/** @type {{ dir: URL }} */ { dir }) => {
        const root = fileURLToPath(dir);
        // sitemap-0.xml today; -1, -2 … once the 45,000-entry limit is hit.
        const sources = readdirSync(root).filter((f) => f.startsWith('sitemap-') && f.endsWith('.xml') && Number.isInteger(Number(f.slice(8, -4))));
        if (!sources.length) return;
        const groups = new Map();
        for (const src of sources) {
          for (const [key, blocks] of groupUrls(readFileSync(join(root, src), 'utf8'))) {
            groups.set(key, (groups.get(key) ?? []).concat(blocks));
          }
        }
        if (!groups.size) return;
        const files = [];
        let urls = 0;
        for (const [key, blocks] of [...groups.entries()].sort()) {
          const name = `sitemap-${key}.xml`;
          writeFileSync(join(root, name), renderSitemap(blocks));
          files.push({ name, lastmod: newestLastmod(blocks) });
          urls += blocks.length;
        }
        writeFileSync(join(root, 'sitemap-index.xml'), renderIndex(files, SITE));
        console.log(`[sitemap-split] ${urls} URLs into ${files.length} sitemaps`);
      },
    },
  };
}

import rehypeMidCta from './src/lib/rehype-mid-cta.mjs';
import rehypeLocalizeLinks from './src/lib/rehype-localize-links.mjs';
import rehypeElisions from './src/lib/rehype-elisions.mjs';
import rehypeCjkQuotes from './src/lib/rehype-cjk-quotes.mjs';
import remarkCjkEmphasis from './src/lib/remark-cjk-emphasis.mjs';
import remarkBracketNames from './src/lib/remark-bracket-names.mjs';

export default defineConfig({
  site: SITE,
  // A second working copy borrows node_modules through a folder link. The dev server
  // refused the font files behind it (403) and English and Spanish pages were looked at,
  // and measured, in the stand-in fonts (2026-12-26).
  vite: { server: { fs: { allow: [__dirname, realpathSync(join(__dirname, 'node_modules'))] } } },
  markdown: {
    remarkPlugins: [remarkCjkEmphasis, remarkBracketNames],
    rehypePlugins: [rehypeMidCta, rehypeLocalizeLinks, rehypeElisions, rehypeCjkQuotes],
  },
  integrations: [
    sitemap({
      // The embeddable crowd widgets are noindex iframe fragments — listing them
      // told Google "index these" while the page itself says "don't", and wasted
      // crawl budget on 184 non-pages.
      // Anything the page marks noindex must not be submitted, or Search Console
      // reports "Submitted URL marked noindex" for every one. /my-trip is
      // per-visitor, /pinterest-callback is an OAuth landing.
      // Region ALIAS slugs are excluded too. The alias map above emits a 301 for
      // each of them, but the region route still builds a page per raw slug, so
      // /regions/new-york-city/ and /regions/pasay-city/ were being submitted in
      // all five languages while returning 301 — 10 permanent "Page with
      // redirect" rows in Search Console, and 10 built pages nothing can reach
      // (verified live 2026-08-07: a full HEAD census of the sitemap returned
      // 6,125 × 200 and exactly these 10 × 301).
      filter: (page) =>
        !page.includes('/embed/') &&
        !page.includes('/my-trip') &&
        !page.includes('/ignore-me') &&
        !page.includes('/pinterest-callback') &&
        !Object.keys(REGION_ALIAS).some((a) => page.includes(`/regions/${a}/`)) &&
        ![...NOINDEX_SLUGS].some((slug) => page.includes(slug + '/') || page.endsWith(slug)) &&
        ![...NOINDEX_HUBS].some((hub) => page.endsWith(hub)),
      // Advertise per-page freshness. AI search + Google use <lastmod> to decide
      // what to re-crawl and cite; on a daily-rebuilt automated site this is a
      // cheap, honest ranking/citation lever.
      serialize(item) {
        try {
          const path = new URL(item.url).pathname.replace(/\/$/, '');
          // The map is keyed on English paths, so /ko/posts/x never matched it and
          // lastmod covered 481 of 4,721 URLs — 10%. A translation is the same
          // content with the same freshness, so strip the locale before looking up.
          const enPath = path.replace(/^\/(ko|ja|es|zh)(?=\/|$)/, '') || '/';
          let d = LASTMOD.get(enPath);

          // Hubs have no file of their own, but they genuinely change when their
          // children do: a city page is stale the moment a new guide lands in that
          // city. Derive their date from the newest page beneath them rather than
          // leaving 4,000 URLs with no freshness signal at all.
          if (!d) d = HUB_LASTMOD.get(enPath);

          if (d) item.lastmod = new Date(`${d}T00:00:00Z`).toISOString();
        } catch { /* leave lastmod unset on any parse issue */ }
        return item;
      },
    }),
    regionRedirectsIntegration(),
    { name: 'build-day', hooks: { 'astro:build:done': ({ dir }) => writeFileSync(fileURLToPath(new URL('build-day.txt', dir)), BUILD_DAY + String.fromCharCode(10)) } },
    // /ads.txt from data/ads.json (src/lib/ads.mjs). Written only when a network
    // is configured; an ads.txt that names nobody is a crawl error, not a signal.
    {
      name: 'ads-txt',
      hooks: {
        'astro:build:done': ({ dir }) => {
          const lines = adsTxtLines(JSON.parse(readFileSync(new URL('./data/ads.json', import.meta.url), 'utf8')));
          if (lines.length) writeFileSync(fileURLToPath(new URL('ads.txt', dir)), lines.join(String.fromCharCode(10)) + String.fromCharCode(10));
        },
      },
    },
    trailingSlashIntegration(),
    sitemapSplitIntegration(),
  ],
  trailingSlash: 'ignore',
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'ko', 'ja', 'es', 'zh'],
    routing: { prefixDefaultLocale: false },
  },
  build: {
    format: 'directory',
  },
});
