// Daily social material: pick one published post, have Claude write (a) 3
// short Threads snippet options and (b) an Instagram caption — all grounded
// ONLY in that post's text (no invented facts) — plus compose a 1080×1350
// Instagram image (hero + scrim + title, pinterest-publish style). Everything
// is Telegrammed to the owner (Korean wrapper) for copy-paste during the
// account warm-up phase. State in data/threads-daily.json avoids repeats.
// Without TELEGRAM_* env (local runs) it prints/saves previews instead.
import './lib/env.mjs';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import yaml from 'js-yaml';
import sharp from 'sharp';
import { upright } from './lib/upright.mjs';
import { commonsCandidates } from './lib/commons.mjs';
import { venuePhotoCandidates } from './lib/photo-sources.mjs';
import { verifyGalleryImage } from './lib/vision-check.mjs';
import { r2Put, pickThreadsOption } from './lib/meta-social.mjs';
import { runSocialPublish, socialEnabled } from './lib/social-publish-step.mjs';
import { imageFetch } from './lib/image-fetch.mjs';
import { socialCover, grade } from './lib/social-cover.mjs';
import { sendTelegram, sendTelegramForm, telegramCreds } from './lib/telegram.mjs';
import { buildIgCaption } from './lib/ig-caption.mjs';
import { newCardAllowed } from './lib/social-window.mjs';
import { warnedPlaces } from './lib/travel-alerts.mjs';

const POSTS_DIR = 'src/content/posts';
const STATE_FILE = 'data/threads-daily.json';
const SITE = 'https://wanderatlasguides.com';
const MODEL = process.env.WRITER_MODEL || 'claude-sonnet-5';

const state = (() => {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { return { used: [] }; }
})();

// GitHub does not guarantee a scheduled run. On 2026-08-07 this job simply did
// not fire — six consecutive days at 08:2x KST, then nothing — and the owner
// noticed the missing message before any checker did. The workflow therefore
// asks three times a morning instead of once, and this guard is what keeps that
// from sending three different posts: the day's material goes out once, on
// whichever attempt actually runs.
//
// KST, not UTC: the schedule is 22:25 UTC precisely so it lands at 07:25 the
// NEXT day in Seoul, so a UTC date would flip in the middle of the run window
// and let a second attempt through.
const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const FORCE = process.argv.includes('--force');
// --dry (with --slug): build one post's slides and report how many real photos
// it got, then stop — nothing is uploaded, sent, posted or saved. The way to
// check a carousel change without a public post.
const DRY = process.argv.includes('--dry');
if (!FORCE && !DRY && state.lastSentDay === kstDay()) {
  // Material went out on an earlier attempt. The three-a-morning schedule now
  // ALSO carries the auto-posting (2026-08-27), so a later attempt's job is to
  // retry whatever channel has not posted yet — never to make new material.
  if (socialEnabled() && state.material?.day === kstDay()) {
    const { failed } = await runSocialPublish(state);
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
    if (failed.length) {
      // State is saved (successes are recorded); NOW the job may go red so
      // job-failure-alert fires — a green job over a failed post was the
      // 2026-08-27 audit's "worst combination".
      console.error(`social publish failed: ${failed.join(' · ')}`);
      process.exit(1);
    }
  }
  console.log(`already sent today (${state.lastSentDay}) — skipping. Use --force to override.`);
  process.exit(0);
}

// A new card only in the morning, 07:00–13:59 KST = 05:00–11:59 Vietnam
// (lib/social-window.mjs): GitHub's backup crons arrive 10–15 h late, just
// after midnight KST, and used to post the day's card at night in Vietnam.
if (!FORCE && !DRY && !newCardAllowed()) {
  console.log('outside the morning window (05:00–11:59 Vietnam) — no new card from this run. Use --force to override.');
  process.exit(0);
}

// -------- pick an unused, published post --------
// A social card is the site's most exposed surface, so it needs a STRICTER
// bar than "published": on 2026-08-16 the draw landed on "Local Restaurant
// in Gangneung" — a topic post with no venue behind it — wearing a
// Foursquare photo of a potato-soap gift shop, and the caption sang about
// sundubu. Nothing was wrong by the site's rules (the post was live, the
// photo passed vision for a "restaurant in Gangneung"); the card was still
// unpostable. So a card candidate must (a) be ABOUT something — a named
// place (place.name) or an event — never a "Local X in City" topic post,
// (b) carry a hero the visual audit has actually judged MATCH, and
// (c) not have a title that is a generic noun phrase.
const auditStore = (() => { try { return JSON.parse(readFileSync('data/visual-audit.json', 'utf8')); } catch { return {}; } })();
const GENERIC_TITLE = /^(local|best|top|hidden|popular|trendy|famous|traditional)\s+(restaurant|cafe|market|spot|gem|food|place|attraction|sight)s?\s+in\s+/i;
const cardEligible = (slug, fm) => {
  if (fm?.draft) return false;
  // A post the repo has flagged is never social material, whatever its draft
  // flag says. On 2026-09-07 this picker chose "Christina Aguilera Live (Abu
  // Dhabi)" — heldReason: cancelled, because the organiser called the show off —
  // and posted it to Threads AND Instagram. A card is the most public surface we
  // have, and it advertised a concert that is not happening.
  if (fm?.heldReason) return false;
  const title = String(fm?.title || '').split(':')[0].trim();
  if (GENERIC_TITLE.test(title)) return false;
  if (fm?.category !== 'event' && !fm?.place?.name) return false;
  const url = fm?.heroImage?.url;
  if (!url) return false;
  const v = auditStore[`${slug}\x01${url}`];
  return !!v && v.verdict === 'MATCH';
};
const files = readdirSync(POSTS_DIR).filter(f => f.endsWith('.md'));
const candidates = [];
const warned = warnedPlaces(); // no card that sends people to a place under a travel warning
let ineligible = 0;
for (const f of files) {
  const raw = readFileSync(join(POSTS_DIR, f), 'utf8');
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) continue;
  let fm;
  try { fm = yaml.load(m[1]); } catch { continue; }
  const slug = f.replace(/\.md$/, '');
  if (!cardEligible(slug, fm) || warned.has(fm.country)) { if (!fm?.draft) ineligible++; continue; }
  if (state.used.includes(slug)) continue;
  candidates.push({ slug, fm, body: m[2] });
}
console.log(`card pool: ${candidates.length} eligible (${ineligible} live posts skipped — no named place, generic title, or hero not audit-MATCH)`);
if (!candidates.length) { state.used = []; console.log('backlog cycled — resetting'); }
const pool = candidates.length ? candidates : files.map(f => {
  const raw = readFileSync(join(POSTS_DIR, f), 'utf8');
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  return m ? { slug: f.replace(/\.md$/, ''), fm: yaml.load(m[1]), body: m[2] } : null;
}).filter(p => p && cardEligible(p.slug, p.fm) && !warned.has(p.fm.country)); // same bar when the backlog cycles
// `--slug=x` picks one post instead of drawing at random. The carousel bugs are
// only visible in the finished image, and re-rolling the dice hoping to land on
// the broken post again is no way to check a fix.
// Read from disk, not from `pool` — the pool excludes posts already used, and a
// post you want to re-check is by definition one that already went out.
const wanted = (process.argv.find((a) => a.startsWith('--slug=')) || '').slice(7);
let forced = null;
if (wanted && files.includes(`${wanted}.md`)) {
  const m = readFileSync(join(POSTS_DIR, `${wanted}.md`), 'utf8')
    .match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (m) forced = { slug: wanted, fm: yaml.load(m[1]), body: m[2] };
}
if (wanted && !forced) { console.error(`--slug=${wanted} not found among published posts`); process.exit(1); }
// Upcoming events first (2026-08-28 audit): events are the site's best-
// performing class and their demand is TIME-BOUND — a card for a show six
// weeks out rides real search and social chatter; a random pagoda does not.
// Window 2-8 weeks: closer than 2 weeks the post has little runway on a slow
// social account, further than 8 nobody is planning yet. Uniform random
// within the window (and over the whole pool as fallback) so repeat days
// don't hammer one event.
const soon = pool.filter((p) => {
  if (p.fm.category !== 'event' || !p.fm.eventStartDate) return false;
  const days = (new Date(p.fm.eventStartDate).getTime() - Date.now()) / 86400e3;
  return days >= 14 && days <= 56;
});
// 60/40, not always-event: place posts are the highest-CTR class and starve
// if events monopolize the daily slot whenever the window is non-empty.
const useEvent = soon.length > 0 && Math.random() < 0.6;
const drawFrom = useEvent ? soon : pool;
const post = forced || drawFrom[Math.floor(Math.random() * drawFrom.length)];
if (!forced) console.log(`pick: ${useEvent ? 'event-weighted' : 'uniform'} (${soon.length} upcoming event card(s) in window)`);
const { title, country, region, description } = post.fm;
console.log(`post: ${post.slug}`);

// -------- write snippets (grounded in the post only) --------
const client = new Anthropic({ maxRetries: 6 });
const prompt = `You write Threads (Meta) posts for Wander Atlas, a travel guide site.
Below is one published article. Write EXACTLY 3 alternative Threads post options in ENGLISH, using ONLY facts that appear in the article — never invent names, numbers, times, or claims.

Rules:
- Option A "TIP": one practical, specific traveler tip from the article.
- Option B "HOOK": an intriguing detail/atmosphere hook that makes people curious about the place.
- Option C "QUESTION": an engaging question to readers, seeded with a detail from the article.
- Each option: 1-3 short sentences, under 260 characters, no hashtags, no links, no emoji spam (0-1 emoji ok), casual-but-informed tone.
- After each English option, add one short Korean line translating/summarizing it (prefix "KO:").

ARTICLE TITLE: ${title}
LOCATION: ${region}, ${country}
SUMMARY: ${description}
BODY:
${post.body.slice(0, 4500)}

Finally add option IG: an Instagram caption for the same article — 2-3 engaging English sentences (grounded in the article only), then a line break, then 2-3 specific hashtags for the place or event (no generic #travel). No links. Under 500 characters.

Respond in exactly this format:
A: <english>
KO: <korean>
B: <english>
KO: <korean>
C: <english>
KO: <korean>
IG: <english caption with hashtags>`;

let snippets;
try {
  const msg = await client.messages.create({
    model: MODEL, max_tokens: 700,
    messages: [{ role: 'user', content: prompt }],
  });
  snippets = msg.content.find(b => b.type === 'text')?.text?.trim();
  if (!snippets) throw new Error('no text block in response');
} catch (e) {
  console.error('writer failed, falling back to description:', e.message);
  snippets = `A: ${description}\nKO: (자동 문구 생성 실패 — 글 요약을 그대로 실었습니다)\nIG: ${description}`;
}

// -------- split IG caption out of the response --------
const igMatch = snippets.match(/\nIG:\s*([\s\S]*)$/);
const igCaptionRaw = igMatch ? igMatch[1].trim() : '';
const threadsPart = igMatch ? snippets.slice(0, igMatch.index).trim() : snippets;
// Kept in the run log: a card shipped with a lone '#' once and there was
// nothing to diagnose from (2026-08-22).
console.log('IG caption (raw from writer):\n' + igCaptionRaw);

// Hashtags are built from the post's own record, at most five — see lib/ig-caption.
const igCaption = buildIgCaption(igCaptionRaw, post.fm, region, country);

// -------- compose Instagram image (1080×1350, pinterest-publish style) --------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
function wrapTitle(t, maxChars = 22, maxLines = 3) {
  const words = String(t).split(/\s+/); const lines = []; let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= maxChars) cur = (cur + ' ' + w).trim();
    else { if (cur) lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/.{2}$/, '') + '…'; }
  return lines;
}
let igImage = null;
try {
  let heroUrl = post.fm.heroImage?.url;
  if (heroUrl) {
    if (heroUrl.startsWith('/')) heroUrl = SITE + heroUrl;
    // Heroes are stored as 1920px-wide Wikimedia thumbnails, sized for an article
    // where they run wide and short. This card is 1080x1350 PORTRAIT, so a
    // landscape hero gets scaled up on the height axis and lands soft — ask for
    // a bigger render to survive the crop.
    // Wikimedia serves a FIXED ladder of widths and rejects everything else, so
    // 2600 was never going to work: it 400'd on every file, not just the small
    // ones, and this only ever produced a card because of the fallback below.
    // 3840 is the next real rung above 1920; originals smaller than that still
    // 400 (no upscaling), which the fallback below covers.
    const bigUrl = heroUrl.replace(/\/(\d{2,4})px-/, (m, w) => (Number(w) < 3840 ? '/3840px-' : m));
    let res = await imageFetch(bigUrl);
    if (!res.ok && bigUrl !== heroUrl) res = await imageFetch(heroUrl);
    if (!res.ok) throw new Error(`hero fetch ${res.status}`);
    const heroBuf = await upright(Buffer.from(await res.arrayBuffer()));
    // 2026-10-18: the owner's reference covers — centred display title, small
    // labels, subject in front of the title, film grade (lib/social-cover).
    // The old bottom-scrim card below stays as the fallback.
    try {
      const c = await socialCover(heroBuf, {
        title: title.replace(/:.*$/, '').trim(), region, country,
        lat: Number(post.fm.place?.lat), lng: Number(post.fm.place?.lng), seed: post.slug,
      });
      igImage = c.buf;
      console.log(`cover: ${JSON.stringify(c.meta)}`);
    } catch (e) { console.error('social cover failed — old card:', e.message); }
    if (!igImage) {
    const W = 1080, H = 1350;
    const base = await sharp(heroBuf).resize(W, H, { fit: 'cover', position: 'attention' }).toBuffer();
    const lines = wrapTitle(title.replace(/:.*$/, '')); // 짧은 제목만 (콜론 뒤 절삭)
    const lineH = 84;
    const textTop = H - 170 - lines.length * lineH;
    const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
      <defs><linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.82"/>
      </linearGradient></defs>
      <rect x="0" y="${textTop - 240}" width="${W}" height="${H - textTop + 240}" fill="url(#scrim)"/>
      <!-- 브랜드 핀 (좌상단) -->
      <g transform="translate(48,48) scale(2.1)">
        <path fill="#c8443a" d="M16 2.6 A 10.8 10.8 0 0 1 26.8 13.4 C 26.8 19.3 21.9 23.2 16 30.2 C 10.1 23.2 5.2 19.3 5.2 13.4 A 10.8 10.8 0 0 1 16 2.6 Z"/>
        <circle cx="16" cy="13.4" r="7.7" fill="#e8a13c"/><circle cx="16" cy="13.4" r="6.6" fill="#f6f1e6"/>
        <path fill="#c8443a" d="M16 8.6 L17 12.4 L20.8 13.4 L17 14.4 L16 18.2 L15 14.4 L11.2 13.4 L15 12.4 Z"/>
      </g>
      <text x="64" y="${textTop - 40}" font-family="DejaVu Sans, sans-serif" font-size="32" font-weight="600" fill="#f5d9a8" letter-spacing="4">${esc((region + ' · ' + country).toUpperCase())}</text>
      ${lines.map((l, i) => `<text x="64" y="${textTop + 34 + i * lineH}" font-family="DejaVu Serif, serif" font-size="70" font-weight="700" fill="#ffffff">${esc(l)}</text>`).join('\n')}
      <text x="64" y="${H - 56}" font-family="DejaVu Sans, sans-serif" font-size="32" fill="#e8e2d5">wanderatlasguides.com</text>
    </svg>`;
    igImage = await sharp(base).composite([{ input: Buffer.from(overlay) }]).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
    }
  }
} catch (e) { console.error('ig image compose failed (텍스트만 발송):', e.message); }

// -------- carousel: extra REAL photos of the same place + a closing brand card --------
// Posts carry only a hero (465 of 480 have an empty gallery), so the extra slides
// are sourced here, at material time, and put through the same vision gate the
// site uses. Anything that fails simply doesn't become a slide — a 2-slide
// carousel is fine, a wrong photo is not.
const IG_W = 1080, IG_H = 1350;
const fetchBuf = async (u) => {
  const r = await fetch(u, { headers: { 'User-Agent': 'WanderAtlasBot/1.0 (https://wanderatlasguides.com)' } });
  if (!r.ok) throw new Error(`fetch ${r.status}`);
  return upright(Buffer.from(await r.arrayBuffer()));
};

// Small corner pin so a reposted slide still carries the brand, without putting
// text over the photo (the owner asked for the photos themselves to shine).
const CORNER_PIN = `<svg xmlns="http://www.w3.org/2000/svg" width="${IG_W}" height="${IG_H}">
  <g transform="translate(${IG_W - 104},${IG_H - 116}) scale(2.0)" opacity="0.92">
    <path fill="#c8443a" d="M16 2.6 A 10.8 10.8 0 0 1 26.8 13.4 C 26.8 19.3 21.9 23.2 16 30.2 C 10.1 23.2 5.2 19.3 5.2 13.4 A 10.8 10.8 0 0 1 16 2.6 Z"/>
    <circle cx="16" cy="13.4" r="7.7" fill="#e8a13c"/><circle cx="16" cy="13.4" r="6.6" fill="#f6f1e6"/>
    <path fill="#c8443a" d="M16 8.6 L17 12.4 L20.8 13.4 L17 14.4 L16 18.2 L15 14.4 L11.2 13.4 L15 12.4 Z"/>
  </g></svg>`;

// Slide 1 is the post's hero, which is chosen to head an article rather than to
// open a carousel: "Chicago from under the Cloud Gate" is a fine article image
// and a poor first slide, because the sculpture is not in it. Nothing here can
// fix that — it is the hero pipeline's job — but the extra slides must at least
// not repeat the failure.
const slides = [];      // { buf, credit }
const slideCredits = [];
if (igImage) { slides.push(igImage); if (post.fm.heroImage?.credit) slideCredits.push(post.fm.heroImage.credit); }

try {
  const heroUrl = post.fm.heroImage?.url || '';
  // place.name is whatever the maps lookup returned, which is sometimes the
  // STREET rather than the place: Cheongsapo village came back "Cheongsapo-ro",
  // and searching a road name for photos found nothing. The title names the
  // place, so fall back to it whenever place.name looks like an address.
  const titleName = String(title).split(/[:—]/)[0].trim();
  const rawName = post.fm.place?.name || '';
  // Only when the name ENDS in a road word. An earlier, looser test also caught
  // "Daegu 83 Tower" and "CHAI OF THE TIGER (Indian Street Food)", which are the
  // actual names of the places.
  const looksLikeStreet = /(-(ro|gil|daero)|\b(street|road|avenue|lane|boulevard))\s*$/i.test(rawName);
  const venueName = !rawName || looksLikeStreet ? titleName : rawName;
  // Landmarks/areas: Commons usually has several free shots of the same subject.
  // Featured/quality-assessed Commons files first: when the pool has a shot the
  // Wikimedia community itself flagged as excellent, it should lead.
  const rank = (arr) => arr.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
  const at = post.fm.place?.lat && post.fm.place?.lng
    ? { lat: post.fm.place.lat, lng: post.fm.place.lng } : null;
  const isEvent = post.fm.category === 'event';
  const seen = new Set([heroUrl]);
  const added = {};
  // Owner's spec (2026-07-31): 2-3 place photos + the closing name card.
  // The title card is place photo #1, so up to two more real shots join it —
  // a tighter set reads better than five slides of diminishing quality.
  const addFrom = async (label, cands, judge) => {
    for (const c of cands) {
      if (slides.length >= 3) break;           // 3 place photos + name card = 4 slides
      if (!c.url || seen.has(c.url)) continue;
      seen.add(c.url);
      let v;
      try {
        v = await verifyGalleryImage({ url: c.url, heroUrl, region, country, ...judge });
      } catch { continue; }
      if (!v?.ok) continue;
      try {
        // Same film grade as the cover so the carousel reads as one set.
        const buf = await sharp(await grade(await fetchBuf(c.url)))
          .composite([{ input: Buffer.from(CORNER_PIN) }])
          .jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
        slides.push(buf);
        if (c.credit) slideCredits.push(c.credit);
        added[label] = (added[label] || 0) + 1;
      } catch { /* skip unreadable image */ }
    }
  };
  const tryCommons = async (q, subject, near, opts) =>
    rank(await commonsCandidates(q, 8, subject, near, opts)).map((c) => ({ url: c.url, credit: c.credit }));

  // The post's own gallery first: those photos already passed the site's
  // photo pipeline for this very place (Manly, Fukuoka 11-16 went out with one
  // photo while its gallery held another). Still judged by the same gate.
  const ownGallery = (Array.isArray(post.fm.gallery) ? post.fm.gallery : [])
    .map((g) => ({ url: String(g?.url || '').trim(), credit: g?.credit || '' }))
    .filter((g) => /^https:\/\//.test(g.url));
  if (ownGallery.length) {
    await addFrom('gallery', ownGallery,
      { name: venueName, category: post.fm.category, eventMode: isEvent });
  }

  if (isEvent) {
    // EVENT posts search without the town and without the subject-name test:
    // uploaders tag riders and circuits, not municipalities — "MotoGP … Alcañiz"
    // returned one usable file while the bare event name returns pages of them.
    // The event-mode vision gate still judges every candidate.
    //
    // 2026-12-12: 9 of the last 12 event cards went out with ONE photo (every
    // non-event card had three). The search ran on the title — "Jason Mraz
    // Bangkok 2026" — which names no Commons file; the hero itself had been
    // found under the performer's name. So: the performer first, then the
    // title as before, then the venue the post names, judged as a venue
    // (a photo of BITEC Live is a true picture for "Dates, Tickets & Venue").
    const eventJudge = { name: venueName, category: post.fm.category, eventMode: true };
    const performer = String(post.fm.eventPerformer?.name || '').trim();
    if (performer) await addFrom('performer', await tryCommons(performer, '', null, { region: '' }), eventJudge);
    if (slides.length < 3) await addFrom('event', await tryCommons(venueName, '', null, { region: '' }), eventJudge);
    const ev = String(post.fm.eventVenue || '').trim();
    if (slides.length < 3 && ev) {
      const venueCands = await tryCommons(`${ev} ${region}`, ev, at, { region });
      if (venueCands.length < 3) {
        for (const c of await venuePhotoCandidates({
          name: ev, lat: post.fm.place?.lat, lng: post.fm.place?.lng, near: `${region}, ${country}`,
        })) venueCands.push({ url: c.url, credit: c.credit });
      }
      await addFrom('venue', venueCands, { name: ev, category: 'event venue', eventMode: false });
    }
    // Still short: the event's own photo sources, as before.
    if (slides.length < 3) {
      await addFrom('event', (await venuePhotoCandidates({
        name: venueName, lat: post.fm.place?.lat, lng: post.fm.place?.lng,
        near: `${region}, ${country}`, event: true,
      })).map((c) => ({ url: c.url, credit: c.credit })), eventJudge);
    }
    // Last: the host city itself, judged as an AREA — a true picture of where
    // the card says the event is (Fujii Kaze in Bangkok: no free photo of the
    // act or of the stadium passed, 12-12 dry run). Never a stand-in for the
    // act: it only fills the slides the event's own photos could not.
    if (slides.length < 3 && region) {
      await addFrom('city', await tryCommons(region, region, at, { region }),
        { name: region, category: 'city', eventMode: false });
    }
  } else {
    const judge = { name: venueName, category: post.fm.category, eventMode: false };
    const cands = await tryCommons(`${venueName} ${region}`, venueName, at, { region });
    // Venues: the same Foursquare/Flickr sources the site's photo pipeline uses.
    if (cands.length < 3) {
      for (const c of await venuePhotoCandidates({
        name: venueName, lat: post.fm.place?.lat, lng: post.fm.place?.lng,
        near: `${region}, ${country}`, event: false,
      })) cands.push({ url: c.url, credit: c.credit });
    }
    await addFrom('place', cands, judge);
    // Still short: the city or area it is in, judged as an AREA (Secret
    // Lagoon, Palawan and Yingze Park, Taiyuan went out with one photo in
    // November). Only fills what the place's own photos could not.
    if (slides.length < 3 && region) {
      await addFrom('city', await tryCommons(region, region, at, { region }),
        { name: region, category: 'city', eventMode: false });
    }
  }
  console.log(`carousel: ${slides.length - (igImage ? 1 : 0)} extra photo(s) ${JSON.stringify(added)}`);
} catch (e) { console.error('carousel photos skipped:', e.message); }

// Closing brand card — always last, even when no extra photo was found.
let brandCard = null;
try {
  const card = `<svg xmlns="http://www.w3.org/2000/svg" width="${IG_W}" height="${IG_H}">
    <rect width="${IG_W}" height="${IG_H}" fill="#f7f3ec"/>
    <rect x="40" y="40" width="${IG_W - 80}" height="${IG_H - 80}" fill="none" stroke="#b8862f" stroke-width="3"/>
    <g transform="translate(${IG_W / 2 - 96},300) scale(6)">
      <path fill="#c8443a" d="M16 2.6 A 10.8 10.8 0 0 1 26.8 13.4 C 26.8 19.3 21.9 23.2 16 30.2 C 10.1 23.2 5.2 19.3 5.2 13.4 A 10.8 10.8 0 0 1 16 2.6 Z"/>
      <circle cx="16" cy="13.4" r="7.7" fill="#e8a13c"/><circle cx="16" cy="13.4" r="6.6" fill="#f6f1e6"/>
      <path fill="#c8443a" d="M16 8.6 L17 12.4 L20.8 13.4 L17 14.4 L16 18.2 L15 14.4 L11.2 13.4 L15 12.4 Z"/>
    </g>
    <text x="${IG_W / 2}" y="720" text-anchor="middle" font-family="DejaVu Serif, serif" font-size="84" font-weight="700" fill="#201c17">Wander Atlas</text>
    <text x="${IG_W / 2}" y="800" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="30" font-weight="600" fill="#b8862f" letter-spacing="6">GUIDES TO THE WORLD</text>
    <text x="${IG_W / 2}" y="912" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="38" fill="#4a443b">Editor-reviewed guides ·  real photos</text>
    <text x="${IG_W / 2}" y="968" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="38" fill="#4a443b">Opening hours, quiet times, live fares</text>
    <text x="${IG_W / 2}" y="1150" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="44" font-weight="600" fill="#c8443a">wanderatlasguides.com</text>
  </svg>`;
  brandCard = await sharp(Buffer.from(card)).jpeg({ quality: 92 }).toBuffer();
  slides.push(brandCard);
} catch (e) { console.error('brand card failed:', e.message); }

// -------- messages --------
// Every CC-BY/BY-SA slide must carry its photographer, so the caption lists all
// of them — Instagram has no per-image credit field.
const credit = slideCredits.length
  // Every photo slide is colour-graded (the first also carries a title), and the
  // CC BY / BY-SA licences on Commons photos ask that changes be indicated.
  ? '\n📷 ' + [...new Set(slideCredits)].map((c) => `${c} (edited)`).join('\n📷 ')
  : (post.fm.heroImage?.credit ? `\n📷 ${post.fm.heroImage.credit}` : '');
if (DRY) {
  const photos = Math.max(slides.length - (brandCard ? 1 : 0), 0);
  console.log(`DRY ${post.slug}: ${photos} photo(s) + ${brandCard ? 'name card' : 'no name card'} — nothing uploaded, sent or saved`);
  process.exit(0);
}

// -------- stage for auto-posting (2026-08-27) --------
// Meta fetches images by public URL only, so the slides go into the existing
// R2 bucket (served at /og/social/...) — live immediately, no site rebuild.
// The material rides in the state file so the morning's LATER attempts can
// retry a failed publish without regenerating anything.
if (socialEnabled()) {
  try {
    const urls = [];
    for (let i = 0; i < slides.length; i++) {
      urls.push(await r2Put(`social/${kstDay()}-${post.slug}-${i + 1}.jpg`, slides[i], 'image/jpeg'));
    }
    state.material = {
      day: kstDay(), slug: post.slug, title,
      urls,
      igCaption: (igCaption ? `${igCaption}${credit}` : `${title} — ${region}, ${country}${credit}`).slice(0, 2200),
      thOption: pickThreadsOption(threadsPart),
      link: `${SITE}/posts/${post.slug}/`,
    };
    console.log(`social material staged: ${urls.length} image(s) on R2`);
  } catch (e) {
    console.error('social staging failed (manual fallback stands):', e.message);
  }
}

const photoCount = Math.max(slides.length - (brandCard ? 1 : 0), 0);
const igText = [
  `📸 인스타 카드뉴스 — 사진 ${slides.length}장 (장소 ${photoCount}장 + 마지막 소개 카드)`,
  `순서대로 저장해서 여러 장 올리기 → 아래 캡션 복사`,
  '',
  igCaption || '(캡션 생성 실패 — 스레드 옵션 중 하나를 캡션으로 쓰세요)',
  credit,
].join('\n').slice(0, 1000);
const thText = [
  `🧵 오늘의 스레드 소재 — ${title}`,
  `📍 ${region}, ${country}`,
  '',
  threadsPart,
  '',
  `🔗 원문: ${SITE}/posts/${post.slug}/`,
  (socialEnabled() && state.material?.day === kstDay())
    ? '🤖 자동 게시 예정: 스레드는 매일, 인스타는 월·수·금 — 결과는 잠시 후 "소셜 자동 게시" 알림으로 옵니다. 손으로 올리실 필요 없습니다.'
    : '사용법: 인스타·스레드 모두 위 사진 세트를 순서대로 전부 첨부하세요 (장소 사진 2~3장 + 마지막 네임카드) — 2026년 데이터상 스레드에서도 여러 장 세트가 최고 성과입니다. 스레드는 답글이 많을수록 퍼지므로 질문형인 C안이 특히 유리합니다. 인스타는 IG 캡션 사용. 게시는 주 2~3회면 충분합니다.',
].join('\n');

// -------- send (or preview locally) --------
if (telegramCreds()) {
  // Every send here throws on a refusal, and lastSentDay is stamped further
  // down (Codex audit 2026-08-27): logging a lost album and stamping anyway
  // marked the day done, so no later attempt ever re-sent the slides the owner
  // needs to post from.
  if (slides.length > 1) {
    // Album, so the slides arrive in carousel order and can be saved in sequence.
    await sendTelegramForm('sendMediaGroup', (form) => {
      form.append('media', JSON.stringify(slides.map((_, i) => ({
        type: 'photo', media: `attach://s${i}`,
        ...(i === 0 ? { caption: igText } : {}),   // caption rides the first item
      }))));
      slides.forEach((b, i) => form.append(`s${i}`, new Blob([b], { type: 'image/jpeg' }), `s${i}.jpg`));
    });
    console.log(`telegram album sent (${slides.length} slides)`);
  } else if (slides.length === 1) {
    await sendTelegramForm('sendPhoto', (form) => {
      form.append('caption', igText);
      form.append('photo', new Blob([slides[0]], { type: 'image/jpeg' }), 'ig.jpg');
    });
    console.log('telegram photo sent');
  }
  await sendTelegram(thText, { disable_web_page_preview: true });
  console.log('telegram sent');
} else {
  if (slides.length) {
    const { tmpdir } = await import('os');
    slides.forEach((b, i) => {
      const p = join(tmpdir(), `ig-slide-${i + 1}.jpg`);
      writeFileSync(p, b);
      console.log(`preview slide ${i + 1}/${slides.length} → ${p}`);
    });
  }
  console.log('--- (no telegram env — preview) ---\n' + igText + '\n\n' + thText);
}

// -------- persist state --------
state.used.push(post.slug);
// Stamped so the day's later backup attempts know this one already went out.
state.lastSentDay = kstDay();
mkdirSync('data', { recursive: true });
writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
console.log(`state saved (${state.used.length} used, day ${state.lastSentDay})`);

// -------- auto-post (Threads daily · Instagram Mon/Wed/Fri) --------
if (socialEnabled()) {
  const { failed } = await runSocialPublish(state, { force: FORCE });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
  if (failed.length) {
    // After the state write, on purpose: the red exit feeds job-failure-alert
    // without costing the record of what did succeed (Codex audit 2026-08-27).
    // The workflow's commit step runs on always(), so the saved state still
    // reaches main and the next attempt retries only the failed channel.
    console.error(`social publish failed: ${failed.join(' · ')}`);
    process.exit(1);
  }
}
