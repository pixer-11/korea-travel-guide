// Single source of truth for post titles. Imported by BOTH generate.mjs (new
// posts) and backfill-titles.mjs (existing posts) so a rule change can never
// leave the two out of sync (as happened once with the meta-description clip()).
// Event titles are NOT built here — they come from discover-events.mjs.

import { strongRating } from './serp.mjs';

function cap(s) {
  return String(s).replace(/\b\w/g, (c) => c.toUpperCase());
}

// Tidy a raw Google place name for use in a title (drop marketing suffixes and
// the local-script half of a bilingual name). Unicode ranges written as escapes
// so this file stays pure-ASCII:  -ɏ = Latin through Latin-Extended-B,
// Ḁ-ỿ = Latin Extended-Additional (preserves Vietnamese diacritics).
//
// A curly apostrophe is not in those ranges. "The Devil\u2019s Roast", "Saint Peter\u2019s
// Basilica" and "Galleria dell\u2019Accademia" went live as "The Devil s Roast", "Saint
// Peter s Basilica" and "Galleria dell Accademia" (eight titles, 2026-12-26). And a name
// typed as letter + accent mark ("Cafe\u0301") would lose the mark: hence NFC.
export function cleanVenueName(name) {
  let s = String(name)
    .normalize('NFC')
    .replace(/(?<=\p{L})[\u2018\u2019\u02bb\u02bc\u2032\u00b4`](?=\p{L})/gu, "'")
    .replace(/\s*[-–—]\s*michelin[^,]*$/i, '') // "- Michelin Selected 2025-2026"
    .replace(/\s*\((?:michelin|selected)[^)]*\)\s*$/i, '')
    .trim();
  // Some Google names are keyword stuffing joined by " / "
  // ("sugyeongsa / gyeongju restaurant / gyeongju vegan / …"). Keep the first.
  if (s.includes(' / ')) s = s.split(' / ')[0].trim();
  const latin = s.replace(/[^ -ɏḀ-ỿ]/g, ' ').replace(/\s+/g, ' ').trim();
  // "Jumunjin Lighthouse (주문진등대)" must not leave "( )" behind: five titles did (2026-12-24).
  if (/[A-Za-z].*[A-Za-z]/.test(latin)) s = latin === s ? s.replace(/\s*(?:\(\s*\)|\[\s*\])/g, '').trim() : tidyStripped(latin);
  // Tidy separators left dangling after stripping a bilingual half, and the comma
  // some listings end on: "Shri Nageshi Temple,: Goa Travel Guide" was live (2026-12-26).
  s = s
    .replace(/\s*[|/·–—,;-]+\s*$/g, '')
    .replace(/^\s*[|/·–—,;-]+\s*/g, '')
    .trim();
  // A name wholly in quotation marks. The local word that said what it is fell away
  // with its alphabet: "Музей "Ertis"" went live as «"Ertis": Pavlodar Travel Guide»
  // (2026-12-26). The marks go, and the word comes back in English.
  const quoted = s.match(/^["'\u00ab\u00bb]+\s*([^"\u00ab\u00bb]*[^"'\u00ab\u00bb\s])\s*["'\u00ab\u00bb]+$/);
  if (quoted) s = `${quoted[1]}${kindOfPlace(String(name), quoted[1])}`;
  return s;
}

// What the Russian or Kazakh word beside the name calls the place. The cathedral
// stands before the café: "кафедральный собор" holds both words.
const KINDS = [
  [/музе|мұражай/iu, 'Museum'],
  [/мечет|мешіт/iu, 'Mosque'],
  [/собор/iu, 'Cathedral'],
  [/церков|храм/iu, 'Church'],
  [/театр/iu, 'Theatre'],
  [/галере/iu, 'Gallery'],
  [/парк|саябақ/iu, 'Park'],
  [/рынок|базар/iu, 'Market'],
  [/ресторан|мейрамхана/iu, 'Restaurant'],
  [/кафе|кофейн/iu, 'Cafe'],
];
function kindOfPlace(name, latin) {
  const kind = KINDS.find(([re]) => re.test(name))?.[1];
  return kind && !new RegExp(`\\b${kind}\\b`, 'i').test(latin) ? ` ${kind}` : '';
}

/**
 * The words a title tore apart where the place's own name has an apostrophe
 * ("Devil s" for "Devil\u2019s"), or a lone "s" that can be nothing else. Empty when fine.
 * @param {string} title @param {string} [placeName]
 */
export function lostApostrophe(title, placeName = '') {
  const t = String(title ?? '').normalize('NFC');
  for (const [, a, b] of String(placeName ?? '').normalize('NFC').matchAll(/([\p{L}\p{M}]+)['\u2018\u2019\u02bb\u02bc\u2032\u00b4`]([\p{L}\p{M}]+)/gu)) {
    if (new RegExp(`(?<![\\p{L}\\p{N}])${a} ${b}(?![\\p{L}\\p{N}])`, 'iu').test(t)) return `${a} ${b}`;
  }
  return t.match(/(?<![\p{L}\p{N}])\p{L}{2,} s(?=[ :])/u)?.[0] ?? '';
}

// The punctuation of a local name is Latin text and survives the letters around
// it: "Kok-Saray (Кок-Сарай)" became "Kok-Saray ( - )" and went live as a title
// (2026-12-26). Runs only on a name that lost letters, so "Bar (-1)" keeps its floor.
function tidyStripped(s) {
  return s
    .replace(/\s*[([][^\p{L}\p{N}()[\]]*[)\]]/gu, '')
    .replace(/([([])[\s,;|/·–—-]+/g, '$1')
    .replace(/[\s,;|/·–—-]+([)\]])/g, '$1')
    .replace(/([|/·–—-])(?:\s+[|/·–—-])+(?=\s)/g, '$1')
    .replace(/\s+([,;])/g, '$1')
    .trim();
}

// Venue-first, ~45 chars where possible (so BaseLayout can append the brand
// within its 60-char budget). Drops the old "A Visitor's Guide" marketing filler
// and removes a trailing city echo so a name that already ends in the city
// ("Flavors Grill Abu Dhabi") doesn't repeat it in the suffix.
// `place` is optional: when it carries a strong real Google rating
// (strongRating in lib/serp.mjs — NEVER an invented number), a compact
// star badge "(4.9★)" is appended for review-intent SERP CTR, but only if
// the whole title still fits Google's ~60-char display. A long venue name is
// never truncated to make room — those titles simply skip the badge.
// Words a title must not end on before its ":". One list for makeTitle's
// de-echo guard and the publish gate (validate-content): the gate kept its own
// shorter copy without à/a or the Italian/German connectors, so "Quais de Saône
// à: Lyon Travel Guide" passed it as clean (2026-10-05 audit).
export const TITLE_CONNECTORS = 'of|the|de|du|des|at|in|on|and|for|à|a|el|la|le|les|di|del|della|delle|dello|dei|degli|da|dal|dalla|do|dos|das|von|vom|zum|zur|der|van|y|e|et|und';
// Where a connector STARTS, as a regex fragment for the 'iu' flag. The single
// letters a/e/y are also how a competition or a building names a part of
// itself — "IIHF U20 World Championship Division III Group A: Dates…" was
// flagged as dangling on "A" (2026-12-07). After one of these words, a lone
// a/e/y is that designation, not a connector. "Group of:" still dangles.
const DESIGNATIONS = 'Group|Division|Pool|Category|Class|Section|Zone|Hall|Gate|Terminal|Block|Building|Level|Stage|Round|League|Tier|Series|Type|Conference|Bracket|Phase|Heat';
export const CONNECTOR_HEAD = String.raw`(?<![\p{L}\p{N}])(?!(?<=(?:${DESIGNATIONS})\s)[aey](?![\p{L}\p{N}]))(${TITLE_CONNECTORS})`;

// An event's own name can carry its local script as a gloss: "MandoWave Festival
// (曼波祭)". The body keeps that, but an English title may not, and the event
// branch of discover-events built its title from the raw name, so the guide was
// born failing the NON-LATIN title rule (2026-11-09). Only a bracket holding a
// non-Latin letter goes; a name written wholly in another script is left alone
// for the rule to judge rather than emptied.
export function latinTitleName(name) {
  const raw = String(name ?? '').trim();
  const out = raw.replace(/\s*[(（][^()（）]*[^\P{L}\p{Script=Latin}\p{Script=Common}][^()（）]*[)）]/gu, ' ').replace(/\s+/g, ' ').replace(/ ([,:;.!?])/g, '$1').trim();
  return slashListToWords(out || raw);
}

// A name that lists its parts with slashes — "SCPC Chilly Chase 5K/10K/Half
// Marathon" — reads in a title as a pile of search terms, and the publish gate
// flags two or more "/" as QUERY-LIKE (2026-12-10, the only such title live).
// Three or more parts joined by bare slashes become "5K, 10K & Half Marathon";
// a single slash ("AC/DC", "24/7") is part of a name and stays.
export function slashListToWords(name) {
  return String(name ?? '').replace(/([\p{L}\p{N}][\p{L}\p{N}.'’-]*(?:\/[\p{L}\p{N}][\p{L}\p{N}.'’-]*){2,})/gu, (run) => {
    const parts = run.split('/');
    return `${parts.slice(0, -1).join(', ')} & ${parts[parts.length - 1]}`;
  });
}

export function makeTitle(name, target, place) {
  const region = target.region;
  let base = cleanVenueName(name);
  const reg = region.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "|" and "·" too: "… San Francisco | Lima" kept its bar before the colon (2026-12-26).
  const deEchoed = base.replace(new RegExp(`[\\s,;|·\\-–—]+${reg}$`, 'i'), '').trim();
  // Only de-echo when what's left still stands on its own. Stripping the city from
  // "Classical Gardens of Suzhou" / "CQ @ Clarke Quay" / "Vieux Lyon" left a
  // dangling connector — "Classical Gardens of: Suzhou Travel Guide" — or a
  // meaningless fragment. Those names need the city to make sense.
  // Letter-aware boundary — JS \b is ASCII-only, so "Panthéon" ended in "on" (2026-09-28).
  // Italian, Spanish, Portuguese, German and Dutch connectors too: "Arena di
  // Verona" became "Arena di: Verona Travel Guide", and four more like it
  // (Bing audit, 2026-10-05).
  const danglesConnector = new RegExp(String.raw`${CONNECTOR_HEAD}$|[&@+\-–—/]$`, 'iu').test(deEchoed);
  if (deEchoed.length >= 5 && !danglesConnector) base = deEchoed;
  // If the venue name itself contains the city ("Tokyo Tower"), don't repeat it in
  // the suffix — "Tokyo Tower: Travel Guide", not "…: Tokyo Travel Guide".
  const baseHasRegion = new RegExp(`\\b${reg}\\b`, 'i').test(base);
  const suffix =
    target.category === 'restaurant'
      ? (baseHasRegion ? 'Where to Eat' : `Where to Eat in ${region}`)
      : (baseHasRegion ? 'Travel Guide' : `${region} Travel Guide`);
  const title = `${base}: ${suffix}`;
  const sr = strongRating(place);
  if (sr) {
    const badged = `${title} (${sr.rating.toFixed(1)}★)`;
    if (badged.length <= 60) return badged;
  }
  return title;
}

export function makePlacelessTitle(target) {
  const t = cap(target.topic);
  const reg = target.region.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // If the topic already names the city ("Suncheon Bay"), don't append " in City".
  return new RegExp(`\\b${reg}\\b`, 'i').test(t) ? t : `${t} in ${target.region}`;
}
