#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  ALT-SOURCE PHOTO BACKFILL — clears the mismatched/drafted/placeholder hero
//  backlog in ONE run using Foursquare + Flickr (no Google quota involved).
//  For every target post: pull venue photo candidates → AI VISION gate judges
//  each → first pass replaces the hero (and un-drafts a quarantined post).
//  Posts with no passing candidate are reported for venue-rewrite.
//
//  Targets (any of): draft:true venue posts (photo quarantine), posts listed
//  in data/visual-audit.json VMISMATCH, posts whose hero is a placeholder,
//  or SLUGS env (comma-separated) for a manual priority run. draft:true EVENT
//  posts are targets too, but repaired via the event-mode Commons search
//  (performer/sport photos), not the venue sources below.
//
//  QUEUE ORDER (2026-09-07): the quarantine queue is served in Search Console
//  EARNINGS order, not alphabetical. Measured that day: 4 of the site's 17
//  four-week clicks land on quarantined pages that 302 away — the best,
//  yeosu-bokchun-restaurant (3 clicks, position 4.3, 100% CTR), is the
//  best-performing page on the whole site and never got an attempt because
//  `readdir` served the alphabetical head of the list first. See
//  scripts/lib/photo-queue-order.mjs. Never a reason to force-release a
//  quarantined post (still stock photos / wrong buildings) — only which
//  draft gets tonight's search budget first. SLUGS still overrides this
//  entirely, unchanged.
//  Env: FOURSQUARE_API_KEY / FLICKR_API_KEY (either or both; skips cleanly if
//  neither), ANTHROPIC_API_KEY (vision), LIMIT (default 300), DRY=1.
//  Usage: node scripts/backfill-photos-alt.mjs
// ─────────────────────────────────────────────────────────────
import { isAlwaysVisitable } from './lib/always-visitable.mjs';
import './lib/env.mjs';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import matter from 'gray-matter';
import yaml from 'js-yaml';
import { loadUsedImageUrls, resolveHero, eventTopic, EVENT_HERO_MIN_WIDTH } from './lib/images.mjs';
import { probeWidth, upsizeFlickr, widthVerdict, UNUSABLE_WIDTH } from './lib/image-width.mjs';
import { keyToken, tokens, isCommonAnchor, performerCategoryPhotos, eventCategoryPhotos } from './lib/commons.mjs';
import { foreignInFilename, geoTokens, fileNamesPerformer, fileIdentifiesEvent, spelledOutInitials, guideText } from './lib/event-file-identity.mjs';
import { candidateBudget, DEAD_END_REFUSALS, SHARED_HERO_WANT } from './lib/candidate-budget.mjs';
import { eventProperName, eventAcronym } from '../src/lib/eventName.mjs';
import { venuePhotoCandidates, openversePhotos } from './lib/photo-sources.mjs';
import { verifyHeroImage, auditHeroImage } from './lib/vision-check.mjs';
import { hoursFindings } from './audit-hours-claims.mjs';
import { isPatrolTarget, isPhotolessLive, NON_PHOTO_HOLD } from './lib/patrol-target.mjs';
import { twinIndex } from './lib/live-event-twins.mjs';
import { liveTwinIndex, liveTwinOf, noteLive } from './lib/live-twin.mjs';
import { judgeCandidate, loadWorld } from './lib/commons-identity.mjs';
import { identityRejection, auditStripCooling } from './lib/photo-verdict.mjs';
import { imageIdentity, isUsedImage, markUsedImage, unmarkUsedImage, heroKeeper } from './lib/hero-url.mjs';
import { orderPhotoQueue, isPausedTonight, GIVE_UP_AFTER } from './lib/photo-queue-order.mjs';
import { writeAuditStore } from './lib/visual-audit-store.mjs';
import { loadHeroPins, isPinnedHero } from './lib/hero-pins.mjs';
const HERO_PINS = loadHeroPins();

const POSTS = 'src/content/posts';
const DRY = process.env.DRY === '1';
// ⭐ 도시 축제 예외 (픽서님 승인 2026-08-29 "도시 축제류는 다시 해봐"). A
// citywide festival, shopping season or national holiday has no act to
// photograph, and often no free photo of "the event" exists at all — Dubai
// Summer Surprises is a two-month season across a whole city. For THOSE
// events only, the host city's own iconic real photo (Wikipedia lead image,
// identity by article-association) is an honest hero. Tight word list on
// purpose: lineup festivals with a bill of acts ("Lalala Fest", "Babylon
// Soundgarden") are still illustrated by their acts, never by a skyline.
const CITYWIDE_EVENT = /\b(festival|carnival|parade|fiesta|matsuri|surprises|shopping season|independence day|national day|new year)\b/i;
const LIMIT = Number(process.env.LIMIT ?? 300);
// How many Commons files one venue post may be offered per night. Each extra
// one costs a vision call only when the ones before it failed.
const WIKI_RESCUE_TURNS = 3;
const ONLY = (process.env.SLUGS || '').split(',').map((s) => s.trim()).filter(Boolean);

// Without venue-photo keys this used to exit outright — but event drafts are
// repaired from Wikimedia Commons (no key) + vision, so a keyless run still
// has work to do. Venue posts keep the OLD behavior (skipped entirely): if
// they were scanned with no sources, every one would log an empty night and
// the retirement clock would advance on what is really a config problem.
const HAVE_VENUE_SOURCES = Boolean(process.env.FOURSQUARE_API_KEY || process.env.FLICKR_API_KEY);
if (!HAVE_VENUE_SOURCES) {
  console.log('No FOURSQUARE_API_KEY / FLICKR_API_KEY set — venue posts skipped; event drafts still repaired via Commons.');
}

const vmismatch = new Set();
// visual-audit.json is keyed by slug+heroUrl and never forgets: once a post is
// fixed, the OLD key keeps its MISMATCH verdict forever while a new key records
// the new photo as MATCH. Adding every MISMATCH slug therefore re-queued ~200
// already-fixed posts every night (the patrol's "scanned 399 targets"). Keep a
// slug only when the verdict belongs to the hero it is CURRENTLY showing.
const vmismatchUrls = new Map(); // slug → Set(url judged MISMATCH or WEAK)
let auditStore = null;      // the parsed store, so an acquittal can be written back
// "Judged wrong for this post" is a fact about the PHOTO, not about one URL.
// The store is keyed by exact URL, so when Wikimedia began answering on
// thumb.wikimedia.org (2026-08-31) every stored rejection went invisible and
// this patrol re-attached four photos the identity audit had thrown out —
// among them a Hong Kong congee shop on a Gardena restaurant guide. Exact key
// first (unchanged), then the same Commons file under any host or width.
const judgedWrong = (slug, url, category) => {
  const exact = auditStore?.[`${slug}\x01${url}`];
  if (exact && /MISMATCH/.test(String(exact.verdict))) return exact;
  return identityRejection(auditStore, slug, url, category);
};
let auditDirty = false;
const acquitted = [];
if (existsSync('data/visual-audit.json')) {
  try {
    const audit = JSON.parse(readFileSync('data/visual-audit.json', 'utf8'));
    const entries = audit.results ?? audit ?? {};
    if (!audit.results) auditStore = audit; // flat store → safe to edit in place
    for (const [key, item] of Object.entries(entries)) {
      if (!item?.slug) continue;
      // WEAK counts too. The vision gate returns three verdicts and only
      // MISMATCH was ever acted on, so a hero judged "generic beverage photo,
      // no venue context visible" sat on the page indefinitely — not wrong
      // enough to quarantine, not good enough to keep, and nothing in the
      // pipeline looking for better (found 2026-08-06). Queuing it is safe:
      // the patrol only SWAPS when the replacement clears the same vision
      // gate, so a weak hero can never be traded for a worse one.
      const verdict = (item.verdict || item.status || '').toUpperCase();
      if (!verdict.includes('MISMATCH') && !verdict.includes('WEAK')) continue;
      // key === `${slug}\x01${url}` (visual-audit.mjs joins them with \x01).
      // Tolerate a plain-concat key too, in case older entries lack the separator.
      const rest = key.startsWith(item.slug) ? key.slice(item.slug.length) : '';
      const url = rest.startsWith('\x01') ? rest.slice(1) : rest;
      if (!vmismatchUrls.has(item.slug)) vmismatchUrls.set(item.slug, new Set());
      vmismatchUrls.get(item.slug).add(url);
    }
  } catch {}
}
// The WEEKLY full-content audit's image failures feed the fix queue too — user
// caught live posts (Cure Bali rice terrace, Pak Gula sunset) that the old list
// missed because this wiring didn't exist.
if (existsSync('data/full-audit.json')) {
  try {
    const fa = JSON.parse(readFileSync('data/full-audit.json', 'utf8'));
    for (const r of fa.results ?? []) if (r.image && r.slug) vmismatch.add(r.slug);
  } catch {}
}

const world = await loadWorld();
const used = await loadUsedImageUrls(POSTS);
const rawFiles = (await readdir(POSTS)).filter((f) => f.endsWith('.md'));

// Serve the queue in Search Console earnings order (see the header comment
// and scripts/lib/photo-queue-order.mjs). The ledger is optional and
// best-effort: a missing or unparseable file must leave tonight's run
// exactly as alphabetical as it always was, never throw.
let pagePerf = {};
try {
  if (existsSync('data/gsc-page-performance.json')) {
    pagePerf = JSON.parse(readFileSync('data/gsc-page-performance.json', 'utf8')).pages || {};
  }
} catch {}
const files = orderPhotoQueue(rawFiles, Object.fromEntries(
  Object.entries(pagePerf).map(([slug, row]) => [`${slug}.md`, row]),
));

// One event, one live page. A verified new photo lifts the draft flag further
// down this file — and on 2026-08-31 it lifted two drafts that each duplicated
// an event already published (LALALA Fest Jakarta, The Sounds Project), because
// this path never asked the question release-photoless-events has been asking
// since 08-16. Same index, same rule, one file: lib/live-event-twins.mjs.
const liveEvents = twinIndex();
// The same question for everything that is not an event: is a post covering
// this venue already live? Built once here, kept current by noteLive below.
const LIVE_TWINS = liveTwinIndex();
// One photo, one live page. `used` stops a NEW pick from landing on a photo
// another post wears — but a post whose CURRENT hero is already worn elsewhere
// was never a target here: vision approved the (correct) photo and the "keep
// it" shortcut below kept it. That is how two cities of one tour sat in one
// portrait for weeks (Bangkok/Kuala Lumpur Post Malone, Singapore/Saitama The
// Weeknd, 2026-09-03). Index who wears what, by photo identity, so a shared
// hero is replaced like a stock one — regardless of vision.
const heroOwners = new Map(); // photo identity → live posts wearing it
for (const f of files) {
  let d;
  try { d = matter(await readFile(`${POSTS}/${f}`, 'utf8')).data; } catch { continue; }
  if (d.draft) continue;
  const heroId = imageIdentity(d.heroImage?.url);
  if (heroId && !String(d.heroImage.url).includes('placeholder')) {
    (heroOwners.get(heroId) || heroOwners.set(heroId, []).get(heroId)).push({ slug: f.replace(/\.md$/, ''), pubDate: d.pubDate });
  }
  if (d.category !== 'event') continue;
  liveEvents.note(d);
}
/** The other live post wearing this post's hero — or null when the hero is its own, or this post is the one that keeps it. */
const sharedHeroOf = (slug, data) => {
  const all = heroOwners.get(imageIdentity(data.heroImage?.url)) || [];
  const others = all.filter((o) => o.slug !== slug);
  if (!others.length) return null;
  // Named by hand (SLUGS): the owner chose which twin changes. Unattended:
  // the earliest post keeps the photo it has been wearing (heroKeeper — the
  // same rule reresolve-dupe-heroes applies), so the pair never swaps twice.
  if (!ONLY.includes(slug) && heroKeeper(all)?.slug === slug) return null;
  return others[0].slug;
};
let fixed = 0, undrafted = 0, unfixed = 0, scanned = 0;
const rewriteList = [];
// Consecutive nightly failures per slug. Seven strikes stops the search: these
// are small venues (a café in Yana, a noodle stall) that no free photo source
// has ever covered, and after a week of the same empty answer another attempt
// is only a vision-API bill.
//
// Seven strikes used to DELETE the post. It now only stops searching — see the
// block near the bottom of this file for the measurement that changed the rule.
const RETRY_FILE = 'data/photo-retry.json';
// Heroes found through the performer's Commons category, with that category
// (read by audit-event-hero-identity).
const PERFORMER_PROOF = 'data/performer-category-heroes.json';
const performerProof = existsSync(PERFORMER_PROOF) ? JSON.parse(readFileSync(PERFORMER_PROOF, 'utf8')) : {};
// GIVE_UP_AFTER and the pause rule live in lib/photo-queue-order.mjs, next to
// isPausedTonight and its tests, so the threshold and the rule cannot drift.
const retryCount = existsSync(RETRY_FILE) ? JSON.parse(readFileSync(RETRY_FILE, 'utf8')) : {};

// GIVE_UP_AFTER used to be a thing this file only ANNOUNCED. It printed "search
// paused" at the end of the run and then queued the same slug again the next
// night: yeosu-bokchun-restaurant had been tried 19 times and seoul-dallas-pizza
// 41, both far past 7, each attempt spending from a Places search budget of 100
// a day that other posts could have used. A small Yeosu restaurant has no
// free-licensed photograph; asking again tonight does not change that.
//
// Paused is not abandoned. Commons and Foursquare do gain photos, so an
// exhausted slug is retried every RECHECK_EVERY nights — the count keeps rising,
// so this is simply "one night in thirty" — and ONLY/SLUGS still forces any slug
// through by hand.
let pausedSkipped = 0;

for (const f of files) {
  if (fixed + unfixed >= LIMIT) break;
  const slug = f.replace(/\.md$/, '');
  if (ONLY.length && !ONLY.includes(slug)) continue;
  // A hero a person chose is not this patrol's to re-judge (lib/hero-pins, 10-09).
  if (isPinnedHero(HERO_PINS, slug)) continue;
  if (!ONLY.length && isPausedTonight(retryCount[slug], slug)) { pausedSkipped++; continue; }
  const path = `${POSTS}/${f}`;
  const { data, content } = matter(await readFile(path, 'utf8'));
  // heldFinal is a decision a machine never lifts (see `decided` below), so a
  // photo found for it can never be shown — and it takes a good photo out of
  // the pool for live guides. Three retired duplicates (Charlie Puth Goyang,
  // MotoGP Lombok, 5SOS Pasay) were re-photographed every night, a vision
  // call each, and logged as "FIXED + republished" while staying held
  // (2026-10-27). Only a run that names the slug touches one.
  if (data.heldFinal && !ONLY.includes(slug)) continue;
  // Events used to be skipped outright here ("events keep their performer/type
  // pipeline") — but that pipeline only exists at GENERATION time, so a
  // quarantined event post had NO refill path at all: the venue sources can't
  // photograph an act, and the retirement clock was the only thing still
  // ticking (the 07-29 pre-gate batch, 24 drafts). Event DRAFTS now ride this
  // patrol with the generator's own event-mode Commons search. Live event
  // posts stay off the books (even under AUDIT_ALL) unless SLUGS names them:
  // the retroactive sweep already re-audited them at the existing:true bar,
  // and nightly re-judging 50+ performer photos is vision bill, not safety.
  const isEvent = data.category === 'event';
  const said = isEvent ? guideText(data, content) : ''; // a name the guide itself uses is no stranger's
  // …except a live post with NO hero at all: the released-photoless events
  // (51 on 2026-08-10) matched neither "draft" nor "placeholder" and were
  // invisible to every patrol — the owner kept meeting their blank cards.
  // Filling one removes it from this set, so the vision bill self-limits.
  //
  // The event-only version of this let the same gap re-open for venues on
  // 2026-08-14: the identity strip removed eleven wrong-place heroes, and six
  // of the eleven then matched no condition here at all — published, showing
  // nothing, with no path back. See scripts/lib/patrol-target.mjs.
  const photolessLive = isPhotolessLive({ draft: data.draft, heroUrl: data.heroImage?.url });
  if (isEvent && data.draft !== true && !ONLY.includes(slug) && !photolessLive) continue;
  if (!isEvent && !HAVE_VENUE_SOURCES) continue;
  // Venue-LIKE posts without a Google place object (web-discovered trendy spots
  // e.g. Cure Bali / Pak Gula) were a blind spot — derive the venue name from
  // the title and search by name+city instead of coordinates.
  const VENUE_CATS = new Set(['restaurant', 'trendy', 'hidden-gem', 'attraction']);
  const titleName = String(data.title).split(/[:—]/)[0].replace(/\s+in\s+.+$/i, '').trim();
  const venueName = data.place?.name || (isEvent || VENUE_CATS.has(data.category) ? titleName : null);
  if (!venueName) continue;

  // AUDIT_ALL=1 → EVERY venue post is vision-checked (catches name-collision
  // cases the filename heuristic can't see, e.g. Rolo's restaurant wearing a
  // Rolo-candy photo). Default mode only touches the known backlog.
  // Stale-verdict guard: only treat a MISMATCH as current if it was recorded
  // against the hero this post still shows (see vmismatchUrls above).
  const flaggedNow =
    vmismatch.has(slug) ||
    (vmismatchUrls.get(slug)?.has(data.heroImage?.url || '') ?? false);
  const curVerdict = auditStore?.[`${slug}\x01${data.heroImage?.url || ''}`]?.verdict;
  const isTarget = isPatrolTarget({
    draft: data.draft,
    heroUrl: data.heroImage?.url || '',
    flaggedNow,
    auditAll: process.env.AUDIT_ALL === '1',
    named: ONLY.length > 0,
    clearedHero: typeof curVerdict === 'string' && /MATCH/.test(curVerdict) && !/MISMATCH/.test(curVerdict),
    heldReason: data.heldReason,
  });
  if (!isTarget) continue;
  scanned++;

  // Stock photography is banned on a NAMED venue by policy, not by judgement:
  // a generic Unsplash cafe shot looks like a perfectly plausible cafe, so the
  // vision gate approves it every time and the post keeps a photo that is not of
  // this place at all (2026-07-28: 20 venue posts sat like this and a targeted
  // patrol run 'fixed' none of them). Skip the keep-it shortcut for those.
  const STOCK_BANNED_CATS = new Set(['restaurant', 'cafe', 'trendy', 'hidden-gem', 'food']);
  // The test is "does this post name a specific place", not "is it a restaurant":
  // a category-only list missed two named ATTRACTIONS still wearing stock photos
  // (Gion Matsuri gallery, House of Tan Teng Niah). Topic posts with no named
  // place ("Sightseeing in Busan") legitimately use a city photo, and EVENTS use
  // a topical shot of the act or sport by design, so both stay exempt.
  const namesAPlace = Boolean(data.place?.name) || STOCK_BANNED_CATS.has(data.category);
  const heroIsStock =
    data.heroImage?.license === 'unsplash' && data.category !== 'event' && namesAPlace;
  if (heroIsStock) console.log(`  ✗  ${slug}: stock hero on a named venue — replacing regardless of vision`);
  // A hero another live post already wears is not a keeper either, however
  // correct it looks: the reader who opens both pages sees one photo twice.
  const sharedWith = data.draft !== true ? sharedHeroOf(slug, data) : null;
  if (sharedWith) console.log(`  ⧉  ${slug}: hero is already worn by ${sharedWith} — replacing regardless of vision`);

  // Current hero first: if the AI approves what's already there, keep it.
  if (!heroIsStock && !sharedWith && data.heroImage?.url && data.draft !== true) {
    const cur = await verifyHeroImage({ url: data.heroImage.url, name: venueName, category: data.category, region: data.region, country: data.country, eventMode: isEvent, existing: true });
    // "Could not check" is NOT "rejected". Vision fails CLOSED (an API outage
    // returns ok:false), which is right when choosing a NEW photo and
    // catastrophic here: with AUDIT_ALL every live venue post gets its hero
    // re-judged nightly, so one Anthropic outage at 04:35 would have rejected
    // every current hero, found no passing replacement (same outage), and
    // quarantined up to LIMIT live posts in a single unmanned commit. An
    // unverifiable night must leave the post exactly as it is.
    if (/vision unavailable|no-api-key|vision check failed/i.test(cur.reason || '')) {
      console.log(`  ⏸️  ${slug}: vision unavailable — leaving post untouched`);
      continue;
    }
    // A hero the store has flagged is acquitted only if the strict audit — the
    // prompt that flagged it — now agrees. The lenient re-check alone used to
    // overwrite MISMATCH with MATCH (2026-09-02), which is the record the
    // re-quarantine guard reads: one soft "keep" and the guard was blind.
    let acquit = cur.ok;
    if (acquit && flaggedNow) {
      const second = await auditHeroImage({
        url: data.heroImage.url, title: data.title, category: data.category, region: data.region,
        country: data.country || '', eventMode: isEvent, venue: isEvent ? (data.eventVenue || '') : '',
      });
      if (second.verdict === 'MISMATCH') {
        console.log(`  ✗  ${slug}: re-check kept it but the strict audit still rejects it (${second.reason}) — replacing`);
        acquit = false;
      } else if (second.verdict === 'UNKNOWN') {
        console.log(`  ⏸️  ${slug}: strict audit could not judge the flagged hero — leaving post untouched`);
        continue;
      }
    }
    if (acquit) {
      // Record the acquittal. The weekly audit is a single vision call and does
      // get landmarks wrong (2026-07-27: it called Gyeonghoeru "a Gyeongju
      // pavilion" and the Wat Pho reclining Buddha "an upright statue" — both
      // verified correct by eye). Without writing the appeal back, the stale
      // MISMATCH kept re-queueing the post every night and re-alarming the owner.
      // Overwrite with MATCH rather than delete (2026-08-08): a deleted entry
      // reads as never-checked, so validate-content flagged freshly-acquitted
      // heroes as UNVERIFIED-PHOTO the same evening.
      if (flaggedNow) { acquitted.push(slug); }
      if (auditStore && (flaggedNow || !auditStore[`${slug}\x01${data.heroImage.url}`])) {
        auditStore[`${slug}\x01${data.heroImage.url}`] =
          { slug, verdict: 'MATCH', reason: `patrol re-check: ${String(cur.reason || 'approved').slice(0, 150)}`, at: new Date().toISOString() };
        auditDirty = true;
      }
      continue;
    }
    console.log(`  ✗  ${slug}: current hero rejected (${cur.reason}) — replacing`);
  }

  const ctx = { name: venueName, category: data.category, region: data.region, country: data.country, eventMode: isEvent, venue: isEvent ? (data.eventVenue || '') : '' };
  let cands = [];
  let cooling = false; // text searches rest tonight, so an empty night proves nothing
  if (isEvent) {
    // An event's correct hero is the ACT or the SPORT, not a building —
    // Foursquare/Flickr venue search has nothing to offer here (S874: event
    // posts fail venue-photo retrieval where venue posts succeed). Use the
    // generator's event-mode resolver instead: keyToken anchor on the act's
    // name, portrait allowed, event-type Commons fallback. One call returns
    // one pick, and it marks that pick in whatever `used` set it was handed —
    // so calling it against a throwaway copy surfaces the NEXT candidate each
    // round instead of re-fetching the one vision just rejected (the same
    // trap the wiki-rescue below once fell into, inverted into a feature).
    // No Unsplash: a stock "concert crowd" is some OTHER act — the exact
    // mismatch class this repair exists to clear — and eventMode vision
    // cannot tell acts apart, so the ban has to live here, before the gate.
    // Identity cross-audit ON THE FILENAME, because vision cannot tell acts
    // apart (the known blind spot): the very first live run handed the
    // Singapore Post Malone post "F1_Rocks_Singapore.jpg" — a real photo of a
    // DIFFERENT 2009 concert — and vision approved it as "generic concert".
    // A file that names the act (anchor token) is identity-confirmed. A file
    // that doesn't must be explainable ENTIRELY by the event's own words
    // (type / city / country / dates): one leftover proper noun means it is
    // some other act's photo, however on-topic it looks.
    // Same exclusion the generator's resolveHero applies in event mode: the
    // event's own city/country is where, not what — never the anchor.
    const anchor = keyToken(venueName, `${data.region || ''} ${data.country || ''}`);
    const knownTok = new Set([
      ...tokens(venueName), ...tokens(eventTopic(venueName)),
      ...tokens(data.region || ''), ...tokens(data.country || ''),
      // The event's VENUE is its own word too. Without this, every venue
      // photo the new venue search found — "Autodromo Nazionale Monza",
      // "Stade de France", "Taipei Dome", "Circuit of the Americas" — was
      // thrown out as "names another act" (12 of 12 on 2026-08-22).
      ...tokens(data.eventVenue || ''),
      ...spelledOutInitials(venueName),
    ]);
    // The rule itself (what a leftover word means for an act find vs a venue
    // find, the 2026-08-16 "After Forever" / street-football cases) lives in
    // lib/event-file-identity.mjs, shared with upgrade-hero-width.
    const seen = new Set(used);
    // The event's own proper name, for the whole-name escape in the identity
    // audit (a file that spells it out is naming the event, not another act).
    const properName = eventProperName(venueName);
    // How many turns this gets, and when a run of refusals means the search
    // itself is lost rather than the good file being one turn further down,
    // lives in lib/candidate-budget.mjs — shared with the other loop.
    // A shared hero gets a wider net: the act's best files are already worn
    // by the twin and the tour's other cities, so the first four candidates
    // are leftovers (see SHARED_HERO_WANT).
    const budget = candidateBudget(sharedWith ? { want: SHARED_HERO_WANT } : {});
    // The text searches are what kept feeding the audit its near-misses. The
    // category tiers below carry their own proof and stay open.
    cooling = !ONLY.includes(slug) && auditStripCooling(auditStore, slug, { stillWrong: (u) => !fileIdentifiesEvent(u, data, geoTokens(world), said) });
    if (cooling) console.log(`   ${slug}: the identity audit took off two photos lately — text searches rest, night not counted`);
    while (!cooling && budget.keepGoing()) {
      budget.turned();
      let pick = null;
      try {
        pick = await resolveHero({
          namedVenue: venueName, region: data.region, topic: eventTopic(venueName),
          country: data.country, used: seen, preferTopic: true, eventMode: true,
          allowUnsplash: false, venue: data.eventVenue || '',
        });
      } catch {}
      if (!pick?.url || pick.license !== 'wikimedia') break; // placeholder → no candidates left
      const foreign = foreignInFilename(pick.url, { known: knownTok, anchor, via: pick.via, geo: geoTokens(world), name: properName, acronym: eventAcronym(venueName), performer: data.eventPerformer?.name || '', country: data.country || '', region: data.region || '', context: said });
      // resolveHero already marked the reject in `seen`, so the next round
      // surfaces a different file rather than this one again.
      if (foreign) { budget.refused(); console.log(`   ${slug}: candidate skipped — filename names another act (${foreign})`); continue; }
      // A file the store already judged wrong for this post must not fill
      // the candidate quota: four remembered rejects ("Japanese woodblock
      // illustration" ×3 for HIGE DANDism) filled it every night and the
      // venue search that had Taipei Dome was never reached (2026-08-23).
      const prior = judgedWrong(slug, pick.url, data.category);
      if (prior) { budget.alreadyJudged(); continue; }
      budget.accepted();
      cands.push(pick);
    }
    if (budget.streak >= DEAD_END_REFUSALS) console.log(`   ${slug}: search looks lost — ${budget.streak} refusals in a row, stopping rather than pushing junk at vision`);
    // Performer category tier (2026-10-06, 픽서님: 가수 글은 그 가수의 어떤 사진이든).
    // The files Commons FILES under the act — Category:Khalid (singer),
    // Category:Haddaway. Membership is the identity, so a stage shot named
    // "Sunshine Live - Die 90er … DV3P5579" counts, and a text search's
    // namesakes (a Bangladeshi minister called Khalid) never enter. Vision,
    // width and the used-photo rule still apply below.
    const performer = data.eventPerformer?.name;
    // First in line, like the event category below (2026-10-08).
    if (performer) {
      try {
        const picked = [];
        for (const o of await performerCategoryPhotos(performer, { limit: 10, context: `${data.title} ${content}` })) {
          if (picked.length >= 3) break;
          if (judgedWrong(slug, o.url, data.category)) continue;
          if (isUsedImage(used, o.url)) continue;
          console.log(`   ${slug}: performer category candidate (${o.category}) — "${String(o.title).slice(0, 60)}"`);
          picked.push(o);
        }
        cands.unshift(...picked);
      } catch {}
    }
    // Event category tier (2026-10-08, 픽서님: 같은 행사의 예전 사진도 된다).
    // The event's own Commons category, past editions newest first — see
    // eventCategoryPhotos. Lucca Comics & Games, the US Grand Prix, Dubai
    // Sevens and Singapore's Deepavali all have one, and all four failed the
    // text search for a week. Membership is the identity, as for a singer.
    // Tried FIRST: the strongest identity there is, and a text search that
    // filled the four slots with weaker finds used to keep it from ever running.
    if (isEvent) {
      try {
        const picked = [];
        for (const o of await eventCategoryPhotos(venueName, { region: data.region || '', country: data.country || '', limit: 10 })) {
          if (picked.length >= 3) break;
          if (judgedWrong(slug, o.url, data.category)) continue;
          if (isUsedImage(used, o.url)) continue;
          console.log(`   ${slug}: event category candidate (${o.category}) — "${String(o.title).slice(0, 60)}"`);
          picked.push(o);
        }
        cands.unshift(...picked);
      } catch {}
    }
    // Openverse act tier (2026-08-29, 픽서님: "유명 가수는 다른 공연 사진이라도").
    // Commons often holds only tiny files of a touring act — Richard Marx:
    // two files, 343/370px — while Flickr's CC pool (reached through
    // Openverse, the approved keyless route) has full-size concert shots.
    // Identity stays strict: the uploader's TITLE must contain the act's
    // anchor token, because vision cannot tell acts apart and a Flickr
    // filename is a serial number that proves nothing. A venue or city in
    // the title is expected — a tour photo is some other city's night.
    // Measured, not the hand list: an uploader's title containing "sound" is no
    // more the Lima festival than a Commons filename is (2026-11-08).
    if (!cooling && cands.length < 4 && anchor && !isCommonAnchor(anchor)) {
      try {
        const ov = [
          ...(await openversePhotos({ name: venueName, near: '', limit: 6 })),
          // Second cast of the net: many Flickr uploads title the show, not
          // the person ("<act> concert, <city> 2013"). Dedup by url below.
          ...(await openversePhotos({ name: `${venueName} concert`, near: '', limit: 6 })),
        ].filter((o, i, a) => a.findIndex((x) => x.url === o.url) === i);
        for (const o of ov) {
          if (cands.length >= 4) break;
          if (!tokens(o.title || '').includes(anchor)) continue;
          const prior = judgedWrong(slug, o.url, data.category);
          if (prior) continue;
          if (isUsedImage(used, o.url)) continue;
          console.log(`   ${slug}: openverse candidate titled for the act — "${String(o.title).slice(0, 60)}"`);
          cands.push({ ...o, via: 'openverse-act' });
        }
      } catch {}
    }
    // Citywide-festival fallback — LAST in the candidate order, so a real
    // festival/act photo above always wins; this only fills what act, type
    // and venue searches left empty. Gates downstream still apply in full
    // (vision, audit, identity against the CITY, width probe, used-dedup).
    // The photo comes from Openverse, not the Commons resolver: city names
    // are stop-words there by design ("the city is where, not what"), and
    // big-city Wikipedia leads often live on en-wiki, outside Commons —
    // Dubai's Burj Khalifa lead does. Identity = the city's own token in
    // the uploader's title.
    if (CITYWIDE_EVENT.test(`${venueName} ${data.title || ''}`) && cands.length < 4) {
      try {
        const cityToks = tokens(data.region || '');
        const ov = await openversePhotos({ name: `${data.region} skyline`, near: data.country || '', limit: 8 });
        for (const o of ov) {
          if (cands.length >= 4) break;
          const tt = tokens(o.title || '');
          if (!cityToks.some((t) => tt.includes(t))) continue;
          const prior = judgedWrong(slug, o.url, data.category);
          if (prior) continue;
          if (isUsedImage(used, o.url)) continue;
          console.log(`   ${slug}: citywide festival — host-city photo as last-resort candidate ("${String(o.title).slice(0, 50)}")`);
          cands.push({ ...o, cityscape: true, via: 'openverse-city' });
        }
      } catch {}
    }
  } else {
    cands = await venuePhotoCandidates({
      name: venueName,
      lat: data.place?.lat, lng: data.place?.lng,
      near: `${data.region}, ${data.country ?? 'South Korea'}`,
    });
    // FREE source too: Wikimedia via the strict resolver (≥2-token name+region
    // match, geograph banned). Famous landmarks (Sagrada Família, Wat Arun…)
    // recover from here without any FSQ credits; vision still has the final say.
    try {
      // place: without the coordinates the resolver cannot hold a photo to the
      // spot, and this rescue ran without them — it is where the Po Lam Tim Ho
      // Wan and the Taipa Kun Iam temple came in (owner photo review 11-13).
      //
      // resolveHero answers with its FIRST pick only, so a pick this post had
      // already been refused closed the free source for good: Sokcho's hilltop
      // lighthouse was handed the hand-rejected breakwater light night after
      // night while three right files ("Sockcho Lighthouse 1–3", 5–38 m off)
      // sat further down the same list (2026-11-28). The remembered refusals
      // ride in the resolver's "taken" list, and it is asked again after each
      // find. `taken` is a copy: resolveHero marks its pick there, and the
      // candidate loop below skips anything in the real `used` — which is why
      // this rescue was once skipped 100% of the time (it marked `used`).
      const taken = new Set(used);
      for (const key of Object.keys(auditStore || {})) {
        if (!key.startsWith(`${slug}\x01`)) continue;
        const u = key.slice(slug.length + 1);
        if (judgedWrong(slug, u, data.category)) markUsedImage(taken, u);
      }
      for (let turn = 0; turn < WIKI_RESCUE_TURNS; turn++) {
        const wiki = await resolveHero({
          namedVenue: venueName, region: data.region,
          topic: (data.tags && data.tags[1]) || data.category,
          country: data.country, used: taken, strict: true, place: data.place,
        });
        if (!wiki?.url) break;
        // A refusal stored under another host or width of the same file.
        if (!judgedWrong(slug, wiki.url, data.category)) cands.push(wiki);
        // Only Commons walks down a list; any other answer is the fallback.
        if (wiki.license !== 'wikimedia') break;
      }
    } catch {}
  }
  let done = false;
  let visionOutage = false; // an unverifiable candidate is not an EMPTY night
  for (const cand of cands) {
    if (isUsedImage(used, cand.url)) continue;
    // A candidate identical to the hero that got this post quarantined is not a
    // replacement. On 2026-08-05 the pool handed back the current hero for five
    // quarantined posts, verifyHeroImage approved what the audit had rejected,
    // and all five were republished with the SAME wrong photo under the banner
    // "교체 완료 · 전부 시각 검증 통과". Nothing had changed but the draft flag.
    if (cand.url === data.heroImage?.url) {
      console.log(`   ${slug}: candidate is the current hero — not a replacement`);
      continue;
    }
    // Nor is a photo this post has ALREADY been quarantined for. Excluding only
    // the CURRENT hero leaves the patrol free to pick the previous reject, and
    // the candidate pool is stable enough that it does: on 2026-08-06 both
    // bali-livingstone and chiang-mai-the-baristro came back carrying a photo the
    // audit had marked MISMATCH the day before — a genuine swap, straight back
    // into the same quarantine. The verdict store already knows; ask it.
    const priorVerdict = judgedWrong(slug, cand.url, data.category);
    if (priorVerdict) {
      console.log(`   ${slug}: candidate was judged wrong before (${priorVerdict.reasonKo || priorVerdict.reason}) — skipping`);
      continue;
    }
    // A rejection is a FACT about this candidate for this post — write it, or
    // the same four Commons results are judged again every night for seven
    // nights (2026-08-20: 110 candidate verdicts for 93 posts, most of them
    // repeats of the night before). The priorVerdict check above then skips
    // them for free. Outages are not verdicts and are never recorded.
    // `permanent: false` records what happened WITHOUT spending the post's
    // one verdict on it. Readers gate on /MISMATCH/, so an UNMEASURED row is
    // an audit trail the next run walks straight past. The distinction was
    // missing until 2026-08-30, when a Flickr 502 — a fact about the network,
    // not the photo — permanently blacklisted 24 candidates, 6 of them the
    // correctly-titled "Phuket Vegetarian Festival 2017" files.
    const remember = (why, permanent = true) => {
      if (!auditStore || DRY) return;
      auditStore[`${slug}\x01${cand.url}`] = {
        slug,
        verdict: permanent ? 'MISMATCH' : 'UNMEASURED',
        reason: `patrol ${permanent ? 'reject' : 'retry'}: ${String(why || '').slice(0, 150)}`,
        at: new Date().toISOString(),
      };
      auditDirty = true;
    };
    // THE WIDTH GATE — FIRST, before any vision spend. Alt-source candidates
    // carry no width metadata, and this was the one attach path with no floor
    // at all: on 2026-08-29 it attached a 474px and a 500px act photo and the
    // SAME run's width check quarantined both — the attach-then-strip churn
    // the 08-28 1200-unification was meant to end, alive because an absent
    // constant is invisible to a constant sweep. Probe TRUE pixels; unknown
    // is not proven wide enough (image-width.mjs doctrine). Events need the
    // Discover floor, venues the usable one ("small hero beats no hero"
    // holds down to 640). A probe is a range-fetch; a vision verdict is two
    // Haiku image calls — reject the smear before paying for opinions on it.
    const needW = isEvent ? EVENT_HERO_MIN_WIDTH : UNUSABLE_WIDTH;
    cand.url = await upsizeFlickr(cand.url, needW);
    const trueW = await probeWidth(cand.url);
    const wv = widthVerdict(trueW, needW);
    if (!wv.ok) {
      console.log(`   ${slug}: candidate is ${trueW ?? 'unknown'}px (<${needW}) — skipping${wv.permanent ? '' : ' (measurement failed — will retry)'}`);
      remember(wv.reason, wv.permanent);
      continue;
    }
    // A cityscape fallback candidate is judged as a photo OF THE CITY, not of
    // the act: non-event verify (AREA consistency bar) fits it exactly.
    const cctx = cand.cityscape
      ? { ...ctx, name: `${data.region} cityscape`, eventMode: false, venue: '' }
      : ctx;
    const vis = await verifyHeroImage({ url: cand.url, ...cctx });
    // Say WHY: the same two Asian Games files read "unavailable" on three
    // runs in a row (2026-08-23) and nothing in the log could tell an API
    // outage from a file the API refuses (too large, wrong type).
    if (/vision unavailable|no-api-key|vision check failed/i.test(vis.reason || '')) { visionOutage = true; console.log(`   ${slug}: vision unavailable — candidate left unjudged (${vis.reason}) ${cand.url.split('/').pop().slice(0, 60)}`); continue; }
    if (!vis.ok) { console.log(`   ${slug}: rejected (${vis.reason})`); remember(vis.reason); continue; }
    // Clear the bar that QUARANTINED the post, not merely the selection bar.
    // These are two prompts with two thresholds; while they disagree a post
    // bounces between quarantine and republish every night. The stricter audit
    // gets the last word.
    const second = await auditHeroImage({
      url: cand.url, title: data.title, category: data.category,
      region: data.region, country: data.country || '', eventMode: isEvent,
      // The audit must know the venue too, or it refuses the venue photo the
      // selection just accepted ("convention center, not EDC venue" for the
      // Inspire resort that IS the EDC venue, 2026-08-23).
      venue: cand.cityscape
        ? `the host city of ${data.region} itself — for this citywide event any recognizable ${data.region} skyline, landmark or street scene counts as the venue`
        : (isEvent ? (data.eventVenue || '') : ''),
    });
    if (second.verdict === 'MISMATCH') {
      console.log(`   ${slug}: selection passed but the audit rejects it (${second.reason}) — skipping`);
      remember(`audit: ${second.reason}`);
      continue;
    }
    if (second.verdict === 'UNKNOWN') {
      // Could not check ≠ approved.
      visionOutage = true;
      console.log(`   ${slug}: audit could not judge this candidate (${second.reason}) — leaving as is`);
      continue;
    }
    // THE IDENTITY GATE. Both prompts above judge whether the picture looks like
    // the right KIND of place; neither can say WHICH place, and both approve a
    // photograph of the restaurant next door every time. On 2026-08-14 an
    // identity sweep removed eleven wrong-venue heroes and a patrol run an hour
    // later put SEVEN of them straight back — Mumbai onto Daegu, a Hong Kong
    // congee kitchen onto Gardena, El Nacional onto Barra Oso, Bismillah onto
    // Chola. Vision approved all seven. The metadata rejected all seven.
    //
    // The verdict-store check above could not help: it only knows photos judged
    // against THIS post, and the identity sweep recorded nothing. That is fixed
    // too (audit-photo-identity now writes its removals to the store), but this
    // gate is the one that also covers a candidate no one has ever tried.
    // An EVENT found by its own name is a past edition by design, and a
    // travelling event's past edition was held somewhere else: "Asian Games
    // Hangzhou 2023" for the Nagoya 2026 guide was refused here twice as
    // "Commons places this in Hangzhou, post says Nagoya" (2026-08-23). The
    // place test is for venues; for a name-confirmed event it is wrong by
    // construction. Venue finds and act finds keep the gate. Category finds were held
    // against the event's country before they got here (eventCategoryPhotos, 2026-12-31).
    const ident = cand.cityscape
      // The cityscape tier's identity IS the place: judge against the city,
      // not the event name (a Dubai skyline can never "name" DSS).
      ? await judgeCandidate(cand, { country: data.country || '', region: data.region, venueName: data.region }, world)
      // A file that names the performer is that act on some other night: the
      // owner's rule is any photo of the singer or band (2026-10-06 — Avenged
      // Sevenfold's Paris shows were refused as "post says Jakarta").
      : isEvent && (cand.via === 'phrase' || cand.via === 'openverse-act' || cand.via === 'performer-category' || cand.via === 'event-category' || fileNamesPerformer(cand.url, data.eventPerformer?.name, { context: said }))
        // openverse-act: identity was the act's name in the uploader's title,
        // and a tour photo's PLACE is some past city — place-testing it is
        // wrong by construction, same as the phrase case above.
        ? { verdict: 'unknown', why: 'event found by name — past edition, place not tested' }
        : await judgeCandidate(cand, { country: data.country || '', region: data.region, venueName }, world);
    if (ident.verdict === 'contradicts') {
      console.log(`   ${slug}: identity rejects it (${ident.why}) — skipping`);
      remember(`identity: ${ident.why}`);
      continue;
    }
    if (DRY) { console.log(`  · would fix ${slug} ← ${cand.url.slice(0, 70)}`); done = true; fixed++; break; }
    data.heroImage = { url: cand.url, credit: cand.credit, license: cand.license, source: cand.source, ...(vis.focus ? { focus: vis.focus } : {}) };
    // The proof a category find carries is the CATEGORY, not the filename —
    // written down so audit-event-hero-identity can see it (a Haddaway stage
    // shot is named "Sunshine Live - Die 90er …").
    if (cand.via === 'performer-category' || cand.via === 'event-category') performerProof[slug] = { url: cand.url, category: cand.category, at: new Date().toISOString() };
    // The verdict store is what validate-content trusts: without this line the
    // patrol's own vision-approved replacements were reported as UNVERIFIED-
    // PHOTO the same evening (2026-08-08, nine of them).
    if (auditStore) {
      auditStore[`${slug}\x01${cand.url}`] =
        { slug, verdict: second.verdict, reason: `patrol replace: ${String(second.reason || 'approved').slice(0, 150)}`, at: new Date().toISOString() };
      auditDirty = true;
    }
    // The in-body photo was chosen earlier, from the same pool of candidates, so
    // a replacement hero can land on the picture already sitting in the gallery —
    // and then the post shows one photo twice while claiming two. It happened on
    // 17 posts before anything checked. Drop the gallery entry rather than the
    // hero: the hero is the better-verified of the two, and a post with one real
    // photo is the outcome the rules already allow. The gallery backfill can fill
    // the slot again later with something different.
    if (Array.isArray(data.gallery)) {
      const kept = data.gallery.filter((g) => g?.url !== cand.url);
      if (kept.length !== data.gallery.length) {
        console.log(`   ${slug}: dropped in-body photo — it is now the hero`);
      }
      if (kept.length) data.gallery = kept;
      else delete data.gallery;
    }
    const wasDraft = data.draft === true;
    // A photo fix lifts ONLY the photo hold. The publish gate writes
    // `heldReason: hours|content` on what it holds; a held post with a reason
    // is not a photo quarantine, whatever its hero looked like, and stays a
    // draft until its own patrol clears it. This patrol used to treat every
    // draft it could re-photo as a photo quarantine: 2026-07-31 it republished
    // two hours-held posts (patched below with an hours re-check), and
    // 2026-08-18 it republished avignon-place-du-palais, held for a tool-output
    // spill with an empty article — which the hours re-check could not see —
    // live for a day as a blank page with a broken answer box.
    const heldByGate = wasDraft && NON_PHOTO_HOLD.test(String(data.heldReason || ''));
    // A twin of this event is already live: publishing would put two pages up
    // for one show. The photo fix still lands (the post keeps the better hero
    // for whoever resolves the pair), but the draft flag stays, now with the
    // reason recorded so no other path has to work it out again.
    const eventTwin = wasDraft && data.category === 'event' && liveEvents.alreadyLive(data);
    // Venues had no such check at all — the anchor rule above is event-only.
    // On 2026-09-22 four quarantined venue posts were one release away from
    // standing beside their own twin (two on a shared place.id, two placeless
    // and matched by title+region). A better photo must not be what decides
    // which of two pages for one venue the site publishes.
    const venueTwin = wasDraft && !eventTwin ? liveTwinOf(slug, data, LIVE_TWINS) : null;
    const twinLive = Boolean(eventTwin || venueTwin);
    if (twinLive) data.heldReason = 'duplicate';
    // The refresh drafts a post whose venue stopped being OPERATIONAL, and it
    // writes no heldReason — so to the test above a closed shop looked exactly
    // like a photo quarantine, and a new hero republished it. That is how the
    // Former House of Tan Teng Niah went back up on 2026-09-09 carrying
    // CLOSED_TEMPORARILY, on a site whose methodology page promises "we would
    // rather have one fewer page than send you to a locked door". A better
    // photo is not evidence the doors reopened; only the refresh can say that.
    const closed = wasDraft && !!data.place?.businessStatus
      && data.place.businessStatus !== 'OPERATIONAL' && !isAlwaysVisitable(data.place?.id);
    if (closed) data.heldReason = data.heldReason || 'closed';
    // A post carrying heldFinal is a DECISION someone wrote down — "rated 3.9,
    // under the floor", "the show was cancelled", "no photo of this venue
    // exists". Reason names keep being invented and this patrol keeps learning
    // them one incident at a time; heldFinal needs no list. A machine never
    // lifts a decision, whatever it just found (2026-09-17).
    const decided = wasDraft && Boolean(data.heldFinal);
    if (wasDraft && !heldByGate && !twinLive && !closed && !decided) {
      delete data.draft;
      noteLive(LIVE_TWINS, slug, data); // now live — the next draft must see it
      // A photo-class hold (wrong-venue-photo etc.) IS lifted by a verified
      // new hero — clear its marker too, or it lingers as a false alarm.
      if (data.heldReason) delete data.heldReason;
    }
    let out = `---\n${yaml.dump(data, { lineWidth: -1, noRefs: true, sortKeys: false })}---\n${content}`;
    // Drafts that carry no reason (older holds): re-run the hours check and
    // keep the draft when the prose still fights the fact box.
    const otherHolds = wasDraft && !heldByGate ? hoursFindings(slug, out) : [];
    if (otherHolds.length) {
      data.draft = true;
      out = `---\n${yaml.dump(data, { lineWidth: -1, noRefs: true, sortKeys: false })}---\n${content}`;
    }
    if (heldByGate) console.log(`   ${slug}: hero replaced, but the post stays held (heldReason: ${data.heldReason})`);
    if (decided) console.log(`   ${slug}: hero replaced, but the post stays held — heldFinal records a decision`);
    if (twinLive) console.log(`   ${slug}: hero replaced, but the post stays held — ${venueTwin ? `${venueTwin} already covers this venue` : 'an event already live covers the same show'}`);
    await writeFile(path, out, 'utf8');
    markUsedImage(used, cand.url);
    fixed++;
    if (wasDraft && otherHolds.length) console.log(`  ✅ ${slug}: photo FIXED, but kept quarantined — ${otherHolds[0]}`);
    // Counted as republished only if the hold was actually lifted above — a gate
    // hold, a live twin or a heldFinal keeps draft:true, and calling those
    // "republished" put held posts into the owner's count (2026-10-27).
    else if (wasDraft && data.draft !== true) { undrafted++; console.log(`  ✅ ${slug}: FIXED + republished (${vis.reason})`); }
    else if (wasDraft) console.log(`  ✅ ${slug}: photo FIXED, post stays held`);
    else console.log(`  ✅ ${slug}: FIXED (${vis.reason})`);
    done = true;
    break;
  }
  if (done) {
    delete retryCount[slug];               // a success resets the retirement clock
  }
  if (!done && visionOutage) {
    // The night proved nothing: candidates existed but the checker was down.
    // Advancing the retirement clock here is how a one-week Anthropic outage
    // retires every healthy draft; leave the count and the post alone.
    console.log(`  ⏸️  ${slug}: vision outage during candidate checks — night not counted`);
  }
  if (!done && !visionOutage) {
    unfixed++;
    rewriteList.push(slug);
    // A night the text searches rested proves nothing, like a vision outage:
    // counting it had the Hangzhou BWF guide "paused after 7 nights" a month
    // before the event, with one search a month left once the rest was over.
    if (!cooling) retryCount[slug] = (retryCount[slug] ?? 0) + 1;
    // Accuracy rule: a KNOWN-wrong photo may not stay live — quarantine until a
    // real photo or a venue rewrite restores the post. A post with NO photo
    // has nothing wrong on the page: events publish photoless by policy
    // (wander-atlas-photoless-policy), and drafting one here unpublished two
    // live events the moment their photo hunt came up empty (2026-08-22).
    // A SHARED hero is a correct photo on two pages, not a wrong photo on one:
    // it stays live (a shared photo is a blemish, an unpublished post is lost
    // traffic — reresolve-dupe-heroes' rule) and the next night tries again.
    if (!DRY && data.draft !== true && data.heroImage?.url && !sharedWith) {
      data.draft = true;
      await writeFile(path, `---\n${yaml.dump(data, { lineWidth: -1, noRefs: true, sortKeys: false })}---\n${content}`, 'utf8');
      console.log(`  🚫 ${slug}: quarantined (draft) — no passing candidate (${cands.length} tried)`);
    } else if (sharedWith) {
      console.log(`  ⚠️  ${slug}: no distinct candidate passed (${cands.length} tried) — keeps the photo it shares with ${sharedWith}`);
    } else if (!data.heroImage?.url) {
      console.log(`  ⚠️  ${slug}: no candidate passed (${cands.length} tried) — stays live without a photo`);
    } else {
      console.log(`  ⚠️  ${slug}: no candidate passed vision (${cands.length} tried)`);
    }
  }
}

// Persist acquittals so a hero the patrol has cleared stops being re-queued.
if (!DRY && auditDirty && auditStore) {
  await writeAuditStore(auditStore, 'data/visual-audit.json');
  console.log(`\n⚖️  ${acquitted.length} previously-flagged hero(es) re-approved on review: ${acquitted.slice(0, 10).join(', ')}`);
}

// ── Seven empty nights: the search stops. NOTHING IS DELETED.
//
// This block used to delete the file, its translations, and add the slug to a
// 301 list. That is what happened to 92 posts on 2026-07-26, and measured
// against Search Console afterwards, the URLs killed that week had carried
// 39.9% of the site's impressions and 42.9% of its clicks in the five days
// before. Five of the top eight pages went with them — kuala-lumpur-muljil was
// ranking 4.9th and earning clicks the day it was removed. The next morning
// the site's average position fell from 12 to 57 and has not recovered.
//
// Deletion is irreversible and bought nothing: a quarantined post is already
// invisible, so removing the file changes no reader's experience and only
// destroys the option to fix it later. The clock now just stops. The post
// stays quarantined, the file stays in the repo, and a human decides.
//
// Deliberately NOT auto-publishing these either. A venue guide without a photo
// is a weak page — the reader wants to see the café — so publishing photoless
// is a judgement call per post, not a rule (owner, 2026-08-07). Events are the
// exception and have their own path (release-photoless-events.mjs): a reader
// searching an event wants the date, venue and tickets, all of which are on
// the page. For venues, the 22 quarantined posts that actually draw search
// impressions were released by hand; the other 86 draw none, so keeping them
// down costs nothing and leaves the photo hunt running.
const exhaustedNow = [];
for (const [slug, n] of Object.entries(retryCount)) {
  // Existence FIRST. The threshold check used to come before it, so a slug for a
  // post that no longer exists was only cleaned up once its count reached seven —
  // one that stopped at six stayed in the ledger for ever. None are in there
  // today, but the ledger should not be able to collect them.
  const p = `${POSTS}/${slug}.md`;
  if (!existsSync(p)) { delete retryCount[slug]; continue; }
  if (n < GIVE_UP_AFTER) continue;
  let fm;
  try { fm = matter(readFileSync(p, 'utf8')).data; } catch { continue; }
  // "live again" used to mean "delete the count", but a post published WITHOUT a
  // photo is live and still hunting. Clearing its count reset the clock every
  // night, so the nine photoless guides published on 2026-09-08 would have been
  // searched 30 nights out of 30, for ever. Only a post that actually HAS a hero
  // has succeeded.
  if (fm.draft !== true && fm.heroImage?.url) { delete retryCount[slug]; continue; }
  exhaustedNow.push(slug);
  console.log(`  ⏸️  ${slug}: no photo after ${n} nights — search paused, post kept (was: deleted)`);
}
if (!DRY) await writeFile(RETRY_FILE, JSON.stringify(retryCount, null, 1) + '\n', 'utf8');
if (!DRY) await writeFile(PERFORMER_PROOF, JSON.stringify(performerProof, null, 1) + '\n', 'utf8');

console.log(`\n📦 scanned ${scanned} target(s): ${fixed} fixed · ${undrafted} republished · ${unfixed} need venue-rewrite`);
if (rewriteList.length) console.log('REWRITE_LIST ' + rewriteList.join(','));
if (exhaustedNow.length) console.log('EXHAUSTED_LIST ' + exhaustedNow.join(','));
console.log(`ALT_SUMMARY fixed=${fixed} undrafted=${undrafted} unfixed=${unfixed} exhausted=${exhaustedNow.length} paused-skipped=${pausedSkipped}`);
