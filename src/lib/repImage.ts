// Pick the most IDENTITY-REVEALING hero for a city/country tile.
// A place tile should show the place itself — a landmark, skyline or scenery —
// not a close-up of food and NEVER an event's artist/concert shot. So we rank
// candidate posts by category (attractions first, food last) and EXCLUDE events
// entirely: a concert hero is a photo of the performer (e.g. a K-pop group), which
// says nothing about the destination. A city with only event guides gets no tile
// image (empty), which is better than a musician standing in for the place.
const CAT_RANK: Record<string, number> = {
  attraction: 0, // palaces, temples, parks, viewpoints, nature — best for place identity
  'hidden-gem': 1,
  trendy: 2, // cafés — often interiors/coffee
  restaurant: 3, // food close-ups — last resort
};

type HeroPost = {
  id?: string;
  data: {
    category: string;
    title?: string;
    heroImage?: { url?: string; license?: string };
    place?: { name?: string; userRatingsTotal?: number };
  };
};

export function pickRepHeroUrl(posts: HeroPost[]): string {
  const withHero = posts.filter(
    (p) =>
      p.data.category !== 'event' &&
      p.data.heroImage?.url &&
      !p.data.heroImage.url.includes('placeholder')
  );
  if (!withHero.length) {
    // Event-only cities (Manila's guides today are all concerts) used to render
    // a BLANK tile here, on the theory that a musician's photo says nothing
    // about the place. The owner saw the Philippines hub and ruled the other
    // way — a dark empty box says even less. Last resort only: the moment the
    // city gets one real venue guide, that photo takes over.
    const eventHero = posts.find(
      (p) => p.data.heroImage?.url && !p.data.heroImage.url.includes('placeholder')
    );
    return eventHero ? eventHero.data.heroImage!.url! : '';
  }
  return pickRank(withHero);
}

// Regions whose only guides are PHOTOLESS events (Arlington's one post is a
// BTS date with no hero) still rendered dark empty tiles. This table carries a
// verified CITY photo per such region — backfill-region-covers.mjs fills it
// from Wikimedia with the identity rules of the photo pipeline. A real post
// hero always wins; the cover is a last-resort fallback only.
// readFileSync, not a JSON import: this file is checked as plain TS (no Vite),
// where a .json import needs resolveJsonModule and failed astro check.
import { readFileSync } from 'node:fs';
import { isCaptiveAnimalVenue } from './dest-hub.mjs';
const regionCovers: Record<string, { url?: string }> = (() => {
  try { return JSON.parse(readFileSync(new URL('../../data/region-covers.json', import.meta.url), 'utf8')); }
  catch { return {}; }
})();
export function regionCoverUrl(region: string): string {
  return regionCovers[region]?.url ?? '';
}

// Measured hero dimensions (backfill-hero-focus writes them as it works).
// A tile is a ~16:10 box; an extreme panorama crops to a smeared sliver of
// its middle. South Korea's tile spent weeks as a fog-grey 4.5:1 panorama
// with a photographer's watermark (owner, 2026-08-20) — a correct photo of
// the right place that no ranking signal knew was unusable AS A TILE.
// Demoted, not excluded: a country whose only photos are panoramas still
// gets one. Unmeasured heroes pass — most posts have no probe yet.
const heroDims: Record<string, { w?: number; h?: number }> = (() => {
  try { return JSON.parse(readFileSync(new URL('../../data/hero-focus.json', import.meta.url), 'utf8')); }
  catch { return {}; }
})();
const isPanorama = (url: string): boolean => {
  const d = heroDims[url];
  return !!(d?.w && d?.h && d.w / d.h > 2.4);
};

function pickRank(withHero: HeroPost[]): string {
  // Category first, then the best-known place: the sight most people have
  // reviewed is the one a reader recognises. Ties used to go to the NEWEST
  // guide, so on 2026-12-24 Japan was a netted greenhouse, Singapore a hedge in
  // front of a museum and Barcelona a white office block. Panoramas, stock,
  // zoos and places of remembrance come after everything else.
  const rank = (p: HeroPost) =>
    (CAT_RANK[p.data.category] ?? 5)
    + (isPanorama(p.data.heroImage?.url ?? '') || p.data.heroImage?.license === 'unsplash' ? 10 : 0)
    + (isCaptiveAnimalVenue(p) || SOMBRE.test(nameOf(p)) ? 5 : 0);
  const known = (p: HeroPost) => p.data.place?.userRatingsTotal ?? 0;
  withHero.sort((a, b) => rank(a) - rank(b) || known(b) - known(a));
  // Returns the RAW stored URL. For one day this returned tileSize(url), and
  // two callers — DestinationHub and RegionsIndex — hashed the return value to
  // derive their /wall/ thumbnail name. Hashing the transformed string produced
  // file names that exist nowhere, and every city tile on the country pages
  // went dark. A picker must not transform; the consumer that wants a
  // thumbnail calls tileSize() itself, exactly once.
  return withHero[0].data.heroImage!.url!;
}

// The cover of a country or city card, picked by eye for the places readers see
// first (data/place-covers.json, 2026-12-24): a famous sight can still have a
// dull photo (Vancouver's Stanley Park is a road sign), and no number knows it.
// A pin is a slug, so the card follows that guide's own checked hero; a pin
// whose guide is gone falls back to the ranking above.
type Pins = Record<string, string>;
const placeCovers: { country: Pins; city: Pins } = (() => {
  try { return JSON.parse(readFileSync(new URL('../../data/place-covers.json', import.meta.url), 'utf8')); }
  catch { return { country: {}, city: {} }; }
})();

/** @param own the place's own guides; @param all every public guide (a pin may live in a district: Burj Khalifa for Dubai). */
export function placeCoverUrl(kind: 'country' | 'city', name: string, own: HeroPost[], all: HeroPost[] = own): string {
  const slug = placeCovers[kind]?.[name];
  const url = slug ? all.find((p) => p.id === slug)?.data.heroImage?.url : '';
  return url && !url.includes('placeholder') ? url : pickRepHeroUrl(own);
}

/**
 * Several heroes for one country or city, in the caller's order, for a tile
 * that rotates (the when-to-go index, 2026-10-04: "각국 대표사진이 주기적으로
 * 바뀌면서"). The same rules as pickRepHeroUrl — no event shots, no
 * placeholders — and stricter where a rotation needs it: no panoramas at all
 * (a rotating tile would land on the smeared sliver some day), and only
 * sights (attractions, hidden gems) while there are at least two of them, so
 * a day never shows a coffee cup while the country has a palace to show.
 * Raw stored URLs; the consumer calls tileSize() itself, as with the picker.
 */
// A country's showcase photo is a tone, not only an identity: Cambodia's
// rotation reached the Tuol Sleng Genocide Museum and Vietnam's the War
// Remnants Museum (10-04). Places of atrocity and remembrance keep their guides
// and their own heroes; they are left out of a decorative rotation.
// Named, not guessed from one word: a bare "memorial" also took the Lincoln
// Memorial and Kolkata's Victoria Memorial, which are a country's landmarks
// (Codex, 10-04); India Gate and Fremantle Prison stay for the same reason.
// Calibrated against every sight in the guides with such a word in its name.
const nameOf = (p: HeroPost) => `${p.data.place?.name ?? ''} ${p.data.title ?? ''}`;
const SOMBRE = /genocide|war remnants|war memorial|killing fields|massacre|concentration camp|holocaust|atomic bomb|peace memorial|hellfire pass|jallianwala|tuol sleng|prison history|ground zero|september 11|9\/11/i;

// Photos looked at one by one (2026-12-26) that do not say which country they are
// from at the size of a stamp: a market roof from the air, an aquarium in the dark,
// a relief close up. Guide -> name of the photo it had that day; once the guide has
// another photo it is back in the rotation.
const SET_ASIDE: Record<string, string> = (() => {
  try { return JSON.parse(readFileSync(join(process.cwd(), 'data', 'rotation-skip.json'), 'utf8')); }
  catch { return {}; }
})();
const isSetAside = (p: HeroPost) => !!p.id && SET_ASIDE[p.id] === wallName(p.data.heroImage!.url!);

export function repHeroPool(posts: HeroPost[], n = 8): string[] {
  const usable = posts.filter(
    (p) =>
      !SOMBRE.test(nameOf(p)) &&
      p.data.category !== 'event' &&
      p.data.heroImage?.url &&
      !p.data.heroImage.url.includes('placeholder') &&
      !isPanorama(p.data.heroImage.url) &&
      !isSetAside(p)
  );
  const sights = usable.filter((p) => (CAT_RANK[p.data.category] ?? 5) <= 1);
  const base = sights.length >= 2 ? sights : usable;
  return [...new Set(base.map((p) => p.data.heroImage!.url!))].slice(0, n);
}

// These URLs become CSS background-image on ~156px-wide tiles, which can take
// neither srcset nor lazy-loading — so whatever size this returns is downloaded
// in full, immediately, for every tile. As stored they are 1920px originals:
// 17 tiles made the homepage a 12.6MB page that took 62 seconds on slow 4G.
//
// First choice is our own /wall/ thumbnail: build-wall.mjs already renders every
// hero as a 640px WebP (15–90KB) named sha1(heroUrl), so the tile can be served
// from our domain — no Wikimedia hotlink, no missing Cache-Control, no 12MB.
// The hash must be computed on the STORED url, exactly as build-wall saw it.
// Posts newer than the last wall build fall back to a downsized remote render;
// 960 is on Wikimedia's fixed ladder of served widths (see src/lib/wikimediaThumb.mjs).
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { wikimediaThumb } from './wikimediaThumb.mjs';

const WALL_DIR = join(process.cwd(), 'public', 'wall');
const wallName = (url: string) => createHash('sha1').update(url).digest('hex').slice(0, 16);

export function tileSize(url: string): string {
  const name = `${wallName(url)}.webp`;
  if (existsSync(join(WALL_DIR, name))) return `/wall/${name}`;
  // 960 is on Wikimedia's served ladder, so this one was legal by luck. Routed
  // through the helper anyway: an off-ladder width here would blank every tile
  // the same way an off-ladder hero blanked every article on 2026-08-10.
  return wikimediaThumb(url, 960)
    .replace(/(fastly\.4sqi\.net\/img\/general\/)original\//, '$1width960/');
}
