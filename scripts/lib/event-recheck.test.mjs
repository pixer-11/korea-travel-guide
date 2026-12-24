// lib/event-recheck — the actions taken on a re-checked guide, on the 12-01 cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recheckAction, recheckCandidate, recheck, isDue, ticketToStore, venueToStore, RECHECK_EVERY_DAYS, sameEdition } from './event-recheck.mjs';
import { applyVerdict, sameVenue } from './event-verify.mjs';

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

// A date named in the sentence says which edition it is about (review, 12-24).
test('a cancelled edition of another year, or another night, says nothing about this one', async () => {
  const claimOn = (startDate, endDate = startDate) => ({ name: 'Festival', city: 'Goyang', startDate, endDate });
  const said = (startDate, note) => { const r = run(claimOn(startDate), { status: 'not_found', note }, { country: 'South Korea' }); return r.unsure ? 'unsure' : r.action; };
  const DEC = '2026-12-05', JAN = '2027-01-20';
  for (const [start, note, what] of [
    [DEC, 'The 2025 edition was cancelled; no 2026 dates have been announced.', 'report'],
    [DEC, 'It was cancelled in 2024 and 2025. Nothing is known about this year.', 'report'],
    [DEC, 'The 2025 edition, which was to draw 5,000 runners, was cancelled.', 'report'],
    [DEC, 'The concert on 5 December 2025 was cancelled.', 'report'],
    [DEC, 'The 2024/25 season was called off.', 'report'],
    [JAN, 'The 2026 edition was cancelled.', 'report'],
    [JAN, 'The Junior Marathon 2026 was cancelled.', 'report'], // not June, not March
    [DEC, 'The 2026 edition was cancelled; organisers plan to return in 2027.', 'hold'],
    [DEC, 'Cancelled: the 2026 race will not take place.', 'hold'],
    [DEC, 'The 2025 edition was cancelled. The 2026 edition was cancelled too.', 'hold'],
    [DEC, 'Organisers have cancelled the festival.', 'hold'],
    [JAN, 'The 2026-27 tour was cancelled.', 'hold'],
    [JAN, 'The show on 21 January 2027 was cancelled.', 'hold'],
    [JAN, 'The January 2027 show was cancelled.', 'hold'],
    // the word "not" about one edition does not cover the other
    [JAN, 'The 2026 edition was not cancelled. The 2027 edition was cancelled.', 'hold'],
    [JAN, 'The 2026 edition was cancelled. The 2027 edition was not cancelled.', 'report'],
    // the day it was announced is not the edition
    [JAN, 'Cancelled on 24 November 2026 by the promoter.', 'hold'],
    [JAN, 'The promoter cancelled it on Nov 24, 2026.', 'hold'],
    [JAN, 'Cancelled (statement of 2026-11-24).', 'hold'],
    [JAN, 'In November 2026 the show was called off.', 'hold'],
    [JAN, 'The January 2027 show was cancelled in November 2026.', 'hold'],
    // two editions in one sentence, another night of the run
    [DEC, 'The 2025 edition was cancelled and no 2026 dates have been announced.', 'unsure'],
    [DEC, 'After the 2025 edition, organisers cancelled the 2026 event.', 'unsure'],
    [JAN, 'The 2026 show went ahead but the promoter cancelled the 2027 show.', 'unsure'],
    [JAN, 'The concert on 20 November 2026 was cancelled.', 'unsure'],
    [JAN, 'The promoter cancelled the November 2026 show.', 'unsure'],
    [JAN, 'The November 2026 show was cancelled. January 2027 tickets are on sale.', 'unsure'],
    [JAN, 'The January 3, 2027 show was cancelled. The January 20, 2027 show is still on.', 'unsure'],
  ]) assert.equal(said(start, note), what, note);
  // unsure: taken down only when the second reply says so too
  const off = { status: 'not_found', note: 'The November 2026 show was cancelled. January 2027 tickets are on sale.' };
  const after = async (second, more) => { const r = await road(claimOn(JAN), off, TODAY, { second, ...more }); return [r.asked, r.final.action, r.final.reason ?? !!r.final.again]; };
  assert.deepEqual(await after(off), [1, 'hold', 'cancelled']);
  assert.deepEqual(await after({ status: 'not_found', note: 'The promoter cancelled the show.' }), [1, 'hold', 'cancelled']);
  assert.deepEqual(await after(v({ startDate: JAN, endDate: JAN })), [1, 'report', false], 'on as planned');
  assert.deepEqual(await after({ status: 'not_found', note: 'Nothing found.' }), [1, 'report', false]);
  assert.deepEqual(await after(null), [1, 'report', true], 'no answer: the next run asks');
  assert.deepEqual(await after(off, { budget: { left: 0 } }), [0, 'report', true], 'nobody left to ask');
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

test('other days ask for a rewrite; the same days for a stamp', () => {
  const claim = { name: 'BIGBANG Jakarta', city: 'Jakarta', startDate: '2026-12-12', endDate: '2026-12-12' };
  assert.deepEqual(run(claim, v({ startDate: '2027-01-16', endDate: '2027-01-17', venue: 'GBK Main Stadium' }), { country: 'Indonesia' }),
    { action: 'rewrite', startDate: '2027-01-16', endDate: '2027-01-17', same: false });
  const dayOff = run(claim, v({ startDate: '2026-12-13' }), { country: 'Indonesia' });
  assert.deepEqual([dayOff.action, dayOff.startDate, dayOff.same], ['rewrite', '2026-12-13', true]);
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
  assert.equal(run(claim, v({ startDate: '2026-11-25', endDate: '2027-01-10' }), { country: 'Hong Kong' }).action, 'rewrite', 'the guide knew one night of the run');
  assert.equal(run({ ...claim, startDate: '2026-12-20' }, v({ startDate: '2026-11-25', endDate: '2026-12-08' }), { country: 'Hong Kong' }).action, 'report', 'running, but not the guide\'s days');
  assert.equal(run(claim, v({ startDate: '2026-11-25', endDate: '2026-11-30' }), { country: 'Hong Kong' }).action, 'hold', 'ended yesterday: held');
});

test('an unreadable or source-less verdict changes nothing, and an unreadable one is not an answer', () => {
  const x = { name: 'x', city: 'Singapore', startDate: '2027-01-01' };
  assert.deepEqual(run(x, null), { action: 'report', why: 'no readable verdict', again: true });
  assert.equal(run(x, v({ startDate: '2027-02-01', sourceUrl: null })).action, 'report');
  // a last day before the first, or a day that does not exist, is no date at all —
  // also beside the guide's own first day, where it read as "confirmed" (review, 12-24)
  for (const [startDate, endDate] of [['2027-02-02', '2027-02-01'], ['2027-01-01', '2026-12-31'], ['2027-01-01', '2027-13-01'], ['2027-02-02', '2027-02-31'], ['2027-02-30', '2027-02-30'], ['2027-02-30', null]]) {
    const broken = run(x, v({ startDate, endDate }));
    assert.deepEqual([broken.action, broken.again], ['report', true], `${startDate}..${endDate}`);
  }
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

test('a reported answer is noted (not an unreadable or unsettled one), and a guide verified at birth is stamped at birth', () => {
  const src = readFileSync(new URL('../recheck-upcoming-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /if \(!REPORT_ONLY && !act\.again\) \{\s*try \{ writeFileSync\(file\(g\.slug\), editFrontmatter\(readFileSync\(file\(g\.slug\), 'utf8'\), \{ eventCheckedOn: today \}\)\)/);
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

// The whole road one guide takes: the first reply, then (when it asks for more than
// a stamp) the blind second one. `second` is that reply, null when it cannot be read.
const road = async (claim, verdict, today, { recurring = true, country = 'X', placeholder = false, second = verdict, budget = { left: 5 } } = {}) => {
  const asks = [];
  const { act: final } = await recheck({ claim, country, recurring, placeholder, today, verdict, budget, ask: async (blind) => { asks.push(blind); return second; } });
  // the second question never tells the days, nor the summary that repeats them
  for (const q of asks) assert.deepEqual([q.name, q.city, q.startDate, q.endDate, q.summary], [claim.name, claim.city, null, null, null]);
  return { final, asked: asks.length, does: [final.action, final.startDate, final.endDate].filter(Boolean).join(' ') };
};
const EVE = '2026-12-23';

// 12-22: a concert a day off was stamped as "a difference too small to rewrite for".
// 12-24: seventeen date differences had been stamped as "minor" or noted as "under
// way"; every one that was looked up was the guide's mistake.
test('any other day is settled by a second reply: the same days twice, or the guide stays as it is', async () => {
  for (const [name, claim, source] of [
    ['a concert', ['2027-02-01', '2027-02-01'], ['2027-02-02', '2027-02-02']],
    ['an added night', ['2027-02-01', '2027-02-01'], ['2027-02-01', '2027-02-02']],
    ['Max Pezzali', ['2027-02-01', '2027-02-01'], ['2027-01-31', '2027-02-18']],
    ['Sinulog', ['2027-01-08', '2027-01-17'], ['2027-01-07', '2027-01-17']],
    ['Bengaluru Open', ['2027-01-05', '2027-01-10'], ['2027-01-04', '2027-01-09']],
    ['Brisbane International', ['2027-01-03', '2027-01-11'], ['2027-01-03', '2027-01-10']],
    ['WTT Youth Contender Vadodara', ['2027-01-02', '2027-01-05'], ['2027-01-03', '2027-01-06']],
    ['a show moved by five weeks', ['2027-01-02', '2027-01-02'], ['2027-02-06', '2027-02-06']],
  ]) {
    const c = { name, city: 'C', startDate: claim[0], endDate: claim[1], venue: 'Hall' };
    const said = v({ startDate: source[0], endDate: source[1], venue: 'Hall' });
    const agreed = await road(c, said, EVE);
    assert.deepEqual([agreed.asked, agreed.does, agreed.final.venue], [1, `rewrite ${source.join(' ')}`, 'Hall'], name);
    // the second reply repeats the guide's days, or cannot be read
    const no = await road(c, said, EVE, { second: v({ startDate: claim[0], endDate: claim[1] }) });
    assert.deepEqual([no.final.action, !!no.final.again], ['report', false], `${name}: asked and answered`);
    const other = await road(c, said, EVE, { second: v({ startDate: '2027-03-20', endDate: '2027-03-21' }) });
    assert.deepEqual([other.final.action, !!other.final.again], ['report', false], `${name}: two replies, two answers`);
    const mute = await road(c, said, EVE, { second: null });
    assert.deepEqual([mute.final.action, mute.final.again], ['report', true], `${name}: not answered, so the next run asks`);
    const broken = await road(c, said, EVE, { second: { ...said, endDate: '2026-01-01' } });
    assert.deepEqual([broken.final.action, broken.final.again], ['report', true], `${name}: a last day before the first is no answer`);
  }
  const c = { name: 'S', city: 'C', startDate: '2027-02-01', endDate: '2027-02-01', venue: 'Hall' };
  assert.equal((await road(c, v({ startDate: '2027-02-02', endDate: '' }), EVE)).does, 'rewrite 2027-02-02 2027-02-02', 'an empty last day means one day');
});
test('the hall and the summary the writer gets: the guide’s own hall unless both replies name the same other one', async () => {
  const say = (venue) => v({ startDate: '2027-02-02', venue, summary: `The show is on 2 February at ${venue}.` });
  const hall = async (own, one, two) => { const { final } = await road({ name: 'S', city: 'C', startDate: '2027-02-01', endDate: '2027-02-01', venue: own }, say(one), EVE, { second: say(two) }); return [final.action, final.venue, final.summary]; };
  const S = (x) => `The show is on 2 February at ${x}.`;
  assert.deepEqual(await hall('Hall', 'Arena B', 'Arena B'), ['rewrite', 'Arena B', S('Arena B')]);
  assert.deepEqual(await hall('Hall', 'Arena B', 'Arena C'), ['rewrite', 'Hall', null], 'two halls: its own, and no summary that names another');
  assert.deepEqual(await hall('Hall', 'Arena B', null), ['rewrite', 'Hall', null], 'one reply does not move a show');
  assert.deepEqual(await hall('Zénith', 'Zenith', 'ZENITH'), ['rewrite', 'Zénith', S('Zenith')], 'its own spelling stays');
  assert.deepEqual(await hall(null, 'Arena B', 'Arena C'), ['rewrite', null, null], 'the summary named Arena B (review, 12-24)');
  assert.deepEqual(await hall(null, 'Arena B', null), ['rewrite', 'Arena B', S('Arena B')]);
  assert.deepEqual(await hall(null, null, 'Arena C'), ['rewrite', 'Arena C', S(null)]);
});
test('a guide is never taken down for being wrong about its own days, nor for one reply', async () => {
  // the three the 12-23 run took down for a wrong day at one end, and Leeds stored as the 1st alone
  for (const [name, city, from, to, start, end, placeholder] of [
    ["Festival d'Automne", 'Paris', '2026-09-01', '2026-12-31', '2026-09-11', '2026-12-19', true],
    ['Biennale de Lyon', 'Lyon', '2026-11-01', '2026-12-13', '2026-09-19', '2026-12-13', false],
    ['Morrissey', 'Leeds', '2026-12-01', '2026-12-31', '2026-12-19', '2026-12-19', true],
    ['Morrissey', 'Leeds', '2026-12-01', '2026-12-01', '2026-12-19', '2026-12-19', true],
  ]) {
    const r = await road({ name, city, startDate: from, endDate: to }, v({ startDate: start, endDate: end }), EVE, { recurring: city !== 'Leeds', placeholder });
    assert.equal(r.does, `rewrite ${start} ${end}`, `${name} ${from}..${to}`);
  }
  // a show from another year is held, once two replies say so
  const show = { name: 'Show', city: 'C', startDate: '2027-01-02', endDate: '2027-01-03' };
  const past = v({ startDate: '2026-01-02', endDate: '2026-01-03' });
  assert.equal((await road(show, past, EVE, { recurring: false })).final.action, 'hold');
  for (const [startDate, endDate] of [['2027-01-02', '2027-01-03'], ['2025-05-02', '2025-05-03']]) {
    assert.equal((await road(show, past, EVE, { recurring: false, second: v({ startDate, endDate }) })).final.action, 'report', startDate);
  }
});
test('a running event with other days than the source is corrected', async () => {
  const pasay = { name: 'Disney On Ice', city: 'Pasay', startDate: '2026-12-01', endDate: '2026-12-31' };
  assert.equal((await road(pasay, v({ startDate: '2026-12-18', endDate: '2027-01-03' }), EVE)).does, 'rewrite 2026-12-18 2027-01-03');
  // a market that closes before the guide's last day, before and after the fact
  const strasbourg = { name: 'Christkindelsmärik', city: 'Strasbourg', startDate: '2026-11-25', endDate: '2026-12-27' };
  assert.equal((await road(strasbourg, v({ startDate: '2026-11-25', endDate: '2026-12-24' }), '2026-12-10')).final.action, 'rewrite');
  const taipei = { name: 'Christmasland', city: 'New Taipei City', startDate: '2026-11-14', endDate: '2027-01-04' };
  assert.equal((await road(taipei, v({ startDate: '2026-11-13', endDate: '2026-12-27' }), '2026-12-29')).does, 'rewrite 2026-11-13 2026-12-27');
});
test('what a second question is not spent on', async () => {
  const fair = { name: 'Fair', city: 'C', startDate: '2026-12-01', endDate: '2026-12-31' };
  const left = async (claim, said, more) => { const r = await road(claim, v(said), EVE, more); assert.equal(r.asked, 0); return r.final.action; };
  assert.equal(await left(fair, { startDate: '2026-12-01', endDate: '2026-12-31', venue: 'Main square' }), 'stamp', 'same days, only a hall');
  assert.equal(await left(fair, { startDate: '2026-12-05', endDate: '2026-12-05' }), 'report', 'a report on one evening');
  assert.equal(await left(fair, { startDate: '2026-12-05', endDate: '' }), 'report', 'no last day given');
  assert.equal(await left(fair, { startDate: '2025-12-02', endDate: '2025-12-30' }), 'report', "last year's edition");
  // the first announcement said three nights and a fourth was added: only from five days up is a shorter run believed
  assert.equal(await left({ ...fair, startDate: '2027-01-03', endDate: '2027-01-06' }, { startDate: '2027-01-04', endDate: '2027-01-06' }), 'report');
  assert.equal((await road({ ...fair, startDate: '2027-01-02', endDate: '2027-01-06' }, v({ startDate: '2027-01-04', endDate: '2027-01-06' }), EVE)).does, 'rewrite 2027-01-04 2027-01-06');
  assert.equal(await left({ ...fair, startDate: '2027-01-02', endDate: '2027-01-06' }, { startDate: '2027-01-05', endDate: '2027-01-06' }), 'report', 'two days');
  // three nights are not dropped for a review of one, however far off it is (review, 12-24)
  assert.equal(await left({ ...fair, startDate: '2026-12-28' }, { startDate: '2026-12-30', endDate: '2026-12-30' }), 'report');
  assert.equal(await left({ ...fair, startDate: '2026-12-28', endDate: '2026-12-29' }, { startDate: '2026-12-28', endDate: '2026-12-28' }, { recurring: false }), 'report');
  // a guide that only knows the month wants exactly that evening
  assert.equal((await road(fair, v({ startDate: '2026-12-05', endDate: '2026-12-05' }), EVE, { placeholder: true })).does, 'rewrite 2026-12-05 2026-12-05');
  // last week's market is another market
  const weekly = { name: 'Monday Market', city: 'C', startDate: '2026-12-28', endDate: '2026-12-28', summary: 'The market is held every Monday.' };
  assert.equal(await left(weekly, { startDate: '2026-12-21', endDate: '2026-12-21' }), 'report');
  const lastWeek = v({ startDate: '2026-12-21', endDate: '2026-12-21' });
  assert.equal((await road({ ...weekly, summary: null }, lastWeek, EVE)).final.action, 'hold', 'a week off is not the same edition of a yearly event');
  // ... and it is enough that the second reply says so (review, 12-24)
  assert.equal((await road({ ...weekly, summary: null }, lastWeek, EVE, { second: { ...lastWeek, note: 'Held every Monday.' } })).final.action, 'report');
  // the same for the first Friday of each month, but not for "the first Sunday of January" (review, 12-24)
  for (const [summary, does] of [['Held on the first Friday of each month.', 'report'], ['On the 1st and 3rd Saturdays of the month.', 'report'], ['The last weekend of every month.', 'report'], ['A yearly race on the first Sunday of January.', 'hold']]) {
    assert.equal((await road({ ...weekly, summary }, lastWeek, EVE)).final.action, does, summary);
  }
  // ... but "open every weekend" says nothing about a season's own first and last day
  assert.equal((await road({ ...fair, summary: 'Open every weekend in December.' }, v({ startDate: '2026-11-28', endDate: '2026-12-27' }), EVE)).final.action, 'rewrite');
});
test('a last day a year after the guide\'s own is a misread year, not a longer run (review, 12-24)', async () => {
  const lights = { name: 'Lights', city: 'C', startDate: '2026-12-05', endDate: '2027-01-10' };
  const to = async (endDate, startDate = '2026-12-05') => { const r = await road(lights, v({ startDate, endDate }), EVE, { recurring: false }); return [r.asked, r.does]; };
  assert.deepEqual(await to('2028-01-10'), [0, 'report']);
  assert.deepEqual(await to('2028-01-08', '2026-12-04'), [0, 'report']);
  assert.deepEqual(await to('2027-03-31'), [1, 'rewrite 2026-12-05 2027-03-31'], 'a season that runs on to spring');
});
test('called off, or held in another country: that stands unless the second reply finds the guide’s own days', async () => {
  const claim = { name: 'Khalid', city: 'Goyang', startDate: '2027-01-05', endDate: '2027-01-05' };
  const off = { status: 'not_found', note: 'The show was cancelled by the promoter.' };
  const away = v({ startDate: '2027-01-05', endDate: '2027-01-05', city: 'Panama City', country: 'Panama', inClaimedCity: false, inClaimedCountry: false });
  const on = v({ startDate: '2027-01-05', endDate: '2027-01-05' });
  for (const [said, reason] of [[off, 'cancelled'], [away, 'wrong-country']]) {
    for (const second of [said, null, { status: 'unconfirmed' }, v({ startDate: '2027-03-05', endDate: '2027-03-05' })]) {
      const r = await road(claim, said, EVE, { second });
      assert.deepEqual([r.asked, r.final.action, r.final.reason], [1, 'hold', reason], JSON.stringify(second));
    }
    assert.equal((await road(claim, said, EVE, { second: on })).final.action, 'report', 'on as planned after all');
    assert.equal((await road(claim, said, EVE, { budget: { left: 0 } })).final.action, 'hold', 'nobody left to ask');
  }
});
test('second questions stop at the bound, and what is left over is asked next time', async () => {
  const budget = { left: 15 };
  const claim = { name: 'S', city: 'C', startDate: '2027-02-01', endDate: '2027-02-01' };
  const all = await Promise.all(Array.from({ length: 16 }, () => road(claim, v({ startDate: '2027-02-02' }), EVE, { budget })));
  assert.equal(all.reduce((n, r) => n + r.asked, 0), 15);
  assert.deepEqual(all.filter((r) => r.final.action !== 'rewrite').map((r) => [r.final.action, r.final.again]), [['report', true]]);
});
test('the job sends the question it is given, asks all first questions before any second one, and saves a ticket page only for the dates the guide ends up with', () => {
  const src = readFileSync(new URL('../recheck-upcoming-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /const params = \(claim, country\) => \(\{[\s\S]*?content: verifyPrompt\(claim, country\)/);
  assert.match(src, /ask: \(blind\) => askNow\(g, blind\), budget/);
  assert.match(src, /replies\[i\] = [^\n]*await askNow\(g, g\.claim\); \}\);\s+const budget = [^\n]*\s+await each\(async \(g, i\) => \{\s+const r = await recheck\(/);
  assert.match(src, /const FROM = process\.env\.FROM \|\| today;/);
  // "ten" for a number would lift the bound: the default stands (review, 12-24)
  const count = Function(`return ${src.match(/const count = (.+);/)[1]}`)();
  assert.deepEqual(['20', '0', ' 7 ', undefined, '', 'ten', '-1', '1.5', 'NaN'].map((x) => count(x, 15)), [20, 0, 7, 15, 15, 15, 15, 15, 15]);
  assert.match(src, /const MAX = count\(process\.env\.RECHECK_MAX, 80\);/);
  assert.match(src, /const SECOND_MAX = count\(process\.env\.RECHECK_SECOND_MAX, 15\);/);
  assert.equal(src.match(/ticketToStore\(\{ applied/g)?.length, 2); // the stamp and the rewrite
  assert.match(src, /results\[i\] = \{ g, \.\.\.r \};[\s\S]*await rewrite\(r\);/);
  assert.match(src, /\(act\.summary \? \{ summary: act\.summary \} : \{\}\)/);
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
// Which guides are asked about on a given day.
test('a guide is asked about when it is near, when its month is not over, or once when it is already running', () => {
  const on = (data, today, more = {}) => recheckCandidate({ data: { category: 'event', ...data }, today, from: '2026-12-26', to: '2027-02-06', ...more });
  const near = { eventStartDate: '2027-01-10', eventEndDate: '2027-01-12' };
  assert.deepEqual(on(near, EVE), { start: '2027-01-10', end: '2027-01-12', placeholder: false });
  assert.equal(on({ ...near, draft: true }, EVE), null);
  assert.equal(on({ ...near, category: 'food' }, EVE), null);
  assert.equal(on({ ...near, eventVerifiedOn: '2026-12-20' }, EVE), null);
  assert.ok(on({ ...near, eventVerifiedOn: '2026-12-20' }, EVE, { all: true }));
  assert.equal(on({ eventStartDate: '2027-03-01' }, EVE), null, 'too far ahead');
  // already running, never asked: once, whatever the answer was
  const running = { eventStartDate: '2026-12-05', eventEndDate: '2027-01-04' };
  assert.ok(on(running, EVE));
  assert.equal(on({ ...running, eventCheckedOn: '2026-11-01' }, EVE), null);
  assert.equal(on({ ...running, eventVerifiedOn: '2026-11-01' }, EVE), null);
  assert.equal(on({ ...running, eventEndDate: '2026-12-22' }, EVE), null, 'over');
  // "sometime in December": until the month is over, also when stored as the 1st alone
  for (const eventEndDate of ['2026-12-31', '2026-12-01', undefined]) {
    const month = { eventStartDate: '2026-12-01', eventEndDate, description: 'A show in December 2026.', eventVerifiedOn: '2026-11-20' };
    assert.equal(on(month, EVE, { body: 'It takes place in December.' })?.placeholder, true, String(eventEndDate));
    assert.equal(on(month, '2027-01-02', { body: 'It takes place in December.' }), null);
  }
  // a fair that says it runs from the 1st to the 31st is not a placeholder, nor are
  // four nights stored as January 1-4 whose text only names the last (review, 12-24)
  assert.equal(on({ eventStartDate: '2027-01-01', eventEndDate: '2027-01-31', description: 'The fair runs January 1-31, 2027.' }, EVE)?.placeholder, false);
  assert.equal(on({ eventStartDate: '2027-01-01', eventEndDate: '2027-01-04', description: 'Four nights ending January 4.' }, EVE)?.placeholder, false);
  const nights = { eventStartDate: '2026-12-01', eventEndDate: '2026-12-24', description: 'Runs until December 24.' };
  assert.equal(on({ ...nights, eventVerifiedOn: '2026-11-20' }, EVE), null, 'running and checked before: not asked again');
  // frontmatter that cannot be read, or a last day that is no date, stops nothing
  assert.equal(recheckCandidate({ data: null, today: EVE, from: EVE, to: '2027-02-06' }), null);
  assert.equal(on({ eventStartDate: 'TBD' }, EVE), null);
  assert.equal(on({ ...near, eventEndDate: 'TBD' }, EVE).end, '2027-01-10');
  assert.equal(on({ ...near, eventEndDate: '2027-13-45' }, EVE).end, '2027-01-10');
});
test('a day across New Year is the same edition: the title keeps its year and the ticket page stays', () => {
  const gala = { startDate: '2027-01-01', endDate: '2027-01-01' };
  assert.equal(sameEdition(gala, '2026-12-31', '2026-12-31'), true);
  assert.equal(sameEdition(gala, '2026-12-31', '2027-01-03'), true);
  assert.equal(sameEdition(gala, '2026-01-01', '2026-01-01'), false, 'the year before');
  // a week of play each way, three days for a yearly event, and not a day more
  for (const [recurring, before, after] of [[false, ['2026-12-25', '2026-12-24'], ['2027-01-08', '2027-01-09']], [true, ['2026-12-29', '2026-12-28'], ['2027-01-04', '2027-01-05']]]) {
    for (const [near, far] of [before, after]) {
      assert.deepEqual([near, far].map((d) => sameEdition(gala, d, d, { recurring })), [true, false], `${recurring} ${near} ${far}`);
    }
  }
  const src = readFileSync(new URL('../recheck-upcoming-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /const title = same \? g\.data\.title : nextEditionTitle\(/);
  assert.match(src, /const newEdition = !same && \(/);
});
test('a hall is stored only for the very dates of a guide that has none', () => {
  const claim = { startDate: '2027-01-19', endDate: '2027-01-20', venue: null };
  const applied = (o = {}) => ({ ok: true, item: { startDate: '2027-01-19', endDate: '2027-01-20', venue: 'Teatro Municipal', ...o } });
  assert.equal(venueToStore({ applied: applied(), claim }), 'Teatro Municipal');
  assert.equal(venueToStore({ applied: applied(), claim: { ...claim, venue: 'Its own hall' } }), null);
  assert.equal(venueToStore({ applied: applied({ endDate: '2027-01-21' }), claim }), null);
  assert.equal(venueToStore({ applied: applied({ venue: '' }), claim }), null);
  assert.equal(venueToStore({ applied: { ok: false }, claim }), null);
  // a hall written in Japanese was folded to nothing and lost on the way (review, 12-24)
  const dome = applyVerdict({ ...claim, city: 'Tokyo' }, v({ startDate: '2027-01-19', endDate: '2027-01-20', venue: '東京ドーム' }), 'Japan');
  assert.equal(venueToStore({ applied: dome, claim }), '東京ドーム');
  assert.equal(applyVerdict({ ...claim, city: 'Osaka', venue: '大阪城ホール' }, v({ startDate: '2027-01-19', endDate: '2027-01-20', venue: '京セラドーム大阪' }), 'Japan').item.venue, '京セラドーム大阪');
  // two halls a voicing mark or a vowel sign apart are two halls
  assert.equal(sameVenue('หอกิน', 'หอกีน'), false);
  assert.equal(applyVerdict({ ...claim, city: 'Osaka', venue: 'カーデンホール' }, v({ startDate: '2027-01-19', endDate: '2027-01-20', venue: 'ガーデンホール' }), 'Japan').item.venue, 'ガーデンホール');
  assert.equal(applyVerdict({ ...claim, city: 'Paris', venue: 'Zénith Paris' }, v({ startDate: '2027-01-19', endDate: '2027-01-20', venue: 'Zenith  Paris' }), 'France').changed.length, 0);
});
