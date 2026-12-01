// lib/event-refresh — a yearly event's next edition goes into the guide it has (12-01).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { refreshableEntry, isNextEdition, nextEditionTitle, refreshChanges } from './event-refresh.mjs';
import { editFrontmatter, readFrontmatter } from './frontmatter-edit.mjs';

const TODAY = '2026-12-01';
const ev = (o) => ({ category: 'event', title: 'Dubai 7s: Dates, Tickets & Venue (Dubai)', eventRecurring: true, eventStartDate: '2026-11-27', eventEndDate: '2026-11-29', ...o });

test('only a live, finished, recurring event guide is refreshable', () => {
  assert.deepEqual(refreshableEntry(ev(), TODAY), { start: '2026-11-27', end: '2026-11-29', title: 'Dubai 7s: Dates, Tickets & Venue (Dubai)' });
  assert.equal(refreshableEntry(ev({ eventRecurring: false }), TODAY), null, 'one-off');
  assert.equal(refreshableEntry(ev({ draft: true }), TODAY), null, 'draft');
  assert.equal(refreshableEntry(ev({ eventEndDate: '2026-12-01' }), TODAY), null, 'last day is today');
  assert.equal(refreshableEntry(ev({ category: 'attraction' }), TODAY), null);
  assert.equal(refreshableEntry(ev({ eventStartDate: new Date('2026-11-27'), eventEndDate: new Date('2026-11-29') }), TODAY).end, '2026-11-29', 'Date values');
});

test('a candidate is the next edition only when it starts after the old one ended', () => {
  const prior = { start: '2026-11-27', end: '2026-11-29' };
  assert.equal(isNextEdition(prior, { startDate: '2027-12-03' }), true);
  assert.equal(isNextEdition(prior, { startDate: '2026-11-28' }), false, 'same edition');
  assert.equal(isNextEdition(prior, { startDate: '2026-11-29' }), false);
  assert.equal(isNextEdition(prior, { startDate: 'December 2027' }), false);
  assert.equal(isNextEdition(null, { startDate: '2027-12-03' }), false);
});

test('a year in the title moves on; a title without one is kept', () => {
  assert.equal(nextEditionTitle('Comic Con 2026: Dates, Tickets & Venue (Abu Dhabi)', '2026-09-11', '2027-09-10'), 'Comic Con 2027: Dates, Tickets & Venue (Abu Dhabi)');
  assert.equal(nextEditionTitle('Dubai 7s: Dates, Tickets & Venue (Dubai)', '2026-11-27', '2027-12-03'), 'Dubai 7s: Dates, Tickets & Venue (Dubai)');
  assert.equal(nextEditionTitle('Race 20260 Edition', '2026-01-01', '2027-01-01'), 'Race 20260 Edition', 'whole numbers only');
});

test('the changes keep photos and recurrence; dates, text and updatedDate move', () => {
  const raw = '---\ntitle: Old\ncategory: event\neventStartDate: \'2026-11-27\'\neventEndDate: \'2026-11-29\'\neventRecurring: true\nheroImage:\n  url: https://example.org/a.jpg\neventOrganizer:\n  name: Org\nquickAnswer: old\ndescription: old.\n---\n\nOld body.\n';
  const out = editFrontmatter(raw, refreshChanges({ item: { startDate: '2027-12-03', endDate: '2027-12-05', venue: 'The Sevens Stadium' }, title: 'New', quickAnswer: 'New answer.', faq: [{ q: 'When?', a: 'December 3-5, 2027.' }], description: 'New answer.', today: TODAY }));
  const d = readFrontmatter(out);
  assert.equal(d.title, 'New');
  assert.equal(String(d.eventStartDate).slice(0, 10), '2027-12-03');
  assert.equal(String(d.eventEndDate).slice(0, 10), '2027-12-05');
  assert.equal(d.eventVenue, 'The Sevens Stadium');
  assert.equal(d.heroImage.url, 'https://example.org/a.jpg');
  assert.equal(d.eventOrganizer, undefined, "no organiser from this edition's search: removed");
  assert.equal(d.eventRecurring, true);
  assert.equal(String(d.updatedDate).slice(0, 10), TODAY);
  assert.equal(d.faq[0].a, 'December 3-5, 2027.');
  // an end before the start is one day
  assert.equal(refreshChanges({ item: { startDate: '2027-12-03', endDate: '2027-12-01' }, title: 't', quickAnswer: 'q', faq: [], today: TODAY }).eventEndDate, '2027-12-03');
});

test('last year\'s ticket page, organiser and performer do not survive a refresh (review, 12-01)', () => {
  const raw = '---\ntitle: Osaka Marathon\ncategory: event\neventStartDate: \'2026-02-22\'\neventEndDate: \'2026-02-22\'\neventOffers:\n  url: https://www.osaka-marathon.com/2026/en/\neventOrganizer:\n  name: Old Org\n  url: https://old.example/2026/\neventPerformer:\n  name: X\neventFactsAsked: true\n---\n\nBody.\n';
  const base = { item: { startDate: '2027-02-28' }, title: 't', quickAnswer: 'q.', faq: [], description: 'q.', today: TODAY };
  const gone = readFrontmatter(editFrontmatter(raw, refreshChanges(base)));
  assert.equal(gone.eventOffers, undefined);
  assert.equal(gone.eventOrganizer, undefined);
  assert.equal(gone.eventPerformer, undefined);
  assert.equal(gone.eventFactsAsked, true);
  const fresh = readFrontmatter(editFrontmatter(raw, refreshChanges({ ...base, offer: { url: 'https://www.osaka-marathon.com/2027/en/' }, organizer: { name: 'Osaka Marathon Organizing Committee' } })));
  assert.equal(fresh.eventOffers.url, 'https://www.osaka-marathon.com/2027/en/');
  assert.equal(fresh.eventOrganizer.name, 'Osaka Marathon Organizing Committee');
  const src = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /const offer = normalizeOffer\(\{ url: item\.ticketUrl, free: item\.free, currency: item\.currency \}\);\s*const performer = normalizePerformer/);
  assert.match(src, /refreshChanges\(\{ item, title, quickAnswer, faq: Array\.isArray\(faq\) \? faq : \[\], description, today, offer, organizer, performer \}\)/);
  // the description falls back to this edition's template, never to last year's
  assert.match(src, /\? qaClip\s*: `\$\{item\.name\} in \$\{item\.city\}, \$\{country\}/);
});

test('discovery refreshes instead of skipping, and skips the duplicate checks only for a refresh', () => {
  const src = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /const refresh = isNextEdition\(prior, item\);\s*if \(!refresh && \(done\.has\(key\) \|\| existing\.has\(slug\)\)\) return null;/);
  assert.match(src, /if \(!refresh && existingTopics\.has\(tkey\)\) return null;/);
  // the twin check still runs for a refresh: another guide may cover the new edition
  assert.match(src, /if \(kind === 'event' && eventAnchors\) \{/);
  assert.doesNotMatch(src, /eventAnchors && !refresh/);
  assert.match(src, /if \(refresh\) \{\s*await writeRefresh\(slug, item,/);
  assert.match(src, /shadow\.refreshable\.delete\(plan\.slug\);/);
  assert.match(src, /refreshable: new Map\(refreshable\)/);
});
