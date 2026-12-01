// discover-events hands the writer the venue, organiser and official pages it
// found (12-01) — they used to reach only the frontmatter, so guides said "the
// official ticketing partner" while carrying chinaopen.com in eventOffers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');

test('event facts carry venue, organiser, official site, ticket page and performer — only when present', () => {
  const block = src.slice(src.indexOf('const eventFacts = '), src.indexOf('guidance:', src.indexOf('const eventFacts = ')));
  for (const k of ['venue: str(item.venue, 120)', 'organizer: str(item.organizer)', 'officialSite: url(item.organizerUrl)', 'officialTicketPage: url(item.ticketUrl)', 'performer: str(item.performer)']) {
    assert.ok(block.includes(k), k);
  }
  assert.match(block, /kind === 'event' \?/, 'events only; hotspots unchanged');
  assert.match(block, /filter\(\(\[, v\]\) => v !== undefined\)/, 'absent fields are left out, not sent as null');
  // a literal "null" string from the model is absent, and a non-URL is not a page
  const str = (v, max = 160) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim().slice(0, max) : undefined);
  const url = (v) => (/^https?:\/\/\S+$/.test(String(v || '').trim()) ? String(v).trim() : undefined);
  assert.ok(src.includes(String(str).replace(/^\(v, max = 160\) => /, '')), 'test copy matches the source');
  assert.equal(str('null'), undefined);
  assert.equal(str('  '), undefined);
  assert.equal(str(null), undefined);
  assert.equal(str(' Cadillac Arena '), 'Cadillac Arena');
  assert.equal(url('chinaopen.com'), undefined);
  assert.equal(url('https://www.chinaopen.com/en/'), 'https://www.chinaopen.com/en/');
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
