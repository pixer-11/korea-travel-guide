// ─────────────────────────────────────────────────────────────
//  OG IMAGE MIRROR — self-host every post's share image on R2.
//
//  Why: og:image currently hotlinks the original hero (Wikimedia/FSQ URLs,
//  some with utm params). A moved file or an expired FSQ URL silently breaks
//  the share card and Discover eligibility. Mirroring the ≥1200px derivative
//  under our own domain removes the external dependency while keeping the
//  Discover invariant (og:image = the SAME photo as the hero, ≥1200px wide).
//
//  Output: data/og-mirror.json  { "<original hero url>": "/og/<hash>.webp" }
//  BaseLayout consults the table at build time; a missing entry falls back to
//  the original URL, so this script can run incrementally and never breaks a
//  page. The /og/* path is served by the worker from the R2 bucket.
//
//  Prereqs (owner, once):
//   1. Enable R2 on the Cloudflare dashboard (free tier is fine).
//   2. Create bucket `wa-og-images` + an R2 API token (Object Read & Write).
//   3. Put in .env:  R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY
//   4. Uncomment the r2_buckets binding in wrangler.jsonc (see comment there)
//      so the worker can serve /og/*.
//
//  Every mirrored photo has a phone copy beside it, <hash>-p.webp, 1000px wide
//  (2026-12-23): city and guide pages sent phones the 1200px file (often 200-300 KB;
//  Hanoi took 7 s on a slow line). 800px was visibly softer at 3x. It is
//  uploaded BEFORE the table entry is written, so an entry means both exist;
//  pages name it through src/lib/phonePhoto.mjs.
//
//    node scripts/mirror-og-images.mjs            # mirror new heroes
//    node scripts/mirror-og-images.mjs --phones   # make missing phone copies of what is already mirrored
//    node scripts/mirror-og-images.mjs --limit=50 # cap this run
// ─────────────────────────────────────────────────────────────
import './lib/env.mjs';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AwsClient } from 'aws4fetch';
import { politeFetch } from './lib/polite-fetch.mjs';
import { phonePhoto, PHONE_W } from '../src/lib/phonePhoto.mjs';

const POSTS = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const TABLE = fileURLToPath(new URL('../data/og-mirror.json', import.meta.url));
const BUCKET = 'wa-og-images';
const MIN_W = 1200;
const limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? Infinity);

const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
  console.log('R2 credentials missing (.env: R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY).');
  console.log('Enable R2 on the dashboard, create bucket wa-og-images + an API token, then re-run.');
  process.exit(0); // not an error: the mirror is optional until credentials exist
}
const aws = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY });
const endpoint = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${BUCKET}`;

const table = existsSync(TABLE) ? JSON.parse(readFileSync(TABLE, 'utf8')) : {};

async function putObject(key, body) {
  const put = await aws.fetch(`${endpoint}/${key}`, { method: 'PUT', body, headers: { 'content-type': 'image/webp' } });
  if (!put.ok) throw new Error(`R2 PUT ${put.status}`);
}
const phoneCopy = (buf) => sharp(buf).resize({ width: PHONE_W, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();

if (process.argv.includes('--phones')) {
  // What the bucket holds, asked of the bucket: a rerun does only what is missing.
  const have = new Set();
  for (let token = ''; ;) {
    const res = await aws.fetch(`${endpoint}?list-type=2${token ? `&continuation-token=${encodeURIComponent(token)}` : ''}`);
    if (!res.ok) throw new Error(`R2 LIST ${res.status}`);
    const xml = await res.text();
    for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) have.add(m[1]);
    token = xml.match(/<NextContinuationToken>([^<]+)</)?.[1] ?? '';
    if (!token) break;
  }
  const missing = [...new Set(Object.values(table).filter(Boolean))].map((u) => u.slice(4)).filter((k) => !have.has(phonePhoto(k))).slice(0, limit);
  console.log(`${have.size} object(s) in the bucket, ${missing.length} phone copies to make`);
  let made = 0, bad = 0, before = 0, after = 0;
  await Promise.all(Array.from({ length: 24 }, async () => {
    for (let key; (key = missing.pop());) {
      try {
        const res = await aws.fetch(`${endpoint}/${key}`);
        if (!res.ok) throw new Error(`R2 GET ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        const out = await phoneCopy(buf);
        await putObject(phonePhoto(key), out);
        before += buf.length; after += out.length; made++;
        if (made % 500 === 0) console.log(`  ${made} made`);
      } catch (e) { bad++; console.log(`  ✗ ${key} — ${e.message}`); }
    }
  }));
  console.log(`phone copies: ${made} made (${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB), ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

// Every LIVE post's hero (drafts wait until they publish).
const heroes = [];
for (const f of readdirSync(POSTS)) {
  if (!f.endsWith('.md')) continue;
  const s = readFileSync(POSTS + f, 'utf8');
  if (/^draft:\s*true/m.test(s)) continue;
  // The hero's url specifically — a bare /^\s*url:/ would match whichever
  // url-ish field happens to come first in the frontmatter.
  const url = s.match(/^heroImage:\r?\n\s+url:\s*(\S+)/m)?.[1]?.replace(/^["']|["']$/g, '');
  if (url && /^https?:\/\//.test(url)) heroes.push(url);
}
// `null` in the table = measured, narrower than MIN_W, stays hotlinked BY
// DESIGN. Recorded so the three daily patrols stop re-downloading the same
// 19 originals every run (57 needless Commons pulls a day — part of why the
// patrol hours hit 429). BaseLayout's `table[u] ?? u` already falls back.
const todo = [...new Set(heroes)].filter((u) => !(u in table)).slice(0, limit);
console.log(`${heroes.length} hero URL(s), ${Object.keys(table).length} mirrored, ${todo.length} to do`);

let done = 0, skipped = 0, failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const url of todo) {
  try {
    // Wikimedia rate-limits rapid sequential pulls (429s began ~250 requests
    // into the first run). One request per ~1.2s stays under it; the script
    // is resumable so a long catch-up just takes a few runs.
    await sleep(2500);
    const res = await politeFetch(url, { headers: { 'user-agent': 'WanderAtlasBot/1.0 (og-mirror; wanderatlasguides.com)' }, tries: 3, baseMs: 4000 });
    if (!res.ok) throw new Error(`fetch ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(buf).metadata();
    // The Discover invariant is ≥1200px. A narrower original stays hotlinked
    // rather than being upscaled into a soft fake.
    if ((meta.width ?? 0) < MIN_W) { table[url] = null; skipped++; continue; }
    const out = await sharp(buf).resize({ width: MIN_W, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    const key = createHash('sha256').update(url).digest('hex').slice(0, 16) + '.webp';
    await putObject(phonePhoto(key), await phoneCopy(buf)); // first: a table entry promises both
    await putObject(key, out);
    table[url] = `/og/${key}`;
    done++;
  } catch (e) {
    failed++;
    console.log(`  ✗ ${url.slice(0, 80)} — ${e.message}`);
  }
}
writeFileSync(TABLE, JSON.stringify(table, null, 2) + '\n');
console.log(`mirrored ${done}, narrow-skipped ${skipped}, failed ${failed} → data/og-mirror.json (${Object.keys(table).length} total)`);
