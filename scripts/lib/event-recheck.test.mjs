// lib/event-recheck — the actions taken on a re-checked guide, on the 12-01 cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recheckAction, isDue, ticketToStore, RECHECK_EVERY_DAYS, needsSecondLook, secondLook } from './event-recheck.mjs';
import { applyVerdict } from './event-verify.mjs';

const TODAY = '2026-12-01';
const SRC = 'https://example.org/official';
const run = (claim, verdict, { recurring = false, country = 'Singapore' } = {}) =>
  recheckAction({ claim, country, recurring, verdict, applied: verdict ? applyVerdict({ ...claim }, verdict, country) : { ok: false }, today: TODAY });
const v = (o) => ({ status: 'corrected', inClaimedCity: true, inClaimedCountry: true, sourceUrl: SRC, ...o });

test('a show that already took place — the year moved on in the guide — is held', () => {
  const claim = { name: 'Super Junior Super Show 10', city: 'Singapore', startDate: '2027-01-02', endDate: '2027-01-03' };
  assert.deepEqual(run(claim, v({ startDate: '2026-01-02', endDate: '2026-01-03', note: 'took place in January 2026' })), { action: 'hold', reason: 'past-event' });
});

test('a cancelled show is held; a not-found without a cancellation is only reported', () => {
  const claim = { name: 'Khalid', city: 'Goyang', startDate: '2026-12-05' };
  assert.deepEqual(run(claim, { status: 'not_found', note: 'Event was cancelled by the official promoter on Nov 23, 2026' }, { country: 'South Korea' }), { action: 'hold', reason: 'cancelled' });
  assert.equal(run({ name: 'Argentine GP', city: 'Buenos Aires', startDate: '2027-03-01' }, { status: 'not_found', note: 'No Argentine GP exists on the confirmed 2027 F1 calendar' }, { country: 'Argentina' }).action, 'report');
  // the word without the fact (review, 12-01)
  for (const note of ['No sign it was cancelled; the act is not playing Manila', 'The show was not cancelled but moved to another city', 'Listed elsewhere rather than postponed']) {
    assert.equal(run(claim, { status: 'not_found', note }, { country: 'South Korea' }).action, 'report', note);
  }
  assert.equal(run(claim, { status: 'not_found', note: 'The concert has been postponed indefinitely by the promoter' }, { country: 'South Korea' }).action, 'hold');
});

test('another country is held; another town in the same country is only reported', () => {
  const claim = { name: 'Gridiron Nations Championship', city: 'Mexico City', startDate: '2026-12-12' };
  assert.deepEqual(run(claim, v({ startDate: '2026-12-12', city: 'Panama City', country: 'Panama', inClaimedCity: false, inClaimedCountry: false }), { country: 'Mexico' }), { action: 'hold', reason: 'wrong-country' });
  const giza = run({ name: 'FIDE U7-U17', city: 'Cairo', startDate: '2026-12-08' }, v({ startDate: '2026-12-08', city: 'Giza', country: 'Egypt', inClaimedCity: false, inClaimedCountry: true }), { country: 'Egypt' });
  assert.equal(giza.action, 'report');
  // the same country under another spelling, an unsourced or unconfirmed verdict: never held
  const hk = { name: 'X', city: 'Hong Kong', startDate: '2026-12-20' };
  assert.equal(run(hk, v({ startDate: '2026-12-20', city: 'Hong Kong', country: 'Hong Kong SAR', inClaimedCity: false, inClaimedCountry: false }), { country: 'Hong Kong' }).action, 'report');
  assert.equal(run({ ...hk, city: 'Dubai' }, v({ startDate: '2026-12-20', city: 'Abu Dhabi', country: 'UAE', inClaimedCity: false, inClaimedCountry: false }), { country: 'United Arab Emirates' }).action, 'report');
  assert.equal(run(claim, v({ startDate: '2026-12-12', city: 'Panama City', country: 'Panama', inClaimedCity: false, inClaimedCountry: false, sourceUrl: null }), { country: 'Mexico' }).action, 'report');
  assert.equal(run(claim, v({ status: 'unconfirmed', city: 'Panama City', country: 'Panama', inClaimedCountry: false }), { country: 'Mexico' }).action, 'report');
});

test('a future date two or more days off is rewritten; a one-day difference is only stamped', () => {
  const claim = { name: 'BIGBANG Jakarta', city: 'Jakarta', startDate: '2026-12-12', endDate: '2026-12-12' };
  assert.deepEqual(run(claim, v({ startDate: '2027-01-16', endDate: '2027-01-17', venue: 'GBK Main Stadium' }), { country: 'Indonesia' }),
    { action: 'rewrite', startDate: '2027-01-16', endDate: '2027-01-17', venue: 'GBK Main Stadium' });
  assert.deepEqual(run({ ...claim, startDate: '2026-12-04' }, v({ startDate: '2026-12-05' }), { country: 'Indonesia' }), { action: 'stamp' });
  assert.deepEqual(run(claim, { ...v({ startDate: '2026-12-12', endDate: '2026-12-12' }), status: 'confirmed' }, { country: 'Indonesia' }), { action: 'stamp' });
});

test("the checker's error mode — last year's edition for a yearly event — is never acted on", () => {
  const fair = { name: 'National Book Fair', city: 'Phnom Penh', startDate: '2026-12-17' };
  assert.equal(run(fair, v({ startDate: '2025-12-11' }), { recurring: true, country: 'Cambodia' }).action, 'report');
  const marathon = { name: 'Maratona di Reggio Emilia', city: 'Reggio Emilia', startDate: '2027-01-24' };
  assert.equal(run(marathon, v({ startDate: '2027-12-12' }), { recurring: true, country: 'Italy' }).action, 'report', 'next year’s edition is not this one either');
  // the same shift on a one-off show is a show that already happened
  assert.equal(run({ ...fair, name: 'TXT Singapore' }, v({ startDate: '2025-12-11' }), { recurring: false, country: 'Cambodia' }).action, 'hold');
  // a yearly event whose real edition this year already passed is held
  assert.deepEqual(run({ name: 'Macao fireworks', city: 'Macau', startDate: '2026-12-05' }, v({ startDate: '2026-09-12', endDate: '2026-10-04' }), { recurring: true, country: 'Macau' }), { action: 'hold', reason: 'past-event' });
});

test('an event the source says is already under way is not held', () => {
  const claim = { name: 'Andy Lau concerts', city: 'Hong Kong', startDate: '2026-12-31' };
  assert.equal(run(claim, v({ startDate: '2026-11-25', endDate: '2027-01-10' }), { country: 'Hong Kong' }).action, 'report');
  assert.equal(run(claim, v({ startDate: '2026-11-25', endDate: '2026-11-30' }), { country: 'Hong Kong' }).action, 'hold', 'ended yesterday: held');
});

test('an unreadable or source-less verdict changes nothing', () => {
  assert.equal(run({ name: 'x', city: 'Singapore', startDate: '2027-01-01' }, null).action, 'report');
  assert.equal(run({ name: 'x', city: 'Singapore', startDate: '2027-01-01' }, v({ startDate: '2027-02-01', sourceUrl: null })).action, 'report');
});

test(`a guide is due when never checked or checked ${RECHECK_EVERY_DAYS}+ days ago`, () => {
  assert.equal(isDue(undefined, TODAY), true);
  assert.equal(isDue('2026-11-10', TODAY), true);
  assert.equal(isDue('2026-11-11', TODAY), false);
  assert.equal(isDue(new Date('2026-11-30'), TODAY), false);
});

// 12-03: the first scheduled run asked about 80 guides and 76 were ones the
// 12-01 pass had confirmed two days earlier — nothing had recorded that.
test('a guide that was asked about recently is not due, whether it was confirmed or only reported', () => {
  assert.equal(isDue(undefined, TODAY, '2026-11-25'), false, 'reported 6 days ago');
  assert.equal(isDue(undefined, TODAY, '2026-11-01'), true, 'reported 30 days ago');
  assert.equal(isDue('2026-10-01', TODAY, '2026-11-28'), false, 'the later of the two dates counts');
  assert.equal(isDue('2026-11-28', TODAY, '2026-10-01'), false);
  assert.equal(isDue(undefined, TODAY, new Date('2026-11-30')), false);
  assert.equal(isDue(undefined, TODAY, 'not a date'), true);
});

test('a reported answer is noted (not an unreadable one), and a guide verified at birth is stamped at birth', () => {
  const src = readFileSync(new URL('../recheck-upcoming-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /isDue\(data\.eventVerifiedOn, today, data\.eventCheckedOn\)/);
  assert.match(src, /if \(!REPORT_ONLY && r\.verdict\) \{\s*try \{ writeFileSync\(file\(g\.slug\), editFrontmatter\(readFileSync\(file\(g\.slug\), 'utf8'\), \{ eventCheckedOn: today \}\)\)/);
  const disc = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');
  assert.match(disc, /cat === 'event' && item\.verifiedSource && \{ eventVerifiedOn: new Date\(\)\.toISOString\(\)\.slice\(0, 10\) \}/);
});

test('the re-check runs in the discovery job before translation, and cannot fail it', () => {
  const wf = readFileSync(new URL('../../.github/workflows/discover-events.yml', import.meta.url), 'utf8');
  const step = wf.indexOf('node scripts/recheck-upcoming-events.mjs');
  assert.ok(step > wf.indexOf('node scripts/discover-events.mjs') && step < wf.indexOf('node scripts/translate-posts.mjs'));
  const block = wf.slice(wf.lastIndexOf('- name:', step), step);
  assert.match(block, /continue-on-error: true/);
  assert.match(block, /ANTHROPIC_API_KEY/);
});

test('a rewrite escapes ~, checks its description, keeps a news source out of officialSite, and drops last year’s offers on a year move (review, 12-01)', () => {
  const src = readFileSync(new URL('../recheck-upcoming-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /replace\(\/\(\^\|\[\^\\\\\]\)~\/g, '\$1\\\\~'\)/);
  assert.match(src, /bracketsBalanced\(qaClip\) && !endsInAbbreviation\(qaClip\)/);
  assert.doesNotMatch(src, /officialSite: verdict\.sourceUrl/);
  assert.match(src, /eventOffers: DELETE, eventOrganizer: DELETE, eventPerformer: DELETE/);
  assert.match(src, /tally\[act\.action\]\+\+; \/\/ counted once it is done/);
});

// 12-22: a concert a day off was stamped as "a difference too small to rewrite for".
test('a one-off concert on other dates is asked about again, and moves only when both replies agree', () => {
  const claim = { startDate: '2027-02-01', endDate: '2027-02-01', venue: 'Hall' };
  const ok = (startDate, endDate = startDate, venue = 'Hall') => ({ ok: true, changed: ['dates'], item: { startDate, endDate, venue } });
  const act = { action: 'stamp' };
  const ask = (applied, more = {}) => needsSecondLook({ claim, applied, act, verdict: applied.item, ...more });
  assert.equal(ask(ok('2027-02-02')), true);
  assert.equal(ask(ok('2027-02-01', '2027-02-02')), true); // an added night
  assert.equal(ask(ok('2027-01-31', '2027-02-18')), true); // one night of a long run (Max Pezzali, Milan)
  assert.equal(ask(ok('2027-02-01')), false);
  assert.equal(ask(ok('2027-02-02'), { recurring: true }), false);
  assert.equal(ask(ok('2027-02-02'), { verdict: { startDate: '2027-02-02', endDate: '2027-02-01' } }), false); // reversed range
  assert.equal(ask(ok('2027-02-01'), { claim: { startDate: '2027-02-01', endDate: '2027-02-04' } }), false); // would drop nights
  assert.equal(ask(ok('2026-12-02', '2027-01-06'), { claim: { startDate: '2026-12-01', endDate: '2027-01-05' } }), false); // a season
  const look = (applied, second, v = second?.item) => secondLook({ claim, applied, second, secondVerdict: v });
  assert.deepEqual(look(ok('2027-02-02'), ok('2027-02-02')), { action: 'rewrite', startDate: '2027-02-02', endDate: '2027-02-02', venue: 'Hall' });
  assert.equal(look(ok('2027-02-02', undefined, 'Arena B'), ok('2027-02-02', undefined, 'Arena C')).venue, 'Hall'); // dates agree, halls do not
  assert.equal(look(ok('2027-02-02'), ok('2027-02-01')).action, 'stamp');
  assert.equal(look(ok('2027-02-02'), null).action, 'stamp');
  assert.equal(look(ok('2027-02-02'), ok('2027-02-02'), { startDate: '2027-02-02', endDate: '2027-01-30' }).action, 'stamp');
});
test('the job hands both replies over, and saves a ticket page only for the dates the guide ends up with', () => {
  const src = readFileSync(new URL('../recheck-upcoming-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /needsSecondLook\(\{ claim: g\.claim, recurring: g\.recurring, verdict: v, applied, act \}\)/);
  assert.match(src, /secondLook\(\{ claim: g\.claim, applied, second: [^\n]+, secondVerdict: v2 \}\)/);
  assert.equal(src.match(/ticketToStore\(\{ applied/g)?.length, 2); // the stamp and the rewrite
  assert.match(src, /results\[i\] = \{ g, verdict: v, applied, act \};[\s\S]*await rewrite\(r\);/);
});
test('a ticket page is stored for the dates the guide ends up with, and for no others', () => {
  const applied = { ok: true, item: { startDate: '2027-01-19', endDate: '2027-01-19', ticketUrl: 'https://tickets.example.com/19' } };
  const on = (d, more = {}) => ticketToStore({ applied, startDate: d, endDate: d, ...more });
  assert.equal(on('2027-01-19'), 'https://tickets.example.com/19'); // rewritten to the 19th
  assert.equal(on('2027-01-18'), null); // the guide kept the 18th
  assert.equal(on('2027-01-19', { has: true }), null); // its own page stays
  assert.equal(on('2027-01-19', { has: true, newEdition: true }), 'https://tickets.example.com/19');
  assert.equal(ticketToStore({ applied: { ok: false }, startDate: '2027-01-19', endDate: '2027-01-19' }), null);
});
test('an empty end date means one day, and still earns the second look', () => {
  const claim = { startDate: '2027-02-01', endDate: '2027-02-01' };
  const applied = { ok: true, changed: ['dates'], item: { startDate: '2027-02-02', endDate: '2027-02-02' } };
  assert.equal(needsSecondLook({ claim, applied, act: { action: 'stamp' }, verdict: { startDate: '2027-02-02', endDate: '' } }), true);
});
