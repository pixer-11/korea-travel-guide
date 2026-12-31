// discover-events hands the writer the venue, organiser and official pages it
// found (12-01) — they used to reach only the frontmatter, so guides said "the
// official ticketing partner" while carrying chinaopen.com in eventOffers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeOffer, officialPage } from '../../src/lib/eventOffers.mjs';

const src = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');

test('event facts carry venue, organiser, official site, ticket page and performer — only when present', () => {
  const block = src.slice(src.indexOf('const eventFacts = '), src.indexOf('guidance:', src.indexOf('const eventFacts = ')));
  for (const k of ['venue: str(item.venue, 120)', 'organizer: str(item.organizer)', 'officialSite: officialPage(item.organizerUrl) ?? undefined', 'officialTicketPage: normalizeOffer({ url: item.ticketUrl })?.url', 'performer: str(item.performer)', 'gettingThere: str(item.gettingThere, 600)', 'entryRules: str(item.entryRules, 700)']) {
    assert.ok(block.includes(k), k);
  }
  assert.match(block, /kind === 'event' \?/, 'events only; hotspots unchanged');
  assert.match(block, /filter\(\(\[, v\]\) => v !== undefined\)/, 'absent fields are left out, not sent as null');
  // a literal "null" string from the model is absent, and a non-URL is not a page
  const str = (v, max = 160) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim().slice(0, max) : undefined);
  assert.ok(src.includes(String(str).replace(/^\(v, max = 160\) => /, '')), 'test copy matches the source');
  assert.equal(str('null'), undefined);
  assert.equal(str('  '), undefined);
  assert.equal(str(null), undefined);
  assert.equal(str(' Cadillac Arena '), 'Cadillac Arena');
  assert.equal(officialPage('chinaopen.com'), null);
  assert.equal(officialPage('https://www.chinaopen.com/en/'), 'https://www.chinaopen.com/en/');
  // A purchase agent handed over as "the official ticket page" came back in the prose (ATEEZ Tokyo, 12-24).
  assert.equal(normalizeOffer({ url: 'https://www.japanconcerttickets.com/ateez' })?.url, undefined);
});

test('nobody asks the writer for the way there from memory', async () => {
  const writer = readFileSync(new URL('./writer.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(writer, /STABLE: the nearest subway station/);
  assert.doesNotMatch(writer, /Prefer specifics \(station, exit/);
  assert.match(writer, /When facts\.gettingThere is present/);
  assert.match(writer, /NEVER from memory: an exit number, a compass direction/);
  const { EVENT_GUIDANCE } = await import('./event-guidance.mjs');
  assert.match(EVENT_GUIDANCE, /when facts\.gettingThere is given, the way there comes from it/);
  assert.match(src, /verifyPrompt\(item, country, \{ directions: true, entry: true \}\)/, 'discovery asks for it');
});

test('what turns people away at the door is written when it was read, and never made up', async () => {
  const { EVENT_GUIDANCE } = await import('./event-guidance.mjs');
  assert.match(EVENT_GUIDANCE, /when facts\.entryRules is given, one short paragraph gives those rules.*nothing is added; without it, state no rule about ID, bags, closing doors or kit collection/);
  // The sentences it is shown are ones the ended-event checks let stand.
  const { ADVICE_IMPERATIVE, OFFENDING_CLAIM } = await import('../../src/lib/ended-event-claims.mjs');
  const shown = EVENT_GUIDANCE.match(/when facts\.entryRules is given.*?and nothing is added/)[0].match(/"[^"]+"/g);
  assert.equal(shown.length, 2);
  for (const s of shown) { assert.doesNotMatch(s, ADVICE_IMPERATIVE); assert.doesNotMatch(s, OFFENDING_CLAIM); }
});

test('the guidance tells the writer to use them, and never a price — one copy, shared', async () => {
  const { EVENT_GUIDANCE } = await import('./event-guidance.mjs');
  assert.match(EVENT_GUIDANCE, /when facts\.venue is given, name that venue/);
  assert.match(EVENT_GUIDANCE, /when facts\.officialTicketPage or facts\.officialSite is given, say tickets and the schedule are published there, naming the site by its domain.*never a price/);
  assert.match(src, /\? EVENT_GUIDANCE\s*:/, 'discovery uses the shared string');
  assert.ok(!src.includes('Time-sensitive event discovered'), 'no second copy in discovery');
  const recheck = readFileSync(new URL('../recheck-upcoming-events.mjs', import.meta.url), 'utf8');
  assert.match(recheck, /guidance: EVENT_GUIDANCE/, 'the re-check rewrites with the same string');
});

test('the writer says nothing about how ticket sales stand', async () => {
  const { EVENT_GUIDANCE } = await import('./event-guidance.mjs');
  assert.match(EVENT_GUIDANCE, /Say nothing about whether tickets or places are sold out, still available or going fast/);
});
