// Translate post PROSE into ko/ja/es/zh with Claude, writing one file per
// language per post to src/content/i18n/<lang>/<post-id>.md.
//
// Only prose is translated (title, description, quickAnswer, faq, body). Hard
// facts — place name/address/rating/hours, images, dates — stay in the English
// source post and are read from there at render time, so a translation can never
// contradict the verified Places data.
//
// RESUMABLE + idempotent: a language file that already exists AND whose stored
// `srcHash` still matches the English source is skipped, so this can run daily to
// pick up newly published posts AND re-translate posts whose prose changed since
// they were translated. (Before srcHash, "exists" alone meant skip — a source
// edit never propagated, and 414 repaired descriptions stayed truncated in four
// languages until the 2026-08-01 sweep.)
//
//   node scripts/translate-posts.mjs --limit=2            # try 2 posts (all langs)
//   node scripts/translate-posts.mjs --limit=2 --lang=ko  # one language
//   node scripts/translate-posts.mjs                      # everything missing
//   node scripts/translate-posts.mjs --force              # re-translate existing
import './lib/env.mjs';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { latinDrops } from './lib/latin-drop.mjs';
import { translatorTalk } from './lib/translator-talk.mjs';
import { strangeLetters } from './lib/odd-letters.mjs';
import { upcomingHits, upcomingClauses, stackedSchedule } from './lib/ended-event-tense.mjs';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { srcHashOfPostFile, storedHashIn } from './lib/src-hash.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { fixCjkBold, brokenBoldLine, literalBoldCount } from './lib/cjk-bold.mjs';
import { faqInStep } from './lib/faq-in-step.mjs';
import { dashBody, dashFields } from './lib/dash-prose.mjs';
import { unstarFields } from './lib/stray-asterisks.mjs';
import { solarEveFields } from './lib/new-years-eve.mjs';
import { REGISTER, wrongRegister, plainSentences } from './lib/register.mjs';
import { localizeEnglishDates } from './lib/localize-dates.mjs';
import { localizeClock } from './lib/localize-clock.mjs';
import { flippedTimes } from './lib/clock-flip.mjs';
import { metricUnits } from './lib/metric-units.mjs';
import { plainHours } from './lib/plain-hours.mjs';
import { keepHeadingLevels } from './lib/body-normalize.mjs';
import { reflow } from '../src/lib/paragraphs.mjs';
import { koMangledSyllables } from './lib/ko-syllables.mjs';
// The nightly audit and this write gate judge wrong-language output by the
// SAME rules — a detector the writer does not consult is a warning, not a gate.
import { scriptLeakFlags, scriptGlue, strayScript, untranslatedQuestion } from './lib/translation-leak.mjs';
import { findToolSpill } from './lib/tool-spill.mjs';
import { namedIds, translatable } from './lib/translate-scope.mjs';
import { runBatch, REPLACEMENT_CHAR } from './lib/claude-batch.mjs';
import { Deferred, pool, settleInRounds } from './lib/batch-rounds.mjs';
import { loadRecords, patchFor, patchPrompt, applyEdits, EDIT_TOOL, docOf, fieldsOf, patchIsCheaper } from './lib/prose-patch.mjs';
import { unescapeEntities } from './lib/unescape-entities.mjs';
import { guideTitleRegion, regionNamesFor, unreverseGuideTitle, isAboutCity } from '../src/lib/placeLabel.mjs';

const POSTS = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const OUT = fileURLToPath(new URL('../src/content/i18n/', import.meta.url));

// 「호찌민 여행 가이드: 야키우오 이시카와」: now and then the model puts the city in
// front of the colon, and every list and in-body link then takes the city for
// the place (2026-10-20, 57 titles). Turned round here, with no second model
// call. City names come from the place table AND from this language's existing
// guides, because those say 호찌민 where the table says 호치민.
const REGION_OF = new Map();
const PLACE_NAMES = JSON.parse(readFileSync(new URL('../src/i18n/places.json', import.meta.url), 'utf8'));
const POSTS_DIR = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const cityTails = new Map();
function cityNamesFor(region, lang) {
  if (!cityTails.has(lang)) {
    const byRegion = new Map();
    const dir = join(OUT, lang);
    for (const f of existsSync(dir) ? readdirSync(dir) : []) {
      const src = join(POSTS_DIR, f);
      if (!f.endsWith('.md') || !existsSync(src)) continue;
      const r = (readFileSync(src, 'utf8').match(/^region:\s*['"]?(.+?)['"]?\s*$/m) || [])[1];
      const t = (readFileSync(join(dir, f), 'utf8').match(/^title:\s*['"]?(.+?)['"]?\s*$/m) || [])[1];
      const city = r && t ? guideTitleRegion(t, lang) : '';
      if (city) byRegion.set(r, [...(byRegion.get(r) ?? []), city]);
    }
    cityTails.set(lang, byRegion);
  }
  return regionNamesFor([region, PLACE_NAMES[region]?.[lang], ...(cityTails.get(lang).get(region) ?? [])]);
}
// Opus 5.5 since 2026-09-28: a blind A/B on 12 live translations (3 posts x 4
// languages, judged by Codex against the English source) went 12-0, accuracy
// 8.4 vs 7.0, naturalness 8.5 vs 6.7; Sonnet invented proper names (Gao Family
// Mansion -> "가부장원"). Through the batch below it costs what Sonnet did at
// full price. TRANSLATE_MODEL=claude-sonnet-5 sends byte-for-byte the old request.
const MODEL = process.env.TRANSLATE_MODEL || 'claude-opus-5-5';
// Opus 5.5 answers a forced tool_choice with HTTP 400 and always thinks, which
// draws on max_tokens (the writer hit both, 2026-09-24). Only these depend on
// the model; the tool-only line is what 'auto' needs so a reply is never prose.
const NO_FORCED_TOOL = /opus-5-5|fable-5|mythos-5/.test(MODEL);
const toolChoice = (name) => (NO_FORCED_TOOL ? { type: 'auto' } : { type: 'tool', name });
const toolOnly = (name) => (NO_FORCED_TOOL ? `\n\nAnswer ONLY by calling the ${name} tool. Do not reply with plain text.` : '');
const CONCURRENCY = Number(process.env.TRANSLATE_CONCURRENCY || 4);

const LANGS = { ko: 'Korean', ja: 'Japanese', es: 'Spanish', zh: 'Simplified Chinese' };
// What the weekly prose repair changed, per post — a stale translation it
// explains exactly is patched, not re-translated (lib/prose-patch.mjs).
const PATCHES = loadRecords();
const patchStats = { patched: 0, unchanged: 0, fellBack: 0 };
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const LIMIT = Number(arg('limit') || 0) || Infinity;
const ONLY_LANG = arg('lang');
const FORCE = process.argv.includes('--force');
// Repair a named set without re-translating the whole site. Existing files are
// skipped by default, so fixing a handful of bad translations otherwise meant
// --force across ~2,000 files. Accepts "ko/slug" (that language only) or "slug"
// (every language), comma-separated — the shape audit-translations reports in.
const ONLY = (arg('only') || '')
  .split(',')
  .map((s) => s.trim().replace(/\.md$/, ''))
  .filter(Boolean);
const onlyPairs = new Set(ONLY.filter((s) => s.includes('/')));
const onlySlugs = new Set(ONLY.filter((s) => !s.includes('/')));
// Slugs the caller pointed at by name; these override the draft skip below.
const NAMED_IDS = namedIds(ONLY);
const wanted = (lang, id) =>
  !ONLY.length || onlySlugs.has(id) || onlyPairs.has(`${lang}/${id}`);

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 6 });

// The stored srcHash of an existing translation file, or null (legacy file
// from before hash tracking, or unreadable). Legacy files are treated as
// up-to-date rather than re-queuing ~12,000 jobs in one run; the one-off
// backfill (scripts/backfill-src-hashes.mjs) stamped them all on 2026-08-01.
function storedHash(path) {
  try {
    return storedHashIn(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

const TOOL = {
  name: 'submit_translation',
  description: 'Return the translated travel guide.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Translated title, same meaning, natural in the target language.' },
      description: { type: 'string', description: 'Translated meta description (1-2 sentences).' },
      quickAnswer: { type: 'string', description: 'Translated quick answer paragraph. Empty string if there was none.' },
      faq: {
        type: 'array',
        description: 'Translated FAQ, same order and count as the source.',
        items: {
          type: 'object',
          properties: { q: { type: 'string' }, a: { type: 'string' } },
          required: ['q', 'a'],
        },
      },
      body: { type: 'string', description: 'Translated markdown body, same heading structure and links.' },
    },
    required: ['title', 'description', 'body', 'faq'],
  },
};

// Per-language register guidance (REGISTER) lives in lib/register.mjs: this file had
// it alone, and the seven other translators guessed (2026-12-25).

// How to say "the schedule was" for a FINISHED event, per language — injected
// only for that language, for the reason given in lib/register.mjs. Until
// 2026-09-29 the ended-event rule showed every language the Korean example
// "…열릴 예정이었습니다" and told the model to use it for EVERY scheduling
// statement. It did: 31 Korean, 22 Japanese and 6 Chinese finished events said
// "scheduled" two or three times in one paragraph, and stacked like that the
// sentence reads as a plan that fell through. 픽서님 took the Verona opera
// festival, which ran to its closing night, for a cancelled one.
const ENDED_SCHEDULE = {
  Korean: 'Give the dates once as the schedule — "일정은 2026년 9월 20~24일이었습니다", or "2026년 9월 20~24일 일정의 (event)". Any other date is a plain fact about that schedule ("결승 일정은 9월 5일, 장소는 호치민시였습니다"). Use 예정 at most once in a title, description, answer or paragraph, and never the form "열릴 예정이었던": Korean reads that as an event that was called off. For this edition never the present (열립니다, 진행됩니다, 개최됩니다) and never the outcome (열렸습니다, 진행되었습니다, 개최되었습니다). An always-true fact about the venue avoids those verbs too ("입장은 보통 공연 두 시간 전부터입니다").',
  Japanese: 'Give the dates once as the schedule — "会期は2026年9月20日〜24日でした". Any other date is a plain fact about that schedule ("決勝は9月5日、会場はホーチミン市でした"). Use 予定 at most once in a title, description, answer or paragraph. For this edition never the present (行われます, 開催されます) and never the outcome (行われました, 開催されました).',
  'Simplified Chinese': 'Give the dates once as the schedule — "日程为2026年9月20日至24日". Any other date is a plain fact about that schedule ("决赛日期为9月5日，地点为胡志明市"). Do not write 原定: it tells a Chinese reader the plan was changed. Never write 定于, 将于 or 将在.',
  Spanish: 'Give the dates once as the schedule — "Las fechas anunciadas eran del 20 al 24 de septiembre de 2026". Any other date is a plain fact about that schedule ("la final era el 5 de septiembre, en Ciudad Ho Chi Minh"). Use prevista/programada at most once in a title, description, answer or paragraph.',
};

// An event that has NOT happened yet, translated so that it stays true after it
// has (2026-10-26, 픽서님: "애초에 발행할 때 문제가 생기지 않도록"). The English
// has been written this way since 10-06 — "The dates are…", the organiser
// "publishes" tickets — but every translation still said 열립니다 / 開催されます /
// se celebrará / 将于, which is wrong the morning after the event; then each
// one had to be re-translated (82 the weekend of 10-25, 24 a run). A schedule
// stated as a fact about this edition reads as naturally before as after.
const EVENT_TIMELESS = {
  Korean: 'State the dates as the schedule of this edition: "일정은 2026년 9월 20~24일입니다", "2026년 9월 20~24일 일정의 (event)", "결승 일정은 9월 5일, 장소는 호치민시입니다". Never 열립니다, 진행됩니다, 개최됩니다, 열릴 예정입니다/예정이며, 진행될 예정 — those turn wrong the day after it ends.',
  Japanese: 'State the dates as the schedule of this edition: "会期は2026年9月20日〜24日です", "決勝は9月5日、会場はホーチミン市です". Never 開催されます, 行われます, 予定です, 開催予定です.',
  'Simplified Chinese': 'State the dates as the schedule of this edition: "日程为2026年9月20日至24日", "决赛日期为9月5日，地点为胡志明市". Never 将于, 将在, 即将, 定于.',
  Spanish: 'State the dates as the schedule of this edition: "Las fechas de la edición de 2026 son del 20 al 24 de septiembre", "la final es el 5 de septiembre, en Ciudad Ho Chi Minh". Never se celebrará, tendrá lugar, se llevará a cabo, se celebra el / se celebra del.',
};

// `cityName`: what the place table calls the guide's city in this language. The model
// was never told, so one city went by two names across its own guides (호찌민 / 호치민), and
// 163 of the table's own entries were names no guide used (2026-12-25).
// It stands after the rules, not in them: the rules are cached and must stay the same
// for every guide of a language.
function prompt(langName, data, cityName = '') {
  return `Rewrite this English travel guide in ${langName}, as if a native ${langName} travel editor had written it from scratch. Every word of your output must be in ${langName}.

RULES
- This is a REWRITE, not a translation: abandon the English sentence
  structure entirely and recompose every sentence in natural ${langName}
  word order. A reader must not be able to tell the text started as English.
- Never carry English trailing modifiers into ${langName}. "small trucks
  idling on the sand, ready to haul fish to market" must NOT become
  "<trucks>, <ready to haul...>" — put modifiers where ${langName} grammar
  puts them; a comma + dangling modifier after a noun is a translation
  artifact, not a sentence. Restructure lists and em-dash appositions the
  same way: reorder, split, or merge sentences freely whenever the target
  grammar wants it.
- Register: ${REGISTER[langName] ?? `natural written ${langName}`} The
  rewrite freedom above changes SENTENCE STRUCTURE, not the register.
- KEEP EXACTLY AS-IS: numbers, prices, ratings, dates, times, addresses, station/line/exit numbers, URLs. The one exception is the next rule.
- UNITS: readers of ${langName} think in metric. Give miles, feet, acres and °F as km, m, hectares and °C, converted by arithmetic and only as exact as the source ("about 3 miles" is about 5 km, "1,030 feet" is 314 m, "highs in the 60s" is 16–20°C). Do not leave the imperial figure standing alone. A name keeps its own words (the Magnificent Mile, Square Mile).
- Proper nouns (venue, station, neighbourhood, city names): use the established local rendering if one exists; otherwise keep the original. Where a reader would need it to find the place, keep the original in parentheses on first mention.
- Korean neighbourhood, street and village names (-dong, -ro, -gil, -ri) in Japanese or Chinese: use Chinese characters only when they are the place's real, widely published hanja (明洞, 仁寺洞, 南浦洞); never build characters from the sound. When unsure, write katakana (Japanese) or keep the romanised name (Chinese).
- Preserve markdown structure exactly: the same "##" headings (translated text), lists, bold, and links with unchanged URLs.
- Keep the same number of FAQ items, in the same order.
- "Open daily", "every day" and "seven days a week" speak of the week, not of the year. Never turn them into 연중무휴, 年中無休, 全年无休 or "todos los días del año": many of these places close at Christmas, New Year or Lunar New Year. Those words need an English that says year-round, 365 days or 24/7.
${/Chinese/.test(langName) ? `- An auto-rickshaw ("auto", "tuk-tuk") has a motor: write 机动三轮车 or 嘟嘟车. 人力三轮车 and 人力车 are only for the pedalled or pulled kind (cycle-rickshaw, cyclo, trishaw, becak).
` : ''}${/Chinese|Japanese/.test(langName) ? `- A street, square, pier, station or district in Hong Kong, Macau, Taiwan, Singapore, Malaysia, Vietnam or Japan has one official name in Chinese characters. Write it only when you are certain it belongs to this very place; when unsure, keep the original name. Never give it the name of another street nearby, and never build characters from the sound.
` : ''}- Do not add, remove, or embellish facts. Do not add a translator's note.
${cityName ? `- This site calls ${data.region} "${cityName}" in ${langName}: use exactly that name for the place, in the title too. A station, company or festival that has the name in it keeps its own official form.
` : ''}${data.oddLetters?.length ? `- A previous attempt wrote ${data.oddLetters.map((o) => `"${o.letter}" (in "${o.around}")`).join(', ')}, which ${langName} does not normally use. Where it is a slip for another letter, or a letter of the other script, write the right one; keep it only where it really is part of a name.
` : ''}${data.talkFeedback?.length ? `- A previous attempt argued with itself on the page (${data.talkFeedback.map((q) => `"${q}"`).join(', ')}). Settle it first and write only the final wording: no correction, no "the original says", no note.
` : ''}${data.clockFeedback?.length ? `- A previous attempt moved a clock time to the other half of the day: ${data.clockFeedback.map((f) => `"${f.said}" for "${f.english}"`).join(', ')}. "Weekend afternoons from 11am" still starts at 11 in the morning, whatever the words around it say. Write every time in the half of the day the source gives.
` : ''}${data.toneFeedback?.length ? `- A previous attempt spoke in the plain style (${data.toneFeedback.map((q) => `"${q}"`).join(', ')}). The register named above holds for every sentence: the quick answer, the body, its bullet points and the FAQ answers.
` : ''}${data.ended ? `- This event has ALREADY TAKEN PLACE. The source is written as a record of what was announced; keep it that way.
  · TENSE: English can state a date without a tense ("The dates are September 3 and 4"), but Korean, Japanese and Chinese must choose one, and choosing the present makes a finished event read as upcoming. Write it as a record of what was announced, in the past — but say "scheduled" ONCE. Repeated ("was scheduled… was to be held… was planned…") it reads as a plan that fell through, and nothing says this one did.${ENDED_SCHEDULE[langName] ? `\n  · ${langName}: ${ENDED_SCHEDULE[langName]}` : ''}
  · But do NOT claim the event actually happened. "the schedule was" is right; "was held", "took place", "went ahead" are outcomes the source does not state.${data.tenseFeedback?.length ? `
  · A previous attempt wrote ${data.tenseFeedback.map((q) => `"${q}"`).join(', ')}. That reads as still to come, even for a holiday that recurs every year: this page is about THIS dated edition, which is over. Put every such sentence in the past as the announced schedule ("was set for", "the dates were") — not as "was held" or "took place", which claim it happened.` : ''}${data.outcomeFeedback?.length ? `
  · A previous attempt wrote ${data.outcomeFeedback.map((q) => `"${q}"`).join(', ')}. That either tells the reader to do something or says this edition actually happened ("se celebró", "열렸습니다", "開催されました"), and the source says neither. Rewrite that sentence as what was announced: the event was set for its dates and venue.` : ''}
  · Plain voice. A closing signpost such as "What it was, when and where." is not content: render it as one short natural sentence or fold it into the sentence before. Never unfold it into a list of questions ("what it was, when and where it was to be held, what was announced…") — that reads as machine-written.
  · Drop nothing: a question like "Where can I eat before the show?" keeps its answer, but the framing follows the same rule — it describes what was there, not what a reader should do now.
  · Add no instruction to check, confirm, verify, book, reserve or arrive early.` : ''}${data.event && !data.ended ? `- This is a dated event that has not happened yet, but this page stays online after it, so every sentence must still be true the day after it ends — as the English already is.
  · DATES: ${EVENT_TIMELESS[langName] || 'state the dates as a fact about this edition\'s schedule, never in the future tense.'}
  · Where the English says the organiser publishes tickets or details on its site, keep it a fact; practical tips stay what attendees usually do. Add no instruction to check, confirm, verify, book, reserve or arrive early.${data.timelessFeedback?.length ? `
  · A previous attempt wrote ${data.timelessFeedback.map((q) => `"${q}"`).join(', ')}. That is the future or the announcing present, which reads wrong once the event is over. Rewrite those sentences as the schedule of this edition, as above.` : ''}` : ''}

SOURCE
Title: ${data.title}
Description: ${data.description}
${data.quickAnswer ? `Quick answer: ${data.quickAnswer}` : ''}
${data.faq?.length ? `FAQ:\n${data.faq.map((f, i) => `${i + 1}. Q: ${f.q}\n   A: ${f.a}`).join('\n')}` : ''}

Body (markdown):
${data.body}`;
}

// The model occasionally spills the REST of the tool call into the first string
// field — a `description` that ends with "</description><parameter
// name="quickAnswer">…". The fields after the spill then arrive empty, so the
// page silently falls back to English while the file still looks translated.
// This shipped to 26 live posts before anyone saw it, because nothing checked.
// Cheap to detect, so check every field and retry rather than ever write it.
const SPILL = /<\/?(description|quickAnswer|title|body|faq|parameter|function_calls|invoke)\b|<parameter\s+name=/i;

// Phrases a translation of an ENDED event may not contain: reader instructions
// to check/book, and 'it was held' outcomes. Found live on 2026-09-04 in ko/ja/es
// translations whose English source had none of it.
export const ENDED_ADVICE = {
  ko: /확인하세요|확인하시기 바랍니다|확인해 주세요|예약하세요|미리 예약하(?:세요|시는 것이|는 것이 좋)|서둘러 예약|열렸습니다|개최되었습니다|진행되었습니다/,
  ja: /確認してください|ご確認ください|予約してください|早めに予約してください|早めの予約を|開催されました|行われました|実施されました/,
  es: /antes de reservar|reserva con antelación|confirma (?:antes|la fecha|el horario)|verifica antes|se celebró|tuvo lugar|se llevó a cabo/,
  zh: /请提前预订|请务必确认|出发前请确认|请预订|已举行|已经举行|顺利举行/,
};

// A sentence about PAST editions or the venue's history may say 'was held'; only
// a sentence about this edition may not. Judge sentence by sentence.
const ENDED_HISTORY = {
  ko: /과거|지난|이전|역대|매년|해마다|이래|이후로|부터 .*(?:열려|개최되어) ?왔|전통/,
  ja: /過去|これまで|以来|毎年|例年|以前|前回|歴代|伝統/,
  es: /anteriores|pasad[ao]s?|desde |cada año|históricamente|tradicionalmente|ediciones/,
  zh: /过去|历届|每年|以来|历来|往届|传统/,
};
function endedAdviceHit(text, advice, lang) {
  const history = ENDED_HISTORY[lang];
  for (const sentence of String(text).split(/(?<=[.。!?！？])\s+|\n+/)) {
    // A FAQ question ('when and where was it held?') is not a claim.
    if (/[?？]\s*$/.test(sentence.trim()) || /^\s*-?\s*q:/i.test(sentence)) continue;
    const m = sentence.match(advice);
    if (m && !(history && history.test(sentence))) return m;
  }
  return null;
}

function spilledField(out) {
  for (const [k, v] of Object.entries(out)) {
    if (typeof v === 'string' && SPILL.test(v)) return k;
  }
  for (const f of Array.isArray(out.faq) ? out.faq : []) {
    if (SPILL.test(String(f?.q ?? '')) || SPILL.test(String(f?.a ?? ''))) return 'faq';
  }
  return null;
}

// FAQ-only fallback for a post whose full translation keeps coming back
// malformed. Returns the translated entries, or null if this fails too.
const FAQ_TOOL = {
  name: 'submit_faq',
  description: 'Return the translated FAQ entries.',
  input_schema: {
    type: 'object',
    properties: {
      faq: {
        type: 'array',
        description: 'Translated FAQ, same order and count as the source.',
        items: { type: 'object', properties: { q: { type: 'string' }, a: { type: 'string' } }, required: ['q', 'a'] },
      },
    },
    required: ['faq'],
  },
};

async function translateFaqOnly(langCode, data) {
  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: NO_FORCED_TOOL ? 12000 : 4000,
      tools: [FAQ_TOOL],
      tool_choice: toolChoice('submit_faq'),
      messages: [{
        role: 'user',
        content:
          `Translate these ${data.faq.length} FAQ entries into ${LANGS[langCode]}. ` +
          `Return exactly ${data.faq.length}, in the same order. Keep place names and dates as written. ` +
          `Call submit_faq.\n\n${JSON.stringify(data.faq)}` + toolOnly('submit_faq'),
      }],
    });
    if (msg.stop_reason === 'max_tokens') return null;
    const got = msg.content.find((c) => c.type === 'tool_use')?.input?.faq;
    if (!Array.isArray(got)) return null;
    const clean = got.filter((f) => f?.q && f?.a);
    return clean.length >= data.faq.length ? clean : null;
  } catch {
    return null;
  }
}

// The one request a translation sends. Built in one place because the batch
// path (first attempts, half price) and the direct path (retries, and the whole
// run when there are few jobs) must send byte-for-byte the same thing.
function translateParams(langCode, data) {
  return {
    model: MODEL,
    // 8000 silently truncated the longest posts: the tool-use input was cut off
    // mid-JSON, the parser salvaged what it could, and the FIELDS AT THE END of
    // the schema — faq above all — came back empty. bangkok-the-grand-palace
    // (9KB source) failed its faq three retries in a row for exactly this
    // reason; the retries could never succeed, because the ceiling was the cause.
    // Opus: 24000 leaves room for its thinking on top of the longest body.
    max_tokens: NO_FORCED_TOOL ? 24000 : 16000,
    tools: [TOOL],
    tool_choice: toolChoice('submit_translation'),
    messages: [{ role: 'user', content: cachedRules(prompt(LANGS[langCode], data, PLACE_NAMES[data.region]?.[langCode]) + toolOnly('submit_translation')) }],
  };
}

// The prompt opens with rules that depend only on the language (~1,000 tokens
// with the tool), and Opus 5.5 caches from 512 — so the same text goes out as
// two blocks, the first marked for the cache: a read is a tenth of the input
// price (11-02; the 10-09 note "too short to cache" predates the 512 minimum).
// Same words, same order; only the split is new. Falls back to one string if
// the rules ever stop ending on this line.
const RULES_END = "- Do not add, remove, or embellish facts. Do not add a translator's note.\n";
function cachedRules(text) {
  const cut = text.indexOf(RULES_END);
  if (cut < 0 || cut + RULES_END.length >= text.length) return text;
  const at = cut + RULES_END.length;
  return [
    { type: 'text', text: text.slice(0, at), cache_control: { type: 'ephemeral' } },
    { type: 'text', text: text.slice(at) },
  ];
}

// A patch request: the English paragraphs the prose repair changed plus the
// current translation, answered with find/replace edits (lib/prose-patch.mjs).
function patchParams(langCode, job) {
  const langName = LANGS[langCode];
  return {
    model: MODEL,
    max_tokens: NO_FORCED_TOOL ? 8000 : 4000,
    tools: [EDIT_TOOL],
    tool_choice: toolChoice('submit_edits'),
    messages: [{
      role: 'user',
      content: patchPrompt(langName, REGISTER[langName] ?? `natural written ${langName}`, job.patch, docOf(job.cur)) + toolOnly('submit_edits'),
    }],
  };
}

// The current translation's translatable fields, or null if it cannot be read.
function readTranslation(path) {
  try {
    const raw = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const end = raw.indexOf('\n---', 3);
    const fm = yaml.load(raw.slice(4, end));
    const body = raw.slice(end + 4).trim();
    if (!fm?.title || !body) return null;
    return { title: fm.title, description: fm.description, quickAnswer: fm.quickAnswer || '', faq: fm.faq || [], body };
  } catch {
    return null;
  }
}

// Turn a patch reply into what translateOne expects from the model — the whole
// patched translation — so it passes through every gate a fresh translation
// does. null means "translate it in full instead": an edit that did not match
// exactly once, a cut or prose reply, or any error.
async function patchedReply(job, msg) {
  try {
    const m = msg || await client.messages.create(patchParams(job.lang, job));
    if (m.stop_reason === 'max_tokens') throw new Error('patch reply cut at max_tokens');
    const edits = m.content.find((c) => c.type === 'tool_use')?.input?.edits;
    // The whole translation as one marked text (lib/prose-patch docOf), so a
    // repair that changed the description, Quick Answer or a FAQ answer is
    // patched too, not only one that changed the body (2026-10-06).
    const doc = applyEdits(docOf(job.cur), edits);
    if (doc === null) throw new Error('an edit did not match the translation exactly once');
    const fields = fieldsOf(doc, (job.cur.faq || []).length);
    if (!fields) throw new Error('an edit disturbed a field marker or a FAQ entry');
    // An emptied field would be back-filled downstream (the description from
    // the title) and stamped current: refuse it (Codex, 10-06).
    for (const k of ['description', 'quickAnswer']) {
      if (String(job.data?.[k] ?? '').trim() && !fields[k]) throw new Error(`the patch emptied the ${k}`);
    }
    if (edits.length) patchStats.patched++; else patchStats.unchanged++;
    console.log(`     ✎ ${job.lang}/${job.id} — patched with ${edits.length} edit(s) instead of re-translating`);
    // `patched` lets translateOne tell a patch from a fresh translation: the
    // birth-time tense check must not judge paragraphs the patch never touched.
    return { stop_reason: 'tool_use', patched: true, content: [{ type: 'tool_use', input: { ...job.cur, ...fields } }] };
  } catch (e) {
    patchStats.fellBack++;
    console.log(`     ↻ ${job.lang}/${job.id} — patch unusable (${String(e.message).slice(0, 80)}), translating in full`);
    return null;
  }
}

// `pre` is a reply a batch already fetched. Every retry below calls this again
// without it; while batching is on, that request waits for the next batch
// round (lib/batch-rounds) instead of going direct at full price.
let deferDirect = false;
async function translateOne(langCode, srcId, data, hash, attempt = 1, pre = null) {
  if (!pre && deferDirect) throw new Deferred({ lang: langCode, id: srcId, data, hash, attempt });
  const msg = pre || await client.messages.create(translateParams(langCode, data));
  const out = msg.content.find((c) => c.type === 'tool_use')?.input;
  // The faq-only call below already refuses a reply cut at the ceiling; the
  // main call did not, and body is the LAST field in the schema — a cut body
  // with every other field intact passed every check, was stamped fresh, and
  // was never re-queued (2026-09-02). Same treatment as an empty answer.
  if (msg.stop_reason === 'max_tokens') {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — reply cut at max_tokens, retrying (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    throw new Error(`reply cut at max_tokens after ${attempt} attempts`);
  }
  // The model can close one field and open the next in XML *inside* a value
  // (2026-09-05, essentials topics ko): the text is then wrong and the
  // following key is lost entirely. Stochastic, so retry like the cases below.
  const spill = findToolSpill(out);
  if (spill.length) {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — tool-call spill in ${spill.join(', ')}, retrying (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    throw new Error(`tool-call spill in ${spill.join(', ')} after ${attempt} attempts`);
  }
  // A broken letter (U+FFFD). The batch reader cut multi-byte letters at network
  // chunk boundaries for eight days (lib/claude-batch.mjs) and 523 translations
  // shipped with one; nothing here looked. Whatever produces it next — a patch
  // applied to an already-broken file, another decoder — it is never written.
  // The English source is clean, so any U+FFFD in the reply is ours to refuse.
  if (out && JSON.stringify(out).includes(REPLACEMENT_CHAR) && !JSON.stringify(data).includes(REPLACEMENT_CHAR)) {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — broken letter (U+FFFD) in the reply, retranslating (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    throw new Error(`broken letter (U+FFFD) in ${langCode} output after ${attempt} attempts — not written`);
  }
  // An EMPTY answer is stochastic, exactly like the malformed and mangled-
  // syllable cases below — and it was the only one of the three that gave up on
  // the first try. That gap cost one Korean file a night, two nights running:
  // ko/toledo-monasterio-de-san-juan-de-los-reyes (08-11) and
  // ko/koh-phi-phi-monkey-bay (08-12), each while es/ja/zh of the SAME post
  // came back fine, and each one translating correctly the moment it was run
  // again by hand. A retry the script could have done itself was being done by
  // a person the next morning.
  if (!out?.body || !out?.title) {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — model returned nothing, retrying (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    throw new Error(`model returned no translation after ${attempt} attempts`);
  }
  // A body far shorter than its source is the same defect as an empty one,
  // with a title and a first sentence for camouflage: ko and es of
  // dubai-def-leppard-live-in-concert were 109 and 61 bytes against 4,302
  // (found 2026-09-02), carried a valid srcHash, and read as fresh forever.
  // Chinese runs at ~0.4 of the English length, so 0.2 is well under any real
  // translation and well over a one-liner.
  if (out.body.trim().length < 0.2 * String(data.body || '').trim().length) {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — body is ${out.body.trim().length} chars against ${data.body.length}, retrying (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    throw new Error(`translation body is a stub (${out.body.trim().length} chars) after ${attempt} attempts`);
  }

  // An English word standing where a CJK word belongs. 2026-09-07..09 the model
  // began emitting the GLOSS instead of the word — 観光 came back as
  // "observation" and 建立 as "completion", inside otherwise fluent Japanese,
  // and it reached the <title>, the meta description and the JSON-LD. The
  // prompt did not change in that window; the output drifted. Every existing
  // checker walked past it: audit-translations is paragraph-level by design and
  // audit-i18n-leaks samples six pages per type per language.
  //
  // Retry rather than write: the same post's other languages came back fine, so
  // this is per-call noise, not an input the model cannot handle. After three
  // attempts, throw — the caller keeps the previous translation, which is a
  // sentence older but not broken.
  // The FAQ has to be in here. It was not, and that is how one Chinese event
  // passed the tense gate with a fresh hash and still advertised itself as
  // upcoming: 定于 was only in an FAQ answer. The FAQ is rendered into
  // FAQPage JSON-LD, so it is the part search engines quote back.
  const parts = [out.title, out.description, out.quickAnswer, out.body, JSON.stringify(out.faq ?? '')].filter(Boolean);
  const drops = latinDrops(parts.join(String.fromCharCode(10)), langCode);
  if (drops.length) {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — English word where a ${langCode} word belongs (${drops.slice(0, 3).join(', ')}), retrying (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    throw new Error(`English words left in ${langCode} output after ${attempt} attempts: ${drops.slice(0, 5).join(', ')}`);
  }

  // A Hangul word glued into Japanese or Chinese — 「协재海水浴场」 reached a
  // <title>, its h1 and JSON-LD; 15 ja/zh files carried one (2026-10-05). The
  // paragraph check further down needs ten Hangul letters and reads the body
  // only, so it never saw a two-letter slip in a title. Retried like the other
  // slips; on the third attempt it is kept and logged, not thrown — a word in
  // the wrong script is a typo, a missing translation is an English page.
  const glueText = [out.title, out.description, out.quickAnswer, out.body,
    ...(Array.isArray(out.faq) ? out.faq.flatMap((f) => [f?.q, f?.a]) : [])].filter(Boolean).join('\n');
  // And a word of a third script in any language (休憩время, 周末брунч — 2027-01-01).
  const glue = [...scriptGlue(langCode, glueText), ...strayScript(glueText, `${data.title}\n${docOf(data)}`)];
  if (glue.length) {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — a word in another script in ${langCode} (${glue.slice(0, 2).join(', ')}), retrying (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    console.log(`     ⚠ ${langCode}/${srcId} — still has a word in another script after ${attempt} attempts: ${glue.slice(0, 3).join(', ')} (written)`);
  }

  // The model correcting itself in the text (lib/translator-talk). Kept and logged on
  // the third attempt: audit-translations then drops the file and the next step refills it.
  const talk = translatorTalk(glueText, langCode);
  if (talk.length) {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — argues with itself on the page (${talk[0].slice(0, 60)}), retrying (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, { ...data, talkFeedback: talk.slice(0, 3) }, hash, attempt + 1);
    }
    console.log(`     ⚠ ${langCode}/${srcId} — still argues with itself after ${attempt} attempts: ${talk[0].slice(0, 80)} (written)`);
  }

  // A letter Chinese or Japanese does not write (lib/odd-letters): asked about ONCE, by
  // name, because it can be right — a singer's name, a sign quoted in its own writing. A
  // patch is not asked: its other paragraphs were looked at when they were written.
  const strange = msg.patched ? [] : strangeLetters(glueText, langCode, `${data.title}\n${docOf(data)}`);
  if (strange.length) {
    if (!data.oddLetters && attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — unusual letter ${strange.slice(0, 3).map((o) => `${o.letter} (${o.around})`).join(', ')}, asking once more (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, { ...data, oddLetters: strange.slice(0, 6) }, hash, attempt + 1);
    }
    console.log(`     · ${langCode}/${srcId} — unusual letter kept: ${strange.slice(0, 4).map((o) => `${o.letter} (${o.around})`).join(', ')}`);
  }

  // The right digits in the wrong half of the day: "weekends from 11am" as 下午11点
  // (lib/clock-flip, 12-27). Asked about ONCE, by name, then kept: a rule read the
  // sentence, and a missing page is worse than one question too many. A patch is not
  // asked: its other paragraphs were compared when they were written.
  const flipped = msg.patched ? [] : flippedTimes(data, out, langCode);
  if (flipped.length) {
    const list = flipped.slice(0, 3).map((f) => `${f.said} for ${f.english}`).join(', ');
    if (!data.clockFeedback && attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — a clock time changed halves of the day (${list}), asking once more (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, { ...data, clockFeedback: flipped.slice(0, 6) }, hash, attempt + 1);
    }
    console.log(`     ⚠ ${langCode}/${srcId} — clock times still read twelve hours off the English: ${list} (written)`);
  }

  // The plain style (한다체, である体). The four sister translators have refused it since
  // 2026-12-25; this one, which writes the guides, only asked for the polite one and never
  // looked. 113 guides of the summer stood in it until 2027-01-02, and one Japanese guide
  // came out that way on 12-30. Asked about ONCE, by name, then kept: a guide in the wrong
  // voice is better than an English page. A patch is not asked: it edits a page that was
  // looked at when it was written.
  const spoken = [out.quickAnswer, out.body, ...(Array.isArray(out.faq) ? out.faq.map((f) => f?.a) : [])].filter(Boolean).join('\n');
  const tone = msg.patched ? null : wrongRegister(out.body, langCode) ?? wrongRegister(spoken, langCode);
  if (tone) {
    if (!data.toneFeedback && attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — ${tone}, asking once more (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, { ...data, toneFeedback: plainSentences(spoken, langCode).slice(0, 4) }, hash, attempt + 1);
    }
    console.log(`     ⚠ ${langCode}/${srcId} — still ${tone} (written)`);
  }

  // A ** that does not render. fixCjkBold (at write time, below) repairs the
  // one shape we can fix without guessing — punctuation before a CJK closer —
  // but a stray extra ** has no right answer to restore: which one is the
  // spare? On 2026-09-25 zh/austin-texas-farmers-market-at-mueller shipped
  // "…给不给随意。**" to the live page, and audit-translations found it only
  // after the publish. Same check as that audit, on what would be written.
  // 원문에도 글자로 남는 ** (코드 표기 등)는 번역 탓이 아니다 — 원문보다 많을
  // 때만 거절한다. 안 그러면 그런 글은 세 번 다 실패해 영영 번역되지 않는다(코덱스 09-26).
  const fixedBody = fixCjkBold(out.body.trim());
  const bold = literalBoldCount(fixedBody) > literalBoldCount(data.body) ? brokenBoldLine(fixedBody) : null;
  if (bold) {
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — ** that does not render (${bold.slice(0, 60)}), retrying (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    throw new Error(`broken bold in ${langCode} output after ${attempt} attempts: ${bold.slice(0, 80)}`);
  }

  // Reject a malformed translation instead of writing it. A dropped quickAnswer
  // is the same class of defect: the source had one, so a translation without it
  // renders the English paragraph on a Korean page.
  const bad =
    spilledField(out) ??
    (data.quickAnswer && !String(out.quickAnswer || '').trim() ? 'quickAnswer(누락)' : null) ??
    // Same defect, different field: the source has FAQs and the translation came
    // back without them. This slipped for months because only quickAnswer was
    // guarded — 21 translations shipped with `faq: []`, and since the page falls
    // back to the English FAQ when the translated one is empty, every one of
    // them rendered five English questions inside a Chinese or Spanish article.
    ((data.faq?.length ?? 0) > 0 &&
     (Array.isArray(out.faq) ? out.faq.filter((f) => f?.q && f?.a).length : 0) < data.faq.length
      ? `faq(${Array.isArray(out.faq) ? out.faq.length : 0}/${data.faq.length})`
      : null) ??
    // The QUESTION left in English with a translated answer: the count above
    // passed, the file got a fresh srcHash, and ten pages served English
    // questions in the visible FAQ and in FAQPage JSON-LD (2026-10-05 audit).
    // CJK: a question with no CJK letter is English. es: a question identical
    // to the source's is untranslated.
    (Array.isArray(out.faq) && out.faq.some((f, i) => untranslatedQuestion(langCode, f?.q, data.faq?.[i]?.q))
      ? 'faq(질문이 영어)'
      : null);
  // An ended event that still reads as upcoming. The prompt says this plainly
  // (line ~140) and the model still does it: re-translating 26 such files on
  // 2026-09-10 put the count UP, 16 to 25, because nothing checked the output.
  // The sibling defect — the translator ADDING advice to a finished event — has
  // been gated here since 2026-09-04; the tense itself never was, so the audit
  // found them every week and the repair pass rewrote them every week.
  // Same vocabulary the audit uses, so the two cannot drift apart.
  if (data.ended) {
    // Scope lives in lib/ended-event-tense.mjs: answers yes, questions no.
    // Sentence by sentence, skipping general norms ("보통 하루 동안 진행됩니다").
    const upcoming = [...new Set(upcomingClauses(out, langCode).map((h) => h.clause))];
    if (upcoming.length) {
      if (attempt < 3) {
        console.log(`     ↻ ${langCode}/${srcId} — finished event still reads as upcoming (${upcoming.slice(0, 2).join(' / ')}), retrying (attempt ${attempt + 1})`);
        // Name what was wrong. The retry used to be the same prompt again, and a
        // model that reads a yearly holiday as habitual ("Se celebra el 15 de
        // octubre…") made the same choice three times out of three, so the
        // repair put the old text back every day (es/phnom-penh-commemoration…,
        // 2026-10-16). A sentence the model cannot see as wrong, it will not fix.
        return translateOne(langCode, srcId, { ...data, tenseFeedback: upcoming.slice(0, 3) }, hash, attempt + 1);
      }
      throw new Error(`finished event still reads as upcoming in ${langCode} after ${attempt} attempts: ${upcoming.slice(0, 3).join(', ')}`);
    }
    // The opposite slip: "scheduled" said twice in one unit, which reads as a
    // cancellation (lib/ended-event-tense.mjs). A matter of voice, not of fact,
    // so the last attempt is kept rather than thrown away — a missing
    // translation shows the reader English, which is worse than a stiff one.
    const stacked = stackedSchedule(out, langCode);
    if (stacked) {
      if (attempt < 3) {
        console.log(`     ↻ ${langCode}/${srcId} — finished event says "scheduled" twice in ${stacked.unit}, retrying (attempt ${attempt + 1})`);
        return translateOne(langCode, srcId, data, hash, attempt + 1);
      }
      console.log(`     ⚠ ${langCode}/${srcId} — still stacks "scheduled" in ${stacked.unit} after ${attempt} attempts; kept`);
    }
  }

  // At birth, for an event that has not happened yet: the same vocabulary the
  // end-of-event audit will use, applied now, so the translation is born in the
  // form that stays true. A miss here is kept after three tries (the page is
  // correct today; the end-of-event repair is still there as the net), never
  // thrown — an upcoming event must not lose its translation over a verb.
  // Not on a patch (review 10-27): the paragraphs it left alone are the old
  // translation, and refusing the patch for them turned a cheap batch edit into
  // up to three full, direct re-translations. Once at most on a fresh one: the
  // vocabulary also catches practical sentences ("보안 검색은 입구에서
  // 진행됩니다"), and a third attempt must stay free for the gates that
  // throw.
  if (!bad && data.event && !data.ended && !msg?.patched) {
    const upcoming = upcomingHits(out, langCode);
    if (upcoming.length) {
      if (attempt < 2) {
        console.log(`     ↻ ${langCode}/${srcId} — upcoming event written as "will be held" (${upcoming.slice(0, 2).join(', ')}), retrying for a form that survives the date (attempt ${attempt + 1})`);
        return translateOne(langCode, srcId, { ...data, timelessFeedback: upcoming.slice(0, 3) }, hash, attempt + 1);
      }
      console.log(`     ⚠ ${langCode}/${srcId} — still dated in the future tense after ${attempt} attempts (${upcoming.slice(0, 2).join(', ')}); kept, the end-of-event repair will redo it`);
    }
  }

  if (!bad && data.ended) {
    const advice = ENDED_ADVICE[langCode];
    const fields = [out.description, out.quickAnswer, ...(Array.isArray(out.faq) ? out.faq.map((f) => `${f?.q} ${f?.a}`) : []), out.body].join('\n');
    const hit = advice && endedAdviceHit(fields, advice, langCode);
    if (hit) {
      if (attempt < 3) {
        console.log(`     ↻ ${langCode}/${srcId} — ended event, translation added "${hit[0]}", retrying (attempt ${attempt + 1})`);
        // Name the sentence, as the tense retry does. Told only "past tense", the
        // model wrote "se celebró" and was refused twice more with the same
        // prompt (es/tokyo-tokyo-legacy-half-marathon, 2026-10-20).
        const said = String(hit.input || hit[0]).trim().slice(0, 160);
        return translateOne(langCode, srcId, { ...data, outcomeFeedback: [...(data.outcomeFeedback || []), said].slice(-3) }, hash, attempt + 1);
      }
      throw new Error(`ended-event translation keeps adding advice/outcome ("${hit[0]}") after ${attempt} attempts — not written`);
    }
  }
  if (bad) {
    if (attempt < 3) return translateOne(langCode, srcId, data, hash, attempt + 1);
    // Three identical failures are not bad luck, they are a request the model
    // cannot satisfy in one shot. Observed on the George Town festival guide:
    // every attempt returned `faq` as a STRING instead of an array and a body
    // shortened from 4,437 to 1,598 characters — the whole payload degrades
    // together, and retrying the same prompt can only reproduce it. Ask for
    // the FAQ on its own, where the answer is small enough to hold its shape.
    // Same lesson as the region-intro generator: split the request, don't
    // repeat it (2026-08-06).
    if (String(bad).startsWith('faq(')) {
      const rescued = await translateFaqOnly(langCode, data);
      if (rescued) {
        console.log(`     ↻ ${langCode}/${srcId} — FAQ re-requested on its own (${rescued.length}/${data.faq.length})`);
        out.faq = rescued;
      } else {
        throw new Error(`translation malformed after ${attempt} attempts (${bad}), FAQ-only retry also failed — not written`);
      }
    } else {
      throw new Error(`translation malformed after ${attempt} attempts (${bad}) — not written`);
    }
  }

  // The Korean mangled-syllable tic: 쯤 comes back as 쯽·쯍·쯈·쯀, 퍼 as 퍁, 딪 as
  // 딖. The nightly audit has caught this class every morning since 2026-08-08 —
  // 16 pages, then 14 more the next day — and every one was repaired by hand,
  // because nothing checked before writing. It is stochastic, so a fresh attempt
  // almost always comes back clean; it is NOT repairable in code (쯤 and 쪽 both
  // corrupt into the ㅉ block, so only the sentence says which was meant).
  // Deliberately does not throw: a mangled syllable is a typo, while refusing to
  // write leaves the whole page in English — the audit still reports whatever
  // survives three attempts.
  if (langCode === 'ko') {
    const mangled = koMangledSyllables(out);
    if (mangled.length) {
      if (attempt < 3) {
        console.log(`     ↻ ko/${srcId} — mangled syllable(s) ${mangled.join(' ')}, retranslating (attempt ${attempt + 1})`);
        return translateOne(langCode, srcId, data, hash, attempt + 1);
      }
      console.log(`     ⚠ ko/${srcId} — still mangled after ${attempt} attempts: ${mangled.join(' ')} (written; audit will flag it)`);
    }
  }

  // The whole page can come back in the WRONG LANGUAGE. On 2026-08-15 the
  // rewrite prompt showed every language Korean's 합니다체 as a register
  // example, and 93 Simplified-Chinese rewrites came back entirely in Korean
  // and shipped live; 13 older ones had gone undetected. The audit caught it
  // that night — after the push, which is exactly the position the ko-syllable
  // gate above was written to end. The same rules the audit judges by now run
  // BEFORE the file is written, so a wrong-script page never reaches the repo.
  // Unlike the mangled syllable this one DOES throw after three attempts: an
  // unwritten page falls back to English, which a Chinese reader can at least
  // recognize as not-their-language, while Korean prose under a Chinese URL is
  // simply a broken page. The post re-queues on the next run via srcHash.
  const wrongScript = scriptLeakFlags(langCode, String(out.body || '').replace(/\r\n/g, '\n'), {
    source: [data.title, data.description, data.quickAnswer, data.body].join('\n'),
  });
  if (wrongScript.length) {
    const kinds = [...new Set(wrongScript.map(([t]) => t))].join(', ');
    if (attempt < 3) {
      console.log(`     ↻ ${langCode}/${srcId} — output is not ${langCode} (${kinds}), retranslating (attempt ${attempt + 1})`);
      return translateOne(langCode, srcId, data, hash, attempt + 1);
    }
    throw new Error(`translation came back in the wrong language after ${attempt} attempts (${kinds}) — not written`);
  }

  // Plain characters only in frontmatter (see lib/unescape-entities.mjs).
  out.title = unescapeEntities(out.title);
  out.description = unescapeEntities(out.description);
  out.quickAnswer = unescapeEntities(out.quickAnswer);
  if (Array.isArray(out.faq)) out.faq = out.faq.map((f) => (f && typeof f === 'object' ? { ...f, q: unescapeEntities(f.q), a: unescapeEntities(f.a) } : f));

  // An English date the model left as it was ("November 22, 2026에") becomes
  // the language's own date — a rewrite, not a model call (lib/localize-dates, 10-09).
  // An English clock time the same way ("11am至6pm" → 上午11点至下午6点): the
  // prompt's KEEP AS-IS keeps the value, the rule writes it as the crowd box
  // beside it does (lib/localize-clock, 11-04). And miles, feet or acres left alone
  // become kilometres, metres and hectares (lib/metric-units, 12-26).
  const D = (t) => (typeof t === 'string' ? metricUnits(localizeClock(localizeEnglishDates(t, langCode), langCode), langCode, data.title) : t);
  // "현재는 매일 …", 「目前每天…」: hours are said without the word (lib/plain-hours, 12-26).
  const plain = (t) => (data.event ? t : plainHours(t, langCode));
  out.title = D(out.title);
  out.description = plain(D(out.description));
  out.quickAnswer = plain(D(out.quickAnswer));
  out.body = plain(D(out.body));
  const region = REGION_OF.get(srcId);
  const turned = region
    ? unreverseGuideTitle(out.title, langCode, cityNamesFor(region, langCode), '', { aboutCity: isAboutCity(data.title, region) })
    : null;
  if (turned) { console.log(`     ⇄ ${langCode}/${srcId} — city was in front of the title, turned round`); out.title = turned; }
  if (Array.isArray(out.faq)) out.faq = out.faq.map((f) => (f && typeof f === 'object' ? { ...f, q: D(f.q), a: plain(D(f.a)) } : f));
  // These fields are printed as plain text: a *title* there shows its stars.
  Object.assign(out, unstarFields(out, langCode));
  // A long dash carried over from English sentence-building is not how these
  // languages are written (lib/dash-prose).
  Object.assign(out, dashFields(out, langCode));
  out.body = dashBody(out.body, langCode);
  // Each section keeps the level the English has; a lone "#" is a second <h1>.
  out.body = keepHeadingLevels(out.body, data.body);
  // 31 December under the name of the lunar eve (lib/new-years-eve).
  Object.assign(out, solarEveFields(out, langCode, [data.title, data.description, data.quickAnswer, JSON.stringify(data.faq ?? []), data.body].join('\n')));
  const fm = {
    lang: langCode,
    slug: srcId,
    srcHash: hash,
    title: out.title,
    description: out.description || out.title,
    ...(out.quickAnswer ? { quickAnswer: out.quickAnswer } : {}),
    faq: faqInStep(out.faq, data.faq),
  };
  // Korean/Japanese write ranges with a tilde ("4~5월", "11시~12시"). In Markdown a
  // tilde is the strikethrough marker, so two of them in one paragraph struck out
  // everything between (hit 308 posts). Escape them in the BODY — frontmatter
  // (quickAnswer/faq) renders as plain text and must stay unescaped.
  // Same class of defect as the tilde, and the same right place to fix it:
  // CommonMark cannot close ** when punctuation precedes the closer and a word
  // character follows — which is exactly how CJK writes a glossed proper noun
  // ("**왓 랏차부라나(Wat Ratchaburana)**와"). 145 files were repaired by hand on
  // 2026-08-01 and eleven more arrived with the translations written since,
  // because nothing stopped the translator producing them.
  // A translation inherits its shape from the English source, but the model
  // reflows as it goes — and Japanese and Chinese have no spaces to break a
  // long run of text, so paragraphs re-merge into walls that the English side
  // no longer has. Same sentence-boundary split, translated words untouched.
  const body = reflow(fixCjkBold(out.body.trim().replace(/(?<!\\)~/g, '\\~'))).body;
  // js-yaml leaves a hash like 818631094e44 unquoted (not a float under its
  // YAML 1.1 rules), but Astro's YAML 1.2 parser reads it as scientific
  // notation and the number then fails the schema's z.string() — twelve
  // translations broke the build that way on 2026-08-01. Quote the hash line
  // ourselves; the bare-hex pattern can't touch a line js-yaml already quoted.
  const fmText = yaml
    .dump(fm, { lineWidth: -1 })
    .replace(/^srcHash: ([0-9a-f]{12})$/m, "srcHash: '$1'");
  const file = `---\n${fmText}---\n\n${body}\n`;
  const dir = join(OUT, langCode);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${srcId}.md`), file, 'utf8');
}

// ── gather work ──────────────────────────────────────────────
const files = (await readdir(POSTS)).filter((f) => f.endsWith('.md'));
const langs = ONLY_LANG ? [ONLY_LANG] : Object.keys(LANGS);
const jobs = [];
let posts = 0;

for (const f of files) {
  if (posts >= LIMIT) break;
  const id = f.replace(/\.md$/, '');
  // CRLF-normalize BEFORE hashing: a Windows checkout (core.autocrlf) must
  // produce the same srcHash as the LF checkout on CI, or every local run
  // would see every translation as stale.
  const raw = (await readFile(join(POSTS, f), 'utf8')).replace(/\r\n/g, '\n');
  const end = raw.indexOf('\n---', 3);
  let fm;
  try { fm = yaml.load(raw.slice(4, end)); } catch { continue; }
  // Drafts are skipped unless the caller named this slug — see lib/translate-scope.mjs
  // for why (a photo-held draft kept a broken translation nothing could repair).
  if (!translatable(fm, id, NAMED_IDS)) continue;
  const body = raw.slice(end + 4).trim();
  if (!body) continue;

  // An ended event is translated as the record it now is (2026-09-04): the
  // translator used to add its own '확인하세요 / 確認してください / antes de reservar'
  // and '열렸습니다' even when the English had none.
  const endedRaw = fm.eventEndDate || fm.eventStartDate;
  const endedDay = endedRaw instanceof Date ? endedRaw.toISOString().slice(0, 10) : String(endedRaw || '').slice(0, 10);
  const ended = fm.category === 'event' && !!endedDay && endedDay < new Date().toISOString().slice(0, 10);
  const data = { title: fm.title, description: fm.description, quickAnswer: fm.quickAnswer, faq: fm.faq, body, ended, event: fm.category === 'event', region: String(fm.region ?? '') };
  REGION_OF.set(id, String(fm.region ?? ''));
  // Through the shared reader, so a tool that re-stamps a translation's hash
  // (resync-rating-badges, resync-prose-ratings) computes the identical value.
  // They used to build it from the pieces themselves and got it subtly wrong.
  const hash = srcHashOfPostFile(raw);
  let queuedForThisPost = false;
  for (const lang of langs) {
    if (!LANGS[lang]) continue;
    if (!wanted(lang, id)) continue;
    // --only names files that are already there and WRONG, so it overwrites like
    // --force does, but scoped to what was named.
    if (!FORCE && !ONLY.length) {
      const existing = join(OUT, lang, `${id}.md`);
      if (existsSync(existing)) {
        // A file whose stored srcHash matches the source is genuinely up to
        // date. A MISMATCH means the English prose was edited after this
        // translation was written — before hash tracking that file was skipped
        // forever and served the outdated prose. A legacy file with no hash is
        // treated as current (the 2026-08-01 backfill stamped the whole tree).
        const stored = storedHash(existing);
        if (stored === null || stored === hash) continue;
        // Stale because the weekly prose repair edited a sentence or two: patch.
        // Only when it is cheaper: a rewrite of most of the page (an ended
        // event) is translated in full — patching it cost twice as much.
        const found = patchFor(PATCHES[id], stored, hash);
        const patch = found && patchIsCheaper(found, docOf(data)) ? found : null;
        if (found && !patch) patchStats.tooBig = (patchStats.tooBig || 0) + 1;
        const cur = patch && readTranslation(existing);
        // A patch keeps the translation's own questions, so a question the English
        // lost would stay on the page under a fresh hash (Codex, 12-24).
        if (cur && (cur.faq?.length ?? 0) === (data.faq?.length ?? 0)) {
          jobs.push({ lang, id, data, hash, patch, cur });
          queuedForThisPost = true;
          continue;
        }
      }
    }
    jobs.push({ lang, id, data, hash });
    queuedForThisPost = true;
  }
  if (queuedForThisPost) posts++;
}

console.log(`${jobs.length} translation(s) to do across ${posts} post(s) · model ${MODEL} · concurrency ${CONCURRENCY}`);
if (!jobs.length) { console.log('Nothing to translate — all up to date.'); process.exit(0); }

// ── first attempts through the Message Batches API (half price) ─
// Translation is most of the automation's Claude bill and nobody waits on it.
// A big run (the daily publish, the weekly prose-repair wave) sends every first
// attempt as one batch; whatever comes back is checked by exactly the same
// gates below, and anything missing — batch late, errored, cancelled — is
// translated directly as before. TRANSLATE_BATCH=0 turns it off.
// The wait is 120 min because a one-request probe on 2026-09-27 took 74 min
// to come back: batches are cheap, not fast.
// Since 2026-11-02 every size goes as a batch, retries included (lib/batch-rounds
// has the measurements); a small one waits at most SMALL_WAIT_MIN, so a slow
// batch delays a repair step by that much and then goes direct as before.
const BATCH_MIN = Number(process.env.TRANSLATE_BATCH_MIN || 1);
const SMALL_JOBS = 8, SMALL_WAIT_MIN = 30;
// The wait is also capped by what is left of the GitHub job, when the job says
// when it started (JOB_T0, epoch seconds). The publish job had no such cap: on
// 2026-10-01 it waited the full 120 min for a batch, then 68 min more in the
// repair step's own batches, and committed at minute 220 of the 360 the runner
// allows — a slow day would have lost every post with the runner. Reserved: the
// 30 min a cancelled batch takes to wind down (claude-batch CANCEL_WAIT_MIN)
// and 70 for direct translation plus the steps up to the commit. Discover-events
// computed this inline; doing it here covers every caller, including
// repair-flagged-translations, which spawns this script with the same env.
const JOB_LIMIT_MIN = 360, RESERVE_MIN = 30 + 70;
// Measured when asked, not once at the top: the retry rounds come later.
const jobLeftMin = () => process.env.JOB_T0
  ? JOB_LIMIT_MIN - RESERVE_MIN - (Date.now() / 1000 - Number(process.env.JOB_T0)) / 60
  : Infinity;
const waitBudget = () => Math.min(Number(process.env.TRANSLATE_BATCH_WAIT_MIN || 120), Math.floor(jobLeftMin()));
const batchWaitMin = waitBudget();
if (jobLeftMin() !== Infinity) console.log(`batch wait budget: ${Math.max(0, batchWaitMin)} min (job time left after reserve: ${Math.floor(jobLeftMin())} min)`);
const batching = process.env.TRANSLATE_BATCH !== '0' && batchWaitMin >= 30 && jobs.length >= BATCH_MIN;
// A batch that ran out its wait means the API is slow today, and a run that has
// already waited SMALL_WAIT_MIN in batches has spent its patience: everything
// after either goes direct, so a slow day costs one wait, not one per round
// (alt-photos.yml has no JOB_T0 to stop it otherwise; Codex, 11-02).
let slowBatch = false, batchMs = 0;
async function timedBatch(items, waitMin) {
  const t0 = Date.now();
  const got = await runBatch(client, items, { waitMin });
  batchMs += Date.now() - t0;
  if (Date.now() - t0 >= waitMin * 60e3) slowBatch = true;
  return got;
}
const prefetched = batching
  ? await timedBatch(jobs.map((j) => ({ id: `${j.lang}/${j.id}`, params: j.patch ? patchParams(j.lang, j) : translateParams(j.lang, j.data) })),
      jobs.length < SMALL_JOBS ? Math.min(batchWaitMin, SMALL_WAIT_MIN) : batchWaitMin)
  : new Map();
deferDirect = batching && !slowBatch;

// ── run with a small concurrency pool ────────────────────────
let done = 0, failed = 0;
const deferred = [];
const failLine = (j, e) => console.log(`  ⚠️  ${j.lang}/${j.id} — ${String(e.message).slice(0, 120)}`);
await pool(jobs, CONCURRENCY, async (j) => {
  try {
    let pre = prefetched.get(`${j.lang}/${j.id}`) || null;
    // Was in the batch and came back with nothing (errored, or a broken letter
    // runBatch threw away): direct, as before, not a second wait in a round.
    if (!pre && !j.patch && batching) pre = await client.messages.create(translateParams(j.lang, j.data));
    if (j.patch) pre = await patchedReply(j, pre);
    await translateOne(j.lang, j.id, j.data, j.hash, 1, pre);
    done++;
    console.log(`  ✅ ${j.lang}/${j.id}  (${done}/${jobs.length})`);
  } catch (e) {
    if (e instanceof Deferred) { deferred.push(e.job); return; }
    failed++;
    failLine(j, e);
  }
});

// ── retries and patch fallbacks: one batch per round ──────────
if (deferred.length) {
  console.log(`${deferred.length} retr(y/ies) or fallback(s) deferred to a batch round`);
  const r = await settleInRounds(deferred, {
    concurrency: CONCURRENCY,
    batch: async (todo) => {
      // What is left of this run's SMALL_WAIT_MIN, not a fresh 30 each round
      // (Codex, 11-02: 29 min of first batch + 30 per round added up).
      const w = Math.min(waitBudget(), Math.floor(SMALL_WAIT_MIN - batchMs / 60e3));
      if (slowBatch || w < 5) { deferDirect = false; return new Map(); }
      // A string id: runBatch skips a falsy one, and index 0 is falsy (the
      // first deferred job went direct in the fake-API run, 11-02).
      const got = await timedBatch(todo.map((q, i) => ({ id: `q${i}`, params: translateParams(q.lang, q.data) })), w);
      if (slowBatch) deferDirect = false;
      return new Map([...got].map(([k, v]) => [Number(k.slice(1)), v]));
    },
    direct: (q) => client.messages.create(translateParams(q.lang, q.data)),
    run: async (q, reply) => {
      await translateOne(q.lang, q.id, q.data, q.hash, q.attempt, reply);
      console.log(`  ✅ ${q.lang}/${q.id}  (attempt ${q.attempt}, batch round)`);
    },
    onFail: failLine,
  });
  done += r.done;
  failed += r.failed;
  console.log(`TRANSLATE_ROUNDS deferred=${deferred.length} rounds=${r.rounds} done=${r.done} failed=${r.failed}`);
}
console.log(`\nDone. ${done} translated, ${failed} failed.`);
// A machine-readable line so the workflow can say HOW MUCH failed. On
// 2026-08-06 the run reported "글 번역 실패" to Telegram and every one of the
// 18 posts turned out to be translated — a few individual jobs had failed and
// the whole step was announced as broken. An alarm that overstates is an alarm
// that gets ignored, which is how the real problems that week went unread.
console.log(`TRANSLATE_SUMMARY done=${done} failed=${failed} jobs=${jobs.length}`);
if (jobs.some((j) => j.patch)) {
  console.log(`TRANSLATE_PATCH patched=${patchStats.patched} unchanged=${patchStats.unchanged} fell_back=${patchStats.fellBack} too_big=${patchStats.tooBig || 0}`);
}
if (failed) process.exitCode = 1;
