// Region tiles with no photo (concert-city regions whose only posts are
// photoless events — Arlington, East Rutherford, Pasay City…) render as dark
// gradient squares next to photographed neighbours (owner, 2026-08-09).
// This fills them with a CITY photo from Wikimedia Commons.
//
// Identity rules (photo-identity-commons): the file's own title or snippet
// must contain the city name; skyline/landmark searches only; safe licenses
// are guaranteed by srnamespace=6 on Commons plus the license check below.
// Output: data/region-covers.json { "<region>": { url, credit } } — consumed
// as a FALLBACK by the tile pickers; a region that later gains a real post
// hero wins over this table automatically.
//
//   node scripts/backfill-region-covers.mjs           # fill missing regions
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import './lib/env.mjs';
import { cleanCommonsUrl, bannerShaped } from './lib/commons.mjs';
import { verifyHeroImage } from './lib/vision-check.mjs';
import { REJECTS_FILE, wasRejected, rememberRejection, pruneRejections } from './lib/city-hero-rejects.mjs';

const OUT = fileURLToPath(new URL('../data/region-covers.json', import.meta.url));
const API = 'https://commons.wikimedia.org/w/api.php';
// Commons' LicenseShortName uses SPACES ("CC BY-SA 4.0"), and the old
// hyphen-only /cc-by/ silently rejected every such file — Gardena had four
// perfectly licensed candidates and this filter turned all of them away
// (2026-08-14, third diagnosis round of one dark tile). Accept either form.
const OK_LICENSE = /cc[\s-]by|cc0|\bpd\b|public domain/i;

// region -> [search terms]. Country in the query keeps "George Town" from
// matching the wrong continent.
const TARGETS = {
  // 12-01: the hub's only guide is BTS at AT&T Stadium — Arlington, TEXAS. These
  // terms said Virginia, so the tile showed the Rosslyn skyline over a Texas show.
  'Arlington': ['AT&T Stadium Arlington Texas', 'Arlington Texas Entertainment District', 'Arlington Texas city hall'],
  // 2026-11-13: 두 지역의 유일한 대표사진이 사진 검수에서 빠졌다(페르가나=다른 도시의 동상, 불로뉴비양쿠르=4:1 띠).
  // 랜드마크 먼저 — 도시명 단독 검색은 인물 사진과 박물관 새알 표본을 물어왔다(비전이 걸렀다).
  'Boulogne-Billancourt': ['La Seine Musicale Boulogne-Billancourt', 'Hôtel de ville de Boulogne-Billancourt', 'Boulogne-Billancourt Seine'],
  'Fergana': ['Ferghana State University', 'Fergana city park Uzbekistan', 'Fergana Valley landscape'],
  'Bocaue': ['Bocaue Bulacan', 'Bocaue church Philippines'],
  // 2026-09-10: 마스카라 축제 글 한 편이 이 도시의 전부이고 사진이 없어 타일이 검게 났다.
  // 랜드마크 먼저, 도시명 마지막 — Gardena 교훈(일반 검색이 얼굴 클로즈업을 물어온다).
  'Bacolod': ['San Sebastian Cathedral Bacolod', 'Bacolod City Government Center', 'Bacolod MassKara Festival', 'Bacolod City Negros Occidental'],
  'Chandigarh': ['Chandigarh Rock Garden', 'Chandigarh Capitol Complex'],
  'Downtown Dubai': ['Downtown Dubai skyline', 'Burj Khalifa Downtown Dubai', 'Dubai Fountain Downtown'],
  'East Rutherford': ['MetLife Stadium exterior', 'MetLife Stadium aerial view', 'East Rutherford New Jersey'],
  // Landmark/scenery terms only: the generic "Gardena California" search
  // returned a Cinco de Mayo parade close-up — genuinely Gardena, but many
  // identifiable private faces (children included) and no sense of place, so
  // it was rejected on manual review (2026-08-13). If none of these match,
  // the honest dark-tile warning stays until Commons has a usable photo.
  'Gardena': ['Gardena Willows Wetland Preserve', 'Gardena City Hall California', 'Gardena Boulevard California'],
  'George Town': ['George Town Penang street', 'George Town Penang'],
  'Jumeirah': ['Jumeirah Beach Dubai', 'Burj Al Arab Jumeirah Dubai', 'Jumeirah Dubai coastline'],
  'Le Castellet': ['Circuit Paul Ricard Le Castellet', 'Le Castellet Var France'],
  'Nantou': ['Sun Moon Lake Nantou', 'Sun Moon Lake Taiwan', 'Nantou County'],
  // 'New York City' removed 2026-08-09: it was a spelling-twin of the real
  // "New York" region (18 posts, plenty of photos) — the post was re-tagged.
  'Pasay City': ['Mall of Asia Pasay', 'SM Mall of Asia Manila Bay', 'Pasay skyline'],
  // 2026-09-17: 이 도시의 유일한 라이브 글이 사진 없는 공연 글(Zara Larsson)이라 타일이 검게 났다.
  // 랜드마크 먼저 — Bacolod·Gardena 교훈(도시명 단독 검색은 사람 얼굴이나 엉뚱한 곳을 물어온다).
  'Quezon City': ['Quezon Memorial Shrine', 'Quezon City Hall Philippines', 'University of the Philippines Diliman Oblation', 'Araneta Coliseum Quezon City'],
  'Saint-Cloud': ['Parc de Saint-Cloud fountain', 'Domaine national de Saint-Cloud', 'Saint-Cloud Seine'],
  'Shenzhen': ['Shenzhen skyline', 'Shenzhen Ping An Finance Centre'],
  'Taitung': ['Sanxiantai Taitung', 'Taitung coastline Taiwan', 'Taitung County'],
  // 2026-09-08: one photoless comic-con guide is the whole region, so the tile
  // rendered dark. Landmark terms first, city name last.
  'Tangerang': ['Tangerang Banten Indonesia', 'Tangerang city skyline', 'Tangerang landmark'],
  'Wuhan': ['Yellow Crane Tower Wuhan photograph', 'Wuhan skyline 2020', 'Wuhan Yangtze'],
};

const table = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};

// Picks a human removed, by file title. The city hubs began opening on these
// covers on 2026-10-20 and the first look found seven of thirty-nine wrong:
// Motegi was a photo of Japan's foreign minister Motegi Toshimitsu with
// Bolsonaro, Indian Wells a 1747 map of the Carolinas, Alicante a building in
// Singapore, San Sebastián a church in the Azores, Lucca an engraved map,
// Saint-Cloud a Munch painting, Klang a Kuala Lumpur road. Each slipped through
// a check below that has since been tightened; this list keeps the exact files
// out even if a looser rule ever comes back.
const REJECTED = new Set([
  'File:Brazil President Jair Bolsonaro with Motegi Toshimitsu, Japan Minister of Foreign Affairs of Japan.jpg',
  'File:1747 Bowen Map of the Southeastern United States (Carolina, Georgia, Florida) - Geographicus - CarolinaGeorgia-bowen-1747.jpg',
  'File:Ten Square, Landmark of Good, Singapur, 2023-08-17, DD 97.jpg',
  'File:Iglesia de San Sebastián, Ponta Delgada, isla de San Miguel, Azores, Portugal, 2020-07-29, DD 117-119 HDR.jpg',
  'File:Das gros hertzogthum Florentz und die Republic Lucca - gestochen und su finden bey Johann George Schreibern in Leipzig. (to (IA dr das-gros-hertzogthum-florentz-und-die-republic-lucca-gestochen-und-su-fin-11208028).jpg',
  'File:Edvard Munch - The Seine at Saint-Cloud - Google Art Project.jpg',
  'File:Jalan Klang Lama (Malaysia Federal Highway 2), Taman Skyline 20240221 113002.jpg',
]);
for (const [region, v] of Object.entries(table)) if (REJECTED.has(v?.source)) delete table[region];

// The words a file name must not be matched on: the generic halves of the
// auto-discovered queries ("landmark", "skyline", the country) matched
// "Ten Square, Landmark of Good, Singapur" for Alicante and "…Southeastern
// United States…" for Indian Wells.
const GENERIC = new Set(['landmark', 'skyline', 'city', 'hall', 'county', 'coastline', 'street', 'photograph', 'exterior', 'aerial', 'view',
  'united', 'states', 'kingdom', 'republic', 'philippines', 'indonesia', 'malaysia', 'thailand', 'vietnam', 'taiwan', 'japan', 'china', 'india',
  'france', 'spain', 'italy', 'germany', 'korea', 'south', 'north', 'california', 'virginia', 'jersey']);
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[Đđ]/g, 'd').toLowerCase().replace(/[-_,.()]/g, ' ').replace(/\s+/g, ' ').trim();

// A hand-written TARGETS table cannot keep up with the tour calendar. Every
// time the event discovery adds a concert city whose only guide is a photoless
// show, that city's tile goes black and the design audit asks a human to come
// and add three search terms — Quezon City on 2026-09-17 was the sixth. So the
// script now finds the dark tiles itself: any region with live posts, no post
// hero among them, and no entry here yet. The queries are the safest general
// shape we know (landmark words first, bare city name last), and every pick
// still has to pass the same identity, date, medium and licence checks below.
// TARGETS stays, and wins, because a hand-picked landmark beats a guess.
const regionCountry = new Map();
function darkRegions() {
  const DIR = 'src/content/posts';
  const byRegion = new Map();
  for (const f of readdirSync(DIR)) {
    if (!f.endsWith('.md')) continue;
    const raw = readFileSync(join(DIR, f), 'utf8');
    const head = raw.slice(0, raw.indexOf('\n---', 3));
    if (/^draft:\s*true/m.test(head)) continue;
    const region = head.match(/^region:\s*["']?(.+?)["']?\s*$/m)?.[1];
    if (!region) continue;
    const country = head.match(/^country:\s*["']?(.+?)["']?\s*$/m)?.[1] || '';
    const r = byRegion.get(region) || { hero: false, country };
    if (/^\s+url:\s*\S/m.test(head.split(/^heroImage:/m)[1] || '')) r.hero = true;
    byRegion.set(region, r);
  }
  const out = {};
  for (const [region, r] of byRegion) {
    regionCountry.set(region, r.country);
    if (r.hero || table[region] || TARGETS[region]) continue;
    out[region] = [
      `${region} ${r.country} landmark`,
      `${region} ${r.country} city hall`,
      `${region} ${r.country} skyline`,
      `${region} ${r.country}`,
    ];
  }
  return out;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Wikimedia's UA policy wants a CONTACT in the string; the bare
// 'WanderAtlasBot/1.0 (region-covers)' UA earned a sustained 429 ban on
// 2026-08-14 — two full runs reported every unfilled region as "no verifiable
// city photo found" when not one search had actually been answered.
const UA = 'WanderAtlasBot/1.0 (https://wanderatlasguides.com; region-covers)';
let throttled = false; // any get() that exhausted its retries on non-JSON
const get = async (params) => {
  const u = new URL(API);
  for (const [k, v] of Object.entries({ format: 'json', ...params })) u.searchParams.set(k, v);
  // Commons rate-limits bursts (and answers with PLAIN TEXT, not JSON — the
  // first run died parsing "You are making too many requests"). Pace + retry.
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(1500);
    const r = await fetch(u, { headers: { 'user-agent': UA } });
    const text = await r.text();
    try { return JSON.parse(text); } catch { await sleep(8000 * (attempt + 1)); }
  }
  throttled = true;
  return null;
};

let rejects = {}; try { rejects = JSON.parse(readFileSync(REJECTS_FILE, 'utf8')); } catch {}
let rejectsChanged = pruneRejections(rejects);
const auto = darkRegions();
if (Object.keys(auto).length) console.log(`auto-discovered dark tile(s): ${Object.keys(auto).join(', ')}`);
for (const [region, queries] of Object.entries({ ...TARGETS, ...auto })) {
  if (table[region]) { console.log(`= ${region} (already set)`); continue; }
  let picked = null;
  let visionLeft = 5; // looks per region
  const coverKey = `cover:${region}`;
  let unseen = false; // vision could not look at all (no key, outage)
  const looked = new Set(); // one look per file: three queries return the same first files (Codex, 11-13)
  for (const q of queries) {
    const s = await get({ action: 'query', list: 'search', srsearch: `${q} filetype:bitmap`, srnamespace: 6, srlimit: 8 });
    for (const hit of s?.query?.search ?? []) {
      const title = hit.title;
      if (looked.has(title)) continue;
      if (!/\.(jpe?g|png|webp)$/i.test(title)) continue;
      // A city tile must show the city TODAY, as a photograph. The first run
      // picked "Tour de France entering St. Cloud, 1925" (a century-old B&W
      // press photo) and "Anonymous-Yellow Crane Tower" (a classical painting
      // scan) — accurate names, wrong images (caught by eye 2026-08-09).
      // No word boundary on purpose: "c1845" (circa-dates on painting scans)
      // slipped past \b(18|19)\d{2}\b and put an 1845 château engraving on the
      // Saint-Cloud tile (second catch, 2026-08-09).
      // 1[5-9]xx, not just 18xx/19xx: a "1747 … Map" sat on Indian Wells.
      if (REJECTED.has(title) || /1[5-9]\d{2}/.test(title)) continue;
      if (/anonymous|painting|engraving|drawing|lithograph|postcard|woodcut|\bmaps?\b|art project|gestochen|illustration|\bprint\b/i.test(title)) continue;
      // A city tile is a place, not people: "…President … with Motegi Toshimitsu, … Minister…".
      if (/president|minister|prime|governor|mayor|meeting|portrait|\bwith\b|ceremony|visit/i.test(title)) continue;
      // identity: the FILE NAME must carry the WHOLE city name (not its first
      // word — "San" Sebastián, "Klang" Lama), or a landmark word from a
      // hand-written TARGETS query; generic query words never count.
      const norm = fold(title);
      const city = fold(region);
      const hand = TARGETS[region] ?? [];
      const landmark = hand.some((qq) => fold(qq).split(' ').some((w) => w.length > 5 && !GENERIC.has(w) && !fold(region).split(' ').includes(w) && norm.includes(w)));
      if (!new RegExp(`(^| )${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`).test(norm) && !landmark) continue;
      // The same spelling elsewhere: "Iglesia de San Sebastián, Ponta Delgada, … Azores, Portugal".
      const country = regionCountry.get(region) ?? '';
      const OTHER = /portugal|azores|singapur|singapore|brasil|brazil|mexico|argentina|chile|colombia|peru|philippines|usa|united states|canada|australia/;
      const own = fold(country);
      const m = norm.match(OTHER);
      if (m && !own.includes(m[0]) && !(own === 'united states' && /usa|united states/.test(m[0]))) continue;
      const info = await get({
        action: 'query', titles: title, prop: 'imageinfo',
        iiprop: 'url|size|extmetadata', iiurlwidth: 1280,
      });
      const page = Object.values(info?.query?.pages ?? {})[0];
      const ii = page?.imageinfo?.[0];
      if (!ii || (ii.width ?? 0) < 1280) continue;
      // A cover is a banner: neither a portrait nor a skyline strip (2026-11-13).
      if (!bannerShaped(ii.width, ii.height)) continue;
      const lic = ii.extmetadata?.LicenseShortName?.value ?? '';
      if (!OK_LICENSE.test(lic)) continue;
      const artist = (ii.extmetadata?.Artist?.value ?? '').replace(/<[^>]+>/g, '').trim();
      // Someone has to LOOK. The name test above passed a museum's bird-egg
      // specimen ("Emberiza leucocephalos MHNT.ZOO… Fergana Uzbekistan") as
      // the Fergana tile and a group portrait as Banlung's, the night both
      // regions lost their only hero (owner photo review 2026-11-13). Vision
      // fails closed: no key or an outage leaves the tile dark and says so.
      const coverUrl = cleanCommonsUrl(ii.thumburl ?? ii.url);
      // A file vision turned down for this tile stays turned down for 30 days
      // (lib/city-hero-rejects): without it every night spent its five looks on
      // the same specimens and never reached the sixth file.
      if (wasRejected(rejects, coverKey, coverUrl)) continue;
      if (visionLeft-- <= 0) break;
      looked.add(title);
      const vis = await verifyHeroImage({
        url: coverUrl, name: `a view of ${region}`, region, country: regionCountry.get(region) ?? '',
        category: 'present-day city, landscape or landmark view that would make an attractive banner (not a museum specimen, animal, vehicle, product or close-up, not an interior, not a photo whose main subject is people, not an archival photo)',
      });
      if (!vis.ok) { console.log(`  · ${region}: ${title.slice(5, 60)} — vision: ${String(vis.reason).slice(0, 70)}`); if (/no-api-key|unavailable/i.test(String(vis.reason))) unseen = true; else if (rememberRejection(rejects, coverKey, coverUrl, vis.reason)) rejectsChanged = true; continue; }
      picked = {
        // cleanCommonsUrl: imageinfo thumburls arrive with utm_* attribution
        // params that content blockers cancel — the exact defect repaired on
        // 477 posts (2026-08-10); this writer was the last one not using it.
        url: coverUrl,
        credit: `Photo: ${artist || 'Wikimedia Commons'} (${lic})`,
        source: title,
      };
      break;
    }
    if (picked) break;
  }
  if (picked) { table[region] = picked; console.log(`✓ ${region} ← ${picked.source}`); }
  // "no photo exists" and "the API stopped answering" are different verdicts:
  // conflating them cost two diagnosis rounds on 2026-08-14, when a 429 ban
  // made every unfilled region read as photo-less.
  else if (throttled) console.log(`⚠ ${region} — API throttled mid-search, result unknown (retry later)`);
  else if (unseen) console.log(`⚠ ${region} — vision could not look (no key or outage), nothing placed`);
  else console.log(`✗ ${region} — no verifiable city photo found`);
}
writeFileSync(OUT, JSON.stringify(table, null, 2) + '\n');
if (rejectsChanged) writeFileSync(REJECTS_FILE, JSON.stringify(rejects, null, 1) + '\n');
console.log(`\n${Object.keys(table).length} region cover(s) in data/region-covers.json`);
