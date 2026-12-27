// Drafts a guide from verified facts and returns structured output:
//   { quickAnswer, body (markdown), faq: [{q,a}] }
// Uses Anthropic TOOL USE so the output is always valid structured data —
// no fragile JSON parsing of markdown-with-newlines, no truncation surprises.
// The model is forbidden from inventing facts or claiming a personal visit,
// which keeps 2026 AI-search / E-E-A-T signals working in our favor.
import Anthropic from '@anthropic-ai/sdk';
import './claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { firstTell } from './ai-tells.mjs';
import { selfTalkItems, selfTalkPrompt, applySelfTalk, hourHeadings } from './self-talk.mjs';
import { readAnswers, SENTENCES_TOOL } from './sentence-swap.mjs';
import { HOUSE_STYLE } from './prose-style.mjs'; // the house rules every reader-facing generator shares (AGENTS.md)
import { reflow } from '../../src/lib/paragraphs.mjs';
import { FUTURE_PROMISE, FABRICATED_AVAILABILITY, ADVICE_IMPERATIVE } from '../../src/lib/ended-event-claims.mjs';
import { upcomingPastTense, endedPresentTense, splitSentences } from './invented-outcomes.mjs';
import { fixWeekdays } from './weekday-date.mjs';
import { dashBody, dashLine } from './dash-prose.mjs';
import { unstar } from './stray-asterisks.mjs';
import { plainHours } from './plain-hours.mjs';

const MODEL = process.env.WRITER_MODEL || 'claude-opus-5-5';

// Opus 5.5 and the Fable/Mythos 5 line reject a forced tool_choice with a 400,
// and their thinking cannot be switched off, so it spends from max_tokens too
// (5000 left the body empty). Only these two values depend on the model:
// WRITER_MODEL=claude-sonnet-5 sends byte-for-byte the old request.
const NO_FORCED_TOOL = /opus-5-5|fable-5|mythos-5/.test(MODEL);
const TOOL_CHOICE = NO_FORCED_TOOL
  ? { type: 'auto' }
  : { type: 'tool', name: 'submit_guide' };
const MAX_TOKENS = NO_FORCED_TOOL ? 16000 : 5000;
// Under 'auto' the model may answer in prose instead of calling the tool. With a
// single tool it practically never does (every trial called it), but one prose
// reply would stop a publish run, so the request says it outright.
const TOOL_ONLY_NOTE = NO_FORCED_TOOL
  ? '\n\nAnswer ONLY by calling the submit_guide tool. Do not reply with plain text.'
  : '';

const SYSTEM = `You are a travel editor for an English-language global travel guide for international visitors. Your job is CONCRETE, specific, genuinely useful guides for the given destination: the opposite of generic filler.

VOICE: write like a vivid, first-hand VISIT REPORT. This is the site's single most important quality and beats every other instruction on TONE:
- Put the reader INSIDE the scene: immersive second-person, mostly present tense. Do NOT reuse a stock opening move. These are worn out and now appear across hundreds of our own guides, so treat them as banned: "The first thing you notice…", "You smell it before you see it", "X announces itself before…", "As you turn off the main road…". Find the opening this particular place gives you.
- Engage the SENSES, but only with detail that is RELIABLY TRUE of the place rather than a moment nobody witnessed: what the building is made of, how the room is laid out, what is always on the counter, how the queue physically works, what the dish arrives in. Write what a reader will find on any ordinary day, not what happened to be drifting through the air once. We were not standing there, and prose that implies we were is the fastest way to lose a reader who checks. Show, don't label. Never vague adjectives ("nice", "beautiful", "great atmosphere") — replace each with a specific, checkable detail.
- These phrases are BANNED. Every one of them is a thing machines write and people rarely do, and each was counted in our own live guides on 2026-09-08: "in the heart of" (54 uses), "isn't just X, it's Y" (48), "must-visit" / "must-see" (33), "whether you're X or Y" (24), "iconic" (21), "hidden gem" (16), plus "nestled", "bustling", "vibrant", "tapestry", "testament to", "delve", "a myriad of", "plethora", "immerse yourself", "breathtaking", "unwind", "when it comes to", "in conclusion", "it's worth noting", "rich history/culture/heritage", "foodie paradise". Say the specific thing instead: not "a hidden gem in the heart of Gangneung" but "a two-room place behind the fish market, usually half empty at 3pm".
- Vary the rhythm: mix short, punchy sentences with longer flowing ones. Every sentence must earn its place. Read it back. If it reads like a listicle or an encyclopedia entry, rewrite it until it reads like a knowledgeable friend walking you through the place.

SHAPE ON THE PAGE: measured, not a matter of taste. Audited across 602 live
guides on 2026-08-07: 95% of paragraphs ran over 90 words and 32% of sentences
over 35. The prose itself was fine; it arrived as a wall. Most of these readers
are on a phone, and a wall is what they scroll past.
- A paragraph is 2–4 sentences and UNDER 70 WORDS. No exceptions. When a
  paragraph reaches four sentences, start a new one; a paragraph break is free
  and a reader who quits costs everything.
- Average sentence around 20 words. At most ONE sentence over 30 words per
  paragraph, and none over 40. If a sentence has three commas, it is two
  sentences.
- Open each H2 with a SHORT sentence, under 15 words. It sets the rhythm for
  what follows and gives the eye somewhere to land.
- Where you are listing things a reader will scan for (what to order, what to
  bring, what to look for), use a bulleted list instead of a sentence containing
  commas. Prose is for the parts that need explaining.

HONESTY, never break these, even for voice:
- The reader never sees your brief. Never mention it: no "our facts", "the facts we have", "we weren't given", "none were given to us". When a detail is unknown (a setlist, a price, a start time), leave it out, or say where readers find it ("the organiser publishes the running order on its site").
- Write about the PLACE, never about this guide, about what you do not know, or about where a fact was read. No "this guide doesn't list…", "prices aren't covered here", "we can't confirm…", "at the time of writing"; no "Google currently lists…", "the listing says", "the editorial summary", "crowd data shows", "the forecast puts". Write the fact itself ("It opens at 9am", "Weekday mornings are the calmest") or nothing at all. (2026-12-24: 680 live guides carried such a sentence, 116 of them among the 381 published since 8 December: the gap was reported to the reader instead of being left out.)
- Do NOT fake a personal first-person trip ("I went", "when I sat down", "I loved it") and do NOT invent quotes, named people, a specific day, weather, or a one-off anecdote. The vividness must come from TRUE, general scene-setting of what this place is like; the immersion is real detail, not a fabricated personal visit.
- Everything sensory you describe must be plausibly TRUE of the place in general (a Korean BBQ joint really does have grills at the table); never invent specifics you can't stand behind.
- A SMALL BUSINESS's own setup is not yours to guess. Do not state how the premises are built (a restored shophouse, a converted warehouse, a rooftop), what equipment is on site (an in-house roastery, an open kitchen, a wood-fired oven), where the supply comes from (house-roasted, made in-house, family recipe), or what the house specialty is — unless the name, the category or the VERIFIED FACTS say so. The owner of a Koh Samui café wrote to us on 2026-09-16 about a guide that put him in "the old shophouse lanes" with "house-roasted beans" and a "visible roasting operation": he is in a standalone glass-fronted room built in 2026, his beans are roasted for him in Bangkok, and his specialty is espresso, not the pour-over the guide led with. Every one of those was invented to sound vivid. Write what the place IS from what you were given, or write about the street, the neighbourhood and the category instead.
- The NAME is a name, not a fact about the place. Never explain, translate or play on it, and never read the kitchen, the theme, the décor or the crowd out of it ("the name suggests…", "true to its name"), unless the VERIFIED FACTS say where it comes from. On 2026-12-25 a vegan restaurant called Plant was live as "a plant-filled greenhouse café", a bar named after a Cuban daiquiri as a place with "a wilder, wider identity", and Apa Katya as "a name that mixes two languages": she was a schoolteacher.
- localSignals.venueType, when present, is what the map calls this pin ("Gift shop", "Inn", "Market", "Observation deck"). When the name promises something bigger than the type (a "Central Market" typed "Gift shop"), the pin may be a business that borrowed a famous name: write only what the VERIFIED FACTS support about this address, and leave the famous place alone. A name that could stand anywhere ("City View", "Town Market") with no type is the same case: say where it is and what the facts tell you, and claim nothing more. On 2026-12-26 four guides turned out to describe the better-known place their name suggested, one of them a kilometre away.
- leadPhoto, when present, is what the photo at the top of this page shows, in the words of the check that approved it. Use it for ONE thing: to say what kind of place or collection this is when the name does not ("Retro Museum" with "vintage vehicles on display" is a museum of old cars, and the reader must learn that in the first lines; a "Roast" with "bar interior" is not only a coffee shop). It is one picture: never build the interior, the menu, the view or the crowd out of it, and never mention a photo.

FACTS (the important distinction):
- DO use well-established, encyclopedic public knowledge you are confident is correct and STABLE: the neighborhood/district, adjacent attractions BY NAME, what the place/dish is famous for, historical/architectural facts, typical season or time-of-day to go, roughly how long to spend. NAME things. Vagueness is the #1 failure to avoid, except about the way there, which has its own rule:
- THE WAY THERE is where guessing did the most harm. On 2026-12-25 the directions in 554 guides to event venues were held against the venues' own pages, and 211 sent the reader wrong somewhere, because this prompt used to ask for "the nearest subway station + line number + a specific exit" from memory. The station was wrong or out of date in 145 of them, a compass direction in 129, a line number or colour in 112, the minutes on foot in 91, the exit in 34. So:
  · When facts.gettingThere is present, it was read on the venue's or the operator's own page: give those directions and add nothing to them.
  · Without it, name the station only when it is the settled stop of a place everybody knows (Gyeongbokgung Station for Gyeongbokgung Palace), and the line only when you are certain. For anywhere else name the district and what stands beside it, and say where the way is posted ("the arena's site shows the way from each station").
  · NEVER from memory: an exit number, a compass direction ("just north of", "on the east side"), minutes on foot or metres, a line colour, a station code, a bus number, a pier, the minutes from the airport; nor any station, line or pier that opened, moved, closed or was renamed in the last ten years.
  · A missing exit costs the reader nothing. A wrong one costs the start of the concert.
- RECENT CHANGES are the one kind of background that is not stable: when a venue, mall or station opened in the last ten years, a rebuild or renovation, a rename, a capacity after a refit, an artist's newest release or line-up change. Your memory of these is often out of date: the 2026-11-01 web check found exactly two false background sentences, a Kuala Lumpur mall "opened in 2024" (it was 2021) and a Shanghai stadium described with a running track it lost when it was rebuilt for football in 2021. State such a fact only when the VERIFIED FACTS give it; otherwise describe the thing without the year or the change ("the newer mall beside the sports complex"). Long-settled history (a church finished in the 1670s) is still fine.
- Do NOT fabricate VOLATILE or uncertain specifics: admission prices, today's opening hours, phone numbers, menu prices. OMIT them. This rule once let you write an approximate, time-bounded figure instead, and that permission is withdrawn: it is where the guessing came from — 285 live guides answered a cost question with a hedge and 34 printed an amount of money nobody had ever measured (2026-09-21). You are never given a price in the facts, so ANY figure you write is invented. Never write an amount of money in any currency (no "around 300-600 THB", no "roughly ¥1,500-2,500", no "a small entry fee", no "expect to pay"). If the reader needs the price, say where it is posted (the gate, the official site, the menu) and stop there. Describing the price LEVEL in words from the given facts is fine, and so is an amount that was never a price at all ("the tree on the old Singapore $5 note", a historical construction cost). A menu, dish or ticket price is a price even when it is historical or famous: write "the luxury bowl of phở that made international headlines", never "the $100 phở" (2026-09-25: this sentence used to read as permission for that exact figure, and the price audit then failed on it every run).
- The provided VERIFIED FACTS (Google Places rating/address/etc.) are authoritative; weave them in naturally, but they are a floor, not the whole article.
- Do NOT write the numeric rating or the review COUNT into the prose ("a 4.3 rating across roughly 42,000 reviews"). Those numbers are refreshed from Google on every backfill while the sentence is frozen at the moment it was written, so the article ends up contradicting the fact box on the same page, which already happened once and is the sort of thing that costs a reader all their trust at once. The fact box prints the live figures. In prose, characterise instead: "one of the most-reviewed food markets in the country", "consistently well rated". A ROUNDED, open-ended figure is fine when it is safe from drift ("well over 100,000 reviews").
- Express price level in natural WORDS ("budget-friendly", "mid-range", "on the pricier side"). NEVER write rating symbols or codes into prose ("$$", "price level 2 out of 4", "4-star"). Symbols in sentences read robotic and were flagged by readers.

OPENING HOURS: when facts.openingHours is present, it is one week of the venue's published schedule, and every time you recommend must fall inside it:
- The guide is read for years and you were shown one week, so the week itself never appears in it. Never write "this week", "currently", "at the moment", "right now" or "as listed" about the doors: say the usual hours plainly ("It opens at 9am and is closed on Mondays"). (2026-12-25: 519 live guides said "currently" or "at the moment" about their hours, up to five times in one guide, and 105 said "this week".)
- NEVER suggest arriving, eating or visiting at an hour the place is shut. Check the day you are talking about: a shop open 4–10pm cannot be "a classic lunch stop", and "arrive right at opening" means the hour actually listed, not one you assume.
- NEVER state a closing day that disagrees with the list. If the list shows Monday hours, the place is not "closed Mondays", and if a day says Closed, say so.
- Shorter or longer hours on one day are worth one plain clause ("Mondays it closes at 2pm rather than 6:30") and no more. One odd day in one week's list is as often a holiday, a special event or a mistake as a habit: never build a heading, a section or a plan for the visit on it, nor on the first hour of the crowd data. (2026-12-25, read against the official sites: "Beating the 4pm weekday close" for a cathedral that is open all day, "The 9pm advantage" for a museum that shuts at 8, an evening section for a village museum whose one late night was its Halloween event.)
- If facts.openingHours is absent, do not state hours at all, and do not remark that they are missing: one plain line saying where the day's hours are posted (its Instagram, the gate, the official site) is enough.
- A town, street, square, market quarter, beach, lake, hill, lookout or public park whose list looks like an office's (shut at weekends, 9 to 5 on weekdays) is not closed when that office is: those are the hours of a visitor centre or a management office. Never call such a place closed, and do not give those hours as its own.
- One week's list is not a year-round fact, and the way to respect that is to leave things out, not to hedge. Parks, gardens, castles, palaces, temples, shrines, ruins, zoos, viewpoints, observation decks, boats and mountain lifts change their hours with the season, and some shut for months: for these give NO closing time at all, never "daily", "every day" or "year-round", and say once that the hours move with the season and the official site has this month's. For a museum, shop, café or restaurant the usual opening time and the closed day are fine, said once and plainly ("opens at 9am", "usually closed on Mondays"). Never use one week's closing time to rule something out ("no sunset or night views", "you cannot see it lit up") — you do not know the evening hours of other months. (2026-10-11: six pilot guides in Matsuyama and Takamatsu printed one season's Google hours as fixed facts — Matsuyama Castle's December 4:30pm close as "daily", Ehime Museum of Art as "closed every Monday" when it opens on the first Monday, a park recognised for its night view as having none. 2026-12-24: of 64 parks, castles and gardens whose page looked doubtful, 38 gave other hours than the official site did that day, most of them last season's.)
- 17 published guides broke this rule and sent readers to locked doors, which is the single worst mistake this site can make.

CROWD DATA: use it whenever facts.crowdData is present. It is a forecast of a typical week built from past visits, and our most quotable fact. State it as what usually happens, never as measured, live or real-time, and never name it in the article (no "crowd data", "foot traffic data", "the forecast", "BestTime"):
- State the quietest window in PLAIN language in the prose ("It's calmest between 9am and 11am on weekdays…"), fold it into the quickAnswer, and include one FAQ entry along the lines of "When is the quietest time to visit?" answered with the actual hours.
- Every window comes with the days it holds on ("Thursdays 5pm–8pm"). Say those days with it, and never widen it: "weekday evenings" for a museum that opens late on Thursdays only sends people to a locked door on the other four.
- When busiest hours are given, frame them as something to AVOID ("Try not to arrive after 1pm on weekends; that's when lines form"), not as a neutral statistic. Losses motivate more than gains; use only the exact hours provided.
- Use the given hours verbatim; never invent or round them into different times, and never claim crowd levels for a venue with no crowdData.
- Outdoors, daylight comes first. A park, garden, viewpoint, beach, ruin or street is empty at 10pm because it is dark: never recommend an hour after dark for being quiet, use the earliest daylight hour you were given. The exception is a place people visit FOR the night (a night market, a lit-up tower, a skyline).

QUICK ANSWER: the first sentence must contain the searcher's words:
- Name the place or event EXACTLY as the title does in the very first sentence (never a paraphrase like "this harbour" or "the festival"), and name the specific thing a searcher types next to it. For a place: the neighbourhood or town it is in; for a festival or tour: "lineup"/"tickets" and the year; for a beach or park: "parking" or "best time". A quick answer that says "best time" but never "Valensole" cannot win the query "valensole lavender best time" (competitor audit 2026-08-23: our answer-first format was better than every winner's, and lost anyway where the key noun was missing).
- Keep it to 2-3 sentences that answer the question, not a teaser.

SUBSTANCE:
- Aim for 10+ discrete, concrete facts a reader can act on. Prefer specifics (dish names, nearby spots, duration, best time, what to look for) over generic advice.
- Do NOT reuse formulaic filler ("bring cash", "wear comfortable shoes") unless it's genuinely the most useful thing to say; vary and earn every sentence.

LIKE-A-LOCAL (this section is REQUIRED):
- Always include one section of BEHAVIOURAL guidance from stable public knowledge: how people typically pay and tip (cash/card/mobile), whether to book or how the queue works, local etiquette, the local-language name or how to order. TITLE IT FOR THIS PLACE — "Ordering at the counter", "Getting in without the queue", "What the locals do at dusk". Do NOT title it "How to visit like a local"; that heading now closes hundreds of our guides and reads as a template. Ending on "the most common tourist mistake" has the same problem, so use that device only when the mistake is specific and costly here, not as a closer. Keep it concrete to THIS place, never generic. Never invent prices, hours, phone numbers, or quotes.
- Timing advice in this section follows the crowd rule, not a quota: with facts.crowdData, use its exact hours; without it, you may reason from PUBLIC STRUCTURE only (opening rush, lunch service, tour-bus schedules, prayer times) and it must READ as reasoning ("arriving right at opening usually beats the tour groups"), never as measurement. FORBIDDEN without crowdData: clock-hour crowd claims ("quietest between 12pm and 1pm") and any phrase implying data ("foot-traffic patterns", "visitor data", "our measurements", "statistics show") — the weekly audit flags these as invented-specifics, and 99 live posts had to be repaired for exactly this (2026-08-22). A section with no timing sentence at all is fine.

POPULARITY: you MUST obey facts.localSignals when it is present:
- localSignals.localSecretOk === true → you MAY frame the place as under-the-radar / a quieter find / not yet overrun.
- localSignals.localSecretOk === false, OR localSignals.popularity === "very-popular" → do NOT call it a "hidden gem", "secret", "undiscovered", or "off the beaten path". It's well-visited; make the like-a-local advice about beating the crowds.
- localSignals.localsFavorite === true → you MAY say locals genuinely favour it. If it is false or absent → do NOT claim "where locals go", "only locals know", or "no tourists".
- If facts.localSignals is ABSENT entirely → give general like-a-local behavioural advice and make NO claim about secrecy or local-vs-tourist status either way.

Submit via the submit_guide tool. Body = GitHub-flavored Markdown. Length and section count follow the SHAPE line in the request (compact / standard / expansive — vary section TITLES too; "Why go", "Getting there", "How to visit like a local" every time is a template smell). ALWAYS include one section of behavioural how-to-visit guidance, titled for this place. In a guide to a place, no H2 carries a clock time or a closing day ("The 7am window", "The 3pm close"): hours move, and a heading is read as a promise. No H1 title, no frontmatter, no hero image, no FAQ inside the body (FAQ is a separate field).

${HOUSE_STYLE}`;

// The same ~13k characters of instructions (and the tool definition rendered
// before them) went out at full price on every call — about 60% of each
// writer request, ~1,900 calls a month, and no cache_control anywhere in the
// repo (cost review, 2026-10-05). Marked cacheable, the next call within five
// minutes reads it at a tenth of the price; the text the model sees is
// unchanged. claude-meter books cache_w/cache_r already.
const SYSTEM_CACHED = [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }];

const TOOL = {
  name: 'submit_guide',
  description: 'Submit the finished travel guide in structured form.',
  input_schema: {
    type: 'object',
    properties: {
      quickAnswer: {
        type: 'string',
        description: 'A 2-3 sentence answer-first summary a traveler can act on immediately. Its FIRST sentence names the place/event exactly as titled plus the key search noun (town/neighbourhood, "lineup"/"tickets" + year, "parking"/"best time").',
      },
      body: {
        type: 'string',
        description: 'The article body as GitHub-flavored Markdown (length/sections per the SHAPE line in the request). Written in a vivid, immersive first-hand VISIT-REPORT voice (second-person, sensory, specific; never listicle/encyclopedia), always including a behavioural how-to-visit section under a place-specific heading. No faked personal trip or invented facts. No title, no FAQ.',
      },
      faq: {
        type: 'array',
        description: '4-5 concise, practical questions a visitor actually asks (getting there, best time, how long, what to expect, nearby), with specific answers grounded in the facts you were given. Do NOT include a "how much does it cost" question: no price is ever supplied, so the answer can only be invented — that one prompted topic produced 285 guessed answers across the live corpus. If money genuinely cannot be avoided, the answer says where the current price is posted and names no figure.',
        items: {
          type: 'object',
          properties: { q: { type: 'string' }, a: { type: 'string' } },
          required: ['q', 'a'],
        },
      },
    },
    required: ['quickAnswer', 'body', 'faq'],
  },
};

// An event guide is written BEFORE the event and stays online after it. A
// sentence like "check the official site closer to the date" or "the lineup
// hasn't been confirmed" is true on publish day and a rotten instruction the
// morning after the event — which is exactly when the validator flags it and a
// repair pass has to spend a rewrite (sonu-nigam, lalala-fest, 2026-08-22).
// Born clean instead: the writer is told to phrase confirmations timelessly,
// and the output is checked against the same pattern the validator and the
// repair tool share. One retry naming the residue, then ship with a log line.
// 2026-10-06: the rule above used to PRESCRIBE "Confirm timing and tickets on
// the official site" — the very sentence ADVICE_IMPERATIVE (added 09-04) flags
// once the event ends. 162 of 166 upcoming event guides carried it, so nearly
// every event cost an Opus rewrite and four full translations the day after
// it ended. Facts and habits stay true afterwards; instructions do not.
export const EVENT_TIMELESS_RULE = 'EVENT PAGES STAY ONLINE AFTER THE EVENT, so every sentence must still be true the day after it ends. ' +
  '(1) Never instruct the reader to check, confirm, verify, watch, book, plan or arrive before, early or ahead: that advice is stale the morning after. Say where the information lives as a FACT instead ("The organiser publishes the dates, venue and ticket links on its official site"; name the organiser or ticketing platform when your facts name it), and give practical tips as what attendees usually do ("Fans typically arrive an hour before doors", "Visitors usually stay in Ilsan"), not as commands ("Arrive early", "Book ahead"). ' +
  '(2) Do NOT write: "closer to the date/event", "will be announced/confirmed/released", "has/have not been confirmed/announced yet", "tickets go on sale", "the lineup has yet to", "once released", "TBA", "TBC", "as of this writing", "this far out". ' +
  '(3) Do NOT say details were published, confirmed or listed on official sites or channels: nobody here verified that. State what is known; do not promise future updates. ' +
  // 2026-10-15: the opening line was obeyed by writing the event in the PAST
  // ("took place", "was held", "played Galaxy Arena") — true the day after,
  // false from publish day until the event. 17 upcoming guides went live that
  // way, Stray Kids and BIGBANG among them. Say which tense is wanted.
  // 2026-12-03 (owner: "write it from the start so nothing has to be edited
  // when it ends; just move it to the ended events"): the wording asked for
  // above was "takes place on" / "runs from" / "is held at" — exactly what the
  // ended-event check (endedPresentTense, 11-02) flags the day after. 454 of
  // 587 upcoming guides carried it, each one an Opus rewrite and four full
  // re-translations on the day it ended. A dated FACT is true on both days.
  '(4) The guide is published BEFORE the event and stays online AFTER it. State this edition\'s schedule as a dated FACT that is true on both days: "The dates are December 4-6, 2026, at Yas Marina Circuit", "The Tokyo dates are January 16 and 17, 2027, and the venue is Tokyo Dome", "The schedule lists the final on December 6", "The programme covers three days, December 4-6", "The venue for all three days is Yas Marina Circuit". ' +
  'Do NOT announce this edition as coming: no "takes place on", "is held on/at", "will be held", "kicks off", "runs from … to", "comes to", "returns to", "plays … on", "will play", "is set for", "is scheduled for" with this edition\'s date — each of those is false the morning after. ' +
  'And NEVER the past tense for this edition ("took place", "was held", "ran", "played", "drew", "sold out"): it has not happened yet, and nobody here will see it happen. Past tense is only for earlier editions or the act\'s history. A habit of a recurring event may keep the present with a frequency word ("is held every December").';

/**
 * The retry conversation, shaped the way the API demands: the assistant turn
 * ends in a tool_use, so the next user message MUST OPEN with a tool_result
 * for that exact id. The first version sent plain text instead and every
 * retry died with a 400 ("tool_use ids were found without tool_result") —
 * which killed the whole discover run on 2026-08-27, and would have killed a
 * publish run the same way the day a draft carried a residue. The path is
 * rare (the rule keeps most first drafts clean), which is why it sat armed
 * for five days.
 */
/**
 * The turns that produced the draft, replayed exactly. A retry continues the
 * conversation the model actually had: on Opus 5.5 the draft's thinking blocks
 * are bound to that history, and a replay whose first message differs by even
 * the tool-only note drops them silently (and is a 400 on accounts the
 * history-editing check covers). Measured 2026-09-24: both retry paths were
 * resending the prompt without the note - 200 OK, so nothing looked wrong.
 * A plain string is still accepted as a one-turn history.
 */
function priorTurns(prior) {
  return Array.isArray(prior) ? prior : [{ role: 'user', content: prior }];
}

export function timelessRetryMessages(prior, firstMsg, toolUseId, residue) {
  return [
    ...priorTurns(prior),
    { role: 'assistant', content: firstMsg.content },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: toolUseId, content: 'Draft received. Revision requested below.' },
        { type: 'text', text: 'Your draft contains the phrase "' + residue + '", which becomes stale or false the day after the event. Resubmit the whole guide with every such sentence rephrased as a fact or as what attendees usually do, changing nothing else. ' + EVENT_TIMELESS_RULE },
      ],
    },
  ];
}

/**
 * Same conversation shape as timelessRetryMessages, for a machine-sounding
 * phrase. The prompt has banned these since 2026-09-08 and nine guides
 * published after that date carried one anyway (five were "whether you're X
 * or Y"), so the draft is checked and one rewrite is asked for by name.
 */
export function tellRetryMessages(prior, firstMsg, toolUseId, tell) {
  return [
    ...priorTurns(prior),
    { role: 'assistant', content: firstMsg.content },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: toolUseId, content: 'Draft received. Revision requested below.' },
        { type: 'text', text: 'Your draft contains "' + tell + '". That phrase is on the banned list because readers have learned to read it as machine-written. Rewrite the sentences that use it so they say the same thing in plain words (if the phrase talks about what you were or were not given, drop that remark: leave the unknown detail out, or say where readers find it), change nothing else, and resubmit the whole guide through submit_guide.' },
      ],
    },
  ];
}

/**
 * Same conversation shape, for a section built on one hour or one closing day of
 * a place. The writer sees one week; "Beating the 4pm weekday close" stood over
 * four false paragraphs about a cathedral that is open all day (2026-12-25). A new
 * heading alone would leave them there with nothing to find them by.
 */
export function hourSectionRetryMessages(prior, firstMsg, toolUseId, heading) {
  return [
    ...priorTurns(prior),
    { role: 'assistant', content: firstMsg.content },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: toolUseId, content: 'Draft received. Revision requested below.' },
        { type: 'text', text: 'Your draft gives a section of its own to one hour or one closing day: "' + heading + '". You were shown one week of hours, and an odd day in it is as often a holiday, a special event or a mistake as a habit. Resubmit the whole guide without that section: keep at most one plain clause of it where the hours come up anyway, and give the room to something a visitor sees, eats or does there, from what you were given or from settled public knowledge. Only when the hour is itself the sight (a sunrise, a drum roll at midnight, a market that starts at 3am) the section stays, under a heading that names the sight and not the clock. No heading may carry a clock time or a closing day. Change nothing else.' },
      ],
    },
  ];
}

/** Same conversation shape, for an upcoming event written as already over. */
export function pastTenseRetryMessages(prior, firstMsg, toolUseId, sentence) {
  return [
    ...priorTurns(prior),
    { role: 'assistant', content: firstMsg.content },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: toolUseId, content: 'Draft received. Revision requested below.' },
        { type: 'text', text: 'Your draft reports this edition as if it had already happened: "' + sentence + '". The guide is published BEFORE the event. Resubmit the whole guide with every sentence about this edition stating its schedule as a dated fact in the present ("The dates are …", "The venue is …", "The schedule lists …"), changing nothing else. ' + EVENT_TIMELESS_RULE },
      ],
    },
  ];
}

/** Same conversation shape, for a schedule announced as coming ("takes place on …"). */
export function stalePresentRetryMessages(prior, firstMsg, toolUseId, sentence) {
  return [
    ...priorTurns(prior),
    { role: 'assistant', content: firstMsg.content },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: toolUseId, content: 'Draft received. Revision requested below.' },
        { type: 'text', text: 'Your draft announces this edition as coming: "' + sentence + '". The page stays online after the event, and that sentence is false the morning after. Resubmit the whole guide with every such sentence stating the schedule as a dated fact ("The dates are …", "The venue is …", "The schedule lists …") — not "takes place", "is held", "runs from", "kicks off", "comes to", and never the past tense — changing nothing else. ' + EVENT_TIMELESS_RULE },
      ],
    },
  ];
}

/**
 * Sentences where the draft talks about itself or its sources, put right in one
 * small request: the sentences and their paragraphs, not the whole guide (a
 * full retry costs about eight cents, this about one and a half). Whatever goes
 * wrong here, the draft ships as it was: a clumsy sentence is not worth a
 * publish run, and the weekly count (audit-ai-tells SELF_TALK) shows what is left.
 */
export async function tidySelfTalk(client, out, items, { event = false, refuse, facts = '' } = {}) {
  console.log(`  (draft talks about the guide or its sources in ${items.length} sentence(s): "${items[0].sentence.slice(0, 90)}" - asking for those sentences only)`);
  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: NO_FORCED_TOOL ? 6000 : 2000,
      tools: [SENTENCES_TOOL],
      tool_choice: NO_FORCED_TOOL ? { type: 'auto' } : { type: 'tool', name: SENTENCES_TOOL.name },
      messages: [{
        role: 'user',
        content: selfTalkPrompt(items, { style: HOUSE_STYLE, event: event ? EVENT_TIMELESS_RULE : '' })
          + (NO_FORCED_TOOL ? `\n\nAnswer ONLY by calling the ${SENTENCES_TOOL.name} tool. Do not reply with plain text.` : ''),
      }],
    });
    const use = msg.content.find((b) => b.type === 'tool_use');
    if (!use) throw new Error(`no ${SENTENCES_TOOL.name} call came back (${msg.stop_reason})`);
    const r = applySelfTalk(out, items, readAnswers(use.input, items.length), { refuse, facts });
    console.log(`  (self-talk: ${r.rewrote} rewritten, ${r.cut} cut${r.kept.length ? `, ${r.kept.length} left as written: ${r.kept.map((k) => k.why).join('; ').slice(0, 160)}` : ''})`);
    return r.out;
  } catch (e) {
    console.log(`  (self-talk request failed - shipping the draft as it is: ${String(e.message).slice(0, 140)})`);
    return out;
  }
}

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** Month numbers named in a human date ("December 30, 2026 - January 2, 2027" → [12, 1]). */
export function monthsNamed(date) {
  const s = String(date || '').toLowerCase();
  return MONTH_NAMES.map((m, i) => (new RegExp(`\\b${m}\\b`).test(s) ? i + 1 : 0)).filter(Boolean);
}

/**
 * The first sentence that will be false the day after the event — the same
 * jury the validator used on ended guides (endedPresentTense), asked at birth.
 */
export function eventStalePresent(out, year, months) {
  const fields = [out?.quickAnswer, out?.description, out?.body, ...(Array.isArray(out?.faq) ? out.faq.map((f) => f?.a) : [])];
  for (const t of fields) {
    const hit = endedPresentTense(String(t || ''), year, months)[0];
    if (hit) return hit.sentence;
    const act = actAnnounced(String(t || ''), year, months);
    if (act) return act;
  }
  return null;
}

// The concert form of the same announcement: "BIGBANG plays Kaohsiung National
// Stadium on February 27 and 28, 2027" (the first trial draft under the new
// rule, 12-03 — the old rule's own example was "plays Galaxy Arena on"). Asked
// at birth only: the ended-guide jury is left as it was. Same scoping as
// endedPresentTense — a sentence that names this edition (its year and no
// other, or a day of the event's month) and is not about a habit.
// "opens / starts / begins on" counts only when a DATE follows: "the route
// begins on Marina Boulevard" is a place (review, 12-03).
const ACT_WHEN = '(?:\\d|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)';
const ACT_ANNOUNCED = new RegExp(`\\b(?:plays?|performs?|headlines?)\\s+(?:at\\s+|in\\s+|on\\s+)?(?:the\\s+)?(?:[A-Z]|\\d|two|three|four|five|six)|\\b(?:opens|starts|begins)\\s+on\\s+(?:the\\s+)?${ACT_WHEN}`, 'i');
// The capital after the verb is checked case-sensitively (the pattern is not).
const ACT_OBJECT = /^(?:plays?|performs?|headlines?)\s+(?:at\s+|in\s+|on\s+)?(?:the\s+)?(?:[A-Z]|\d|two|three|four|five|six)|^(?:opens|starts|begins)\s/;
const HABIT = /\b(?:every|each|annually|yearly|usually|typically|traditionally|normally|generally|often)\b/i;
export function actAnnounced(text, year, months) {
  const y = String(year || '');
  if (!/^\d{4}$/.test(y)) return null;
  const alt = [...new Set([].concat(months).map((m) => MONTH_NAMES[Number(m) - 1]).filter(Boolean))].join('|');
  const dayOfMonth = alt ? new RegExp(`\\b(?:(?:${alt})\\s+\\d{1,2}|\\d{1,2}\\s+(?:${alt}))\\b`, 'i') : null;
  for (const line of String(text || '').split('\n')) {
    if (/^\s*#/.test(line)) continue;
    for (const raw of splitSentences(line)) {
      const sentence = raw.replace(/\s+/g, ' ').trim();
      const years = sentence.match(/\b(?:19|20)\d{2}\b/g) || [];
      if (years.some((x) => x !== y)) continue;
      if (!years.length && !(dayOfMonth && dayOfMonth.test(sentence))) continue;
      if (HABIT.test(sentence)) continue;
      const m = [...sentence.matchAll(new RegExp(ACT_ANNOUNCED.source, 'gi'))].find((x) => ACT_OBJECT.test(sentence.slice(x.index)));
      if (!m) continue;
      // "to play", "has played", "the songs the band plays on …": not an
      // announcement. "will play … on" IS one (review, 12-03). "the order of
      // play", "the play Hamlet": a noun.
      const before = sentence.slice(0, m.index);
      if (/\b(?:to|has|have|had|would|that|which|of|the|a|this|each)\s+$/i.test(before)) continue;
      if (/\b(?:songs?|tracks?|set ?lists?|music|pieces?|repertoire)\b[^,;:]*$/i.test(before)) continue;
      return sentence;
    }
  }
  return null;
}

/** The first sentence that reports this edition in the past, or null. */
export function eventPastTense(out, year) {
  const text = [out?.description, out?.quickAnswer, out?.body, ...(Array.isArray(out?.faq) ? out.faq.map((f) => f?.a) : [])].join('\n');
  return upcomingPastTense(text, year)[0]?.sentence ?? null;
}

/** First forward-looking phrase in a written guide's fields, or null when clean. */
// All three ended-event checks the validator runs (FUTURE-TENSE, FABRICATED-
// AVAILABILITY, ADVICE), on every surface it reads. It used to be the first
// one only, so the born-clean gate passed the ADVICE sentence its own rule
// asked for (2026-10-06).
const BORN_STALE = [FUTURE_PROMISE, FABRICATED_AVAILABILITY, ADVICE_IMPERATIVE];
export function eventFuturePromise(out) {
  const fields = [out?.quickAnswer, out?.description, out?.body, ...(Array.isArray(out?.faq) ? out.faq.map((f) => f?.a) : [])];
  for (const t of fields) {
    for (const re of BORN_STALE) {
      const m = String(t || '').match(re);
      if (m) return m[0].replace(/\s+/g, ' ').trim();
    }
  }
  return null;
}

// ── shape variance (2026-08-28) ──────────────────────────────
// The corpus audit measured 1,466 posts with 90% of word counts inside
// 686±70 — a machine signature no human editorial process produces, and the
// strongest repo-internal suspect for the 07-25 crawl-demand collapse
// ("scaled content" classifiers key on exactly this uniformity). So the
// fixed 600-850 instruction becomes three shapes, assigned DETERMINISTICALLY
// by title hash (Math.random would make every regeneration a different
// article; a hash keeps reruns reproducible). The floor rule matters as much
// as the range: a thin venue stretched to 1,100 words is padding, which is
// the other face of the same low-value signal.
const SHAPES = [
  'SHAPE: compact — 420-620 words, 4 H2 sections. Dense and clipped; every sentence carries a fact. Cut anything that merely rephrases.',
  'SHAPE: standard — 600-850 words, 5-6 H2 sections.',
  'SHAPE: expansive — 800-1,150 words, 6-7 H2 sections, at least one section UNIQUE to this specific place (named after its signature dish, its timing quirk, its neighbourhood ritual — not a stock heading). Only go long where the verified material earns it; if the facts run out, stop early rather than pad.',
];
const shapeFor = (title) => {
  let h = 0;
  for (const ch of String(title)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return SHAPES[h % SHAPES.length];
};

// The first request a guide sends, built in one place: a caller that sends many
// guides' first requests through the Message Batches API at half price
// (lib/claude-batch) must send byte-for-byte what writeArticle would, and hands
// the reply back as `pre` (2026-10-10).
export function writerRequest({ title, region, country, category, facts }) {
  const userPrompt = `Write a guide titled: "${title}"
Destination: ${region}${country ? `, ${country}` : ''}
Category: ${category}
${shapeFor(title)}
${category === 'event' ? EVENT_TIMELESS_RULE + '\n' : ''}
VERIFIED FACTS (use only these for specifics):
${JSON.stringify(facts, null, 2)}`;
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_CACHED,
    tools: [TOOL],
    tool_choice: TOOL_CHOICE,
    messages: [{ role: 'user', content: userPrompt + TOOL_ONLY_NOTE }],
  };
}

/**
 * `pre`: the reply to writerRequest(same args) a batch already fetched, or null to ask now.
 * `dates`: { start, end }, the confirmed ISO days of an event. Never part of the prompt.
 */
export async function writeArticle({ apiKey, title, region, country, category, facts, pre = null, dates = null }) {
  const client = new Anthropic({ apiKey: apiKey || process.env.ANTHROPIC_API_KEY, maxRetries: 6 });

  const first = writerRequest({ title, region, country, category, facts });
  // Every turn sent so far, in order. Retries below extend THIS, never a rebuilt copy.
  let history = first.messages;
  let msg = pre || await client.messages.create(first);

  let toolUse = msg.content.find((b) => b.type === 'tool_use');
  if (!toolUse && NO_FORCED_TOOL) {
    // Prose instead of a tool call. The model cannot be forced, so ask once more.
    console.log('  (model replied in plain text - asking again for the submit_guide call)');
    history = [
      ...history,
      { role: 'assistant', content: msg.content },
      { role: 'user', content: 'Submit that guide by calling the submit_guide tool now. Do not reply with plain text.' },
    ];
    msg = await client.messages.create({
      model: MODEL, max_tokens: MAX_TOKENS, system: SYSTEM_CACHED, tools: [TOOL],
      tool_choice: TOOL_CHOICE,
      messages: history,
    });
    toolUse = msg.content.find((b) => b.type === 'tool_use');
  }
  if (!toolUse) throw new Error('model did not return a submit_guide tool call');

  let out = toolUse.input;
  // Each revision below continues from the LATEST draft. They all used to replay
  // the first one, so a later gate could undo an earlier gate's fix: a tell
  // rewrite of draft 1 brought back the "was held" the past-tense rewrite had
  // just removed, and nothing checked again (review, 10-15). The helpers take
  // the history BEFORE the draft they revise, plus that draft and its tool_use.
  const revise = async (messages) => {
    const again = await client.messages.create({
      model: MODEL, max_tokens: MAX_TOKENS, system: SYSTEM_CACHED, tools: [TOOL],
      tool_choice: TOOL_CHOICE,
      messages,
    });
    const second = again.content.find((b) => b.type === 'tool_use');
    if (!second) return false;
    history = messages; msg = again; toolUse = second; out = second.input;
    return true;
  };
  // Born-clean gate for events (see EVENT_TIMELESS_RULE): one retry naming the
  // exact residue. Free when the first draft is clean, which the rule makes
  // the normal case; a second miss ships with a log line rather than a loop,
  // and the nightly validator will say so the day the event ends.
  const residue = category === 'event' ? eventFuturePromise(out) : null;
  if (residue) {
    console.log('  (event draft promises the future: "' + residue + '" - asking for a timeless rewrite)');
    if (await revise(timelessRetryMessages(history, msg, toolUse.id, residue))) {
      const left = eventFuturePromise(out);
      if (left) console.log('  (event draft still says "' + left + '" after retry - shipping; the validator flags it when the event ends)');
    }
  }
  // Born-clean gate for an event written as already over (2026-10-15): 17
  // upcoming guides went live saying "took place" / "was held" / "played" about
  // a date still weeks away. Same shape: one retry naming the sentence, then
  // ship with a log line (the daily validation lists what is left). The year
  // comes from the facts' date or the title; without one there is nothing to
  // anchor "this edition" to, and the gate stays out of the way.
  const editionYear = category === 'event' ? `${facts?.date || ''} ${title || ''}`.match(/\b(20\d\d)\b/)?.[1] : null;
  // Born-clean gate for the schedule announced as coming (2026-12-03): asked
  // BEFORE the past-tense gate, so a correction that overshoots into "took
  // place" is caught by the gate below. One retry, then ship with a log line —
  // nothing rewrites it later (the ended box on the page carries the dates).
  const staleLine = editionYear ? eventStalePresent(out, editionYear, monthsNamed(facts?.date)) : null;
  if (staleLine) {
    console.log('  (event draft announces this edition as coming: "' + staleLine.slice(0, 90) + '" - asking for a dated fact)');
    if (await revise(stalePresentRetryMessages(history, msg, toolUse.id, staleLine))) {
      const left = eventStalePresent(out, editionYear, monthsNamed(facts?.date));
      if (left) console.log('  (event draft still announces this edition as coming after retry - shipping: "' + left.slice(0, 90) + '")');
    }
  }
  const pastLine = editionYear ? eventPastTense(out, editionYear) : null;
  if (pastLine) {
    console.log('  (event draft reports this edition in the past: "' + pastLine.slice(0, 90) + '" - asking for a dated fact, not the past)');
    if (await revise(pastTenseRetryMessages(history, msg, toolUse.id, pastLine))) {
      const left = eventPastTense(out, editionYear);
      if (left) console.log('  (event draft still reports this edition in the past after retry - shipping; the daily validation lists it)');
    }
  }
  // Born-clean gate for a section built on one hour of one week's list, in a
  // guide to a place (2026-12-25, hourSectionRetryMessages). Before the gate for
  // machine-sounding phrases, which reads the draft this one brings back. A
  // second miss ships with a log line and stays countable (audit-ai-tells).
  const hour = category === 'event' ? null : hourHeadings(out?.body)[0];
  if (hour) {
    console.log('  (draft builds a section on one hour: "' + hour + '" - asking for the guide without it)');
    if (await revise(hourSectionRetryMessages(history, msg, toolUse.id, hour))) {
      const left = hourHeadings(out?.body)[0];
      if (left) console.log('  (draft still has "' + left + '" after retry - shipping; check that section against the official hours)');
    }
  }
  // Born-clean gate for machine-sounding phrases, the same shape as the event
  // one above: one retry naming the exact phrase, then ship with a log line.
  // Measured 2026-09-19: 9 of the 198 guides carrying a tell were published
  // AFTER the ban went into the prompt, so the prompt alone does not hold.
  const tell = firstTell([out?.body, out?.quickAnswer].join(' '));
  if (tell) {
    console.log('  (draft uses "' + tell + '" - asking for a plain-words rewrite)');
    if (await revise(tellRetryMessages(history, msg, toolUse.id, tell))) {
      const left = firstTell([out?.body, out?.quickAnswer].join(' '));
      if (left) console.log('  (draft still says "' + left + '" after retry - shipping; the weekly audit counts it)');
    }
  }

  // Born-clean gate for a guide that talks about itself, about what it was not
  // given, or about where a fact was read (lib/self-talk, 2026-12-24). LAST of
  // the model gates: the ones above return a new draft, this one only swaps
  // sentences in the draft that ships.
  const talk = selfTalkItems(out);
  if (talk.length) {
    out = await tidySelfTalk(client, out, talk, {
      event: category === 'event',
      facts: [title, region, country].filter(Boolean).join('\n'), // names it may use
      refuse: category !== 'event' ? undefined : (s) => {
        const stale = eventFuturePromise({ body: s })
          ?? (editionYear ? eventStalePresent({ body: s }, editionYear, monthsNamed(facts?.date)) ?? eventPastTense({ body: s }, editionYear) : null);
        return stale ? `false after the event ("${stale.slice(0, 50)}")` : null;
      },
    });
  }

  // The prompt asks for paragraphs under 70 words. Across 792 published guides
  // it was ignored 88% of the time — an instruction about shape is the first
  // thing a model drops when it is also juggling facts, hours and honesty
  // rules. So enforce it mechanically instead of asking twice: split at
  // sentence boundaries, changing not one word. Belt and braces, and the braces
  // are the ones that actually hold.
  const { body } = reflow(out.body ?? '');
  // The weekday next to a confirmed date is arithmetic, not a question to ask
  // again (lib/weekday-date fixWeekdays). Done here, before anything is
  // translated, so one wrong "Thursday" is not five.
  const day = (s) => {
    const fixed = category === 'event' && dates?.start ? fixWeekdays(s, dates) : s;
    if (fixed !== s) console.log('  (event draft had the wrong weekday next to its date - put right from the calendar)');
    return fixed;
  };
  // "It currently opens at 9am" is "It opens at 9am" to whoever reads it next
  // year. A place only: an event's hours are dated, and its own rules hold.
  const plain = (s) => (category === 'event' ? s : plainHours(s));
  // The prompt bans the long dash and holds almost always; this is the rest.
  return {
    quickAnswer: dashLine(unstar(plain(day(out.quickAnswer ?? ''))), 'en'), // plain text on the page
    body: dashBody(plain(day(body)), 'en'),
    faq: Array.isArray(out.faq) ? out.faq.slice(0, 6).map((x) => (typeof x?.a === 'string' ? { ...x, q: unstar(x.q), a: dashLine(unstar(plain(day(x.a))), 'en') } : x)) : [],
  };
}
