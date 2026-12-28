// lib/event-verify — the per-event check discovery runs before writing (12-01).
// The verdicts below are the real replies from the 12-01 trial: five guides
// later found wrong, five found right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyVerdict, calledOff, closedLine, entryRules, parseVerdict, humanDate, verifyPrompt, wayThere } from './event-verify.mjs';

const V = (o) => ({ inClaimedCity: true, inClaimedCountry: true, sourceUrl: 'https://example.org/x', summary: 'The source summary of what, where and when.', ...o });

// 211 of 554 venue guides sent readers wrong (2026-12-25): the way was written from memory.
test('the way to the venue comes with the page it was read on, or not at all', () => {
  const text = 'Take Line S1 to Sportforum. The arena is a five-minute walk from Exit A.';
  const url = 'https://www.example-arena.com/visit';
  assert.equal(wayThere({ text, url }), text);
  assert.equal(wayThere({ text }), null, 'no page, no directions');
  assert.equal(wayThere({ text, url: 'the arena site' }), null);
  assert.equal(wayThere({ text: 'By metro.', url }), null);
  assert.equal(wayThere(null), null);
  assert.equal(wayThere('Take Line S1 to Sportforum.'), null);
  assert.equal(wayThere({ text: `${text} The shuttle costs €4.`, url }), text, 'no prices in a guide');

  const claim = { name: 'A show', city: 'Milan', startDate: '2027-01-16', endDate: '2027-01-16', venue: 'Arena' };
  const same = V({ status: 'confirmed', startDate: '2027-01-16', endDate: '2027-01-16', venue: 'Arena' });
  assert.equal(applyVerdict(claim, { ...same, gettingThere: { text, url } }, 'Italy').item.gettingThere, text);
  assert.equal('gettingThere' in applyVerdict(claim, same, 'Italy').item, false);
  assert.deepEqual(applyVerdict(claim, { ...same, gettingThere: { text, url } }, 'Italy').changed, [], 'not a correction');

  assert.match(verifyPrompt(claim, 'Italy', { directions: true }), /"gettingThere":\{.*never from memory/);
  assert.doesNotMatch(verifyPrompt(claim, 'Italy'), /gettingThere/, 'only asked for when a guide is about to be written');
});

// Of 43 much-read event guides held against the organisers' pages on 2026-12-28, about
// twenty left out what turns people away at the door.
test('what the organiser asks of those who come: from its own page, without prices, or not at all', () => {
  const text = 'Race kits are handed out on January 16 only, 9am to 7pm, at the city gymnasium. Original photo ID is required.';
  const url = 'https://www.example-marathon.jp/guide';
  const pages = ['https://www.example-marathon.jp/2027', null];
  assert.equal(entryRules({ text, url }, pages), text);
  assert.equal(entryRules({ text, url: 'https://entry.example-marathon.jp/kit' }, pages), text, 'another part of the same site');
  assert.equal(entryRules({ text }, pages), null, 'no page, no rule');
  assert.equal(entryRules({ text, url: 'https://www.viagogo.com/x' }, ['https://www.viagogo.com/x']), null, "a reseller's rules are not the organiser's");
  assert.equal(entryRules({ text, url: 'https://www.instagram.com/marathon' }, ['https://www.instagram.com/marathon']), null);
  assert.equal(entryRules({ text: `${text} A lost bib costs ¥1,000.`, url }, pages), text, 'no prices in a guide');
  for (const none of [null, undefined, 'Bring ID.', { text: 'ID.', url }]) assert.equal(entryRules(none, pages), null);

  // The trial of 2026-12-28: a buying service's advice on Tokyo shows, and a race calendar.
  assert.equal(entryRules({ text, url: 'https://ensei-go.com/tokyo-dome' }, ['https://metropolisjapan.com/x', 'https://www.livenation.com/y']), null);
  assert.equal(entryRules({ text, url: 'https://asiaruncalendar.com/ishigaki' }, ['https://asiaruncalendar.com/ishigaki']), null);
  assert.equal(entryRules({ text, url: 'https://tickets.co.jp/a' }, ['https://other.co.jp/b']), null, '"co.jp" is no site');
  assert.equal(entryRules({ text, url: 'https://www.galaxymacau.com/f4/rules' }, [null, 'https://www.galaxymacau.com/ticketing/f4']), text, 'the site that sells the tickets');

  const claim = { name: 'A race', city: 'Ishigaki', startDate: '2027-01-17', endDate: '2027-01-17', venue: 'Park' };
  const same = { ...V({ status: 'confirmed', startDate: '2027-01-17', endDate: '2027-01-17', venue: 'Park' }), sourceUrl: pages[0] };
  assert.equal(applyVerdict(claim, { ...same, entry: { text, url } }, 'Japan').item.entryRules, text);
  assert.equal('entryRules' in applyVerdict(claim, { ...same, sourceUrl: 'https://news.example.org/x', entry: { text, url } }, 'Japan').item, false);
  assert.equal('entryRules' in applyVerdict(claim, same, 'Japan').item, false);
  assert.deepEqual(applyVerdict(claim, { ...same, entry: { text, url } }, 'Japan').changed, [], 'not a correction');
});

test('"sold out" is only written to the log, with the page it was read on', () => {
  const url = 'https://countdownjapan.jp/ticket';
  assert.equal(closedLine({ access: { closed: 'tickets', words: '全券種 SOLD OUT', url, free: null } }), `tickets closed: "全券種 SOLD OUT" ${url}`);
  assert.equal(closedLine({ access: { closed: 'entries', words: 'Entries are closed', url, free: 'the course is open to spectators' } }),
    `entries closed: "Entries are closed" ${url} | without a ticket: the course is open to spectators`);
  assert.match(closedLine({ access: { closed: 'tickets', words: 'sold out', url: 'https://www.stubhub.com/x' } }), /not an official page/);
  assert.equal(closedLine({ access: { closed: 'tickets', words: 'sold out', url, free: 'null' } }), `tickets closed: "sold out" ${url}`);
  for (const access of [null, undefined, 'sold out', { closed: null }, { closed: 'tickets or entries', words: 'x', url }]) assert.equal(closedLine({ access }), null);
  assert.equal(closedLine(null), null);
  // Nothing of it reaches the guide or what is done with it.
  const claim = { name: 'S', city: 'Chiba', startDate: '2026-12-28', endDate: '2026-12-31' };
  const same = V({ status: 'confirmed', startDate: '2026-12-28', endDate: '2026-12-31' });
  assert.deepEqual(applyVerdict(claim, { ...same, access: { closed: 'tickets', words: 'SOLD OUT', url } }, 'Japan'), applyVerdict(claim, same, 'Japan'));
});

test('each caller is asked only what it uses, and the rest of the question stays as it was', () => {
  const claim = { name: 'A show', city: 'Milan', startDate: '2027-01-16', endDate: '2027-01-16', venue: 'Arena' };
  const plain = verifyPrompt(claim, 'Italy'), birth = verifyPrompt(claim, 'Italy', { directions: true, entry: true }), again = verifyPrompt(claim, 'Italy', { access: true });
  for (const k of ['"gettingThere"', '"entry"', '"access"']) assert.ok(!plain.includes(k), k);
  assert.ok(birth.includes('"entry":{') && birth.includes('"gettingThere":{') && !birth.includes('"access"'));
  assert.ok(again.includes('"access":{') && !again.includes('"entry"') && !again.includes('"gettingThere"'));
  const without = (s) => s.replace(/"(?:gettingThere|entry|access)":\{.*?never with a search of its own,/g, '');
  assert.equal(without(birth), plain);
  assert.equal(without(again), plain);
});

test('held in another country is not written (Big Mountain: Pak Chong, Thailand, not Sisophon)', () => {
  const r = applyVerdict({ name: 'Big Mountain Music Village', city: 'Sisophon', startDate: '2026-12-12', endDate: '2026-12-13' },
    V({ status: 'corrected', city: 'Pak Chong', country: 'Thailand', inClaimedCity: false, inClaimedCountry: false, startDate: '2026-12-12', endDate: '2026-12-13', venue: 'Farm Chokchai 3' }), 'Cambodia');
  assert.equal(r.ok, false);
  assert.match(r.why, /Thailand/);
});

test('a corrected date and venue replace the claim, and the summary with them (Cancún, Joey Yung)', () => {
  const r = applyVerdict({ name: 'Cancún Marathon', city: 'Cancún', startDate: '2026-12-01', endDate: '2026-12-01', date: 'December 1, 2026', summary: 'Runs December 1.' },
    V({ status: 'corrected', city: 'Cancún', country: 'Mexico', startDate: '2026-12-05', endDate: '2026-12-05', venue: 'Malecón Tajamar' }), 'Mexico');
  assert.equal(r.ok, true);
  assert.equal(r.item.startDate, '2026-12-05');
  assert.equal(r.item.date, 'December 5, 2026');
  assert.equal(r.item.venue, 'Malecón Tajamar');
  assert.equal(r.item.summary, 'The source summary of what, where and when.');
  const j = applyVerdict({ name: 'Joey Yung AURA', city: 'Hong Kong', startDate: '2027-01-16', endDate: '2027-01-17' },
    V({ status: 'corrected', startDate: '2027-01-18', endDate: '2027-01-24', venue: 'Kai Tak Stadium' }), 'Hong Kong');
  assert.equal(j.item.date, 'January 18-24, 2027');
  assert.equal(j.item.venue, 'Kai Tak Stadium');
});

test('a correction into the past comes back corrected — the over-already gate downstream judges it', () => {
  const r = applyVerdict({ name: 'KATSEYE', city: 'Miami', startDate: '2027-01-31', endDate: '2027-01-31' },
    V({ status: 'corrected', startDate: '2026-10-13', endDate: '2026-10-13', venue: 'Kaseya Center' }), 'United States');
  assert.equal(r.ok, true);
  assert.equal(r.item.startDate, '2026-10-13');
  const src = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');
  // Verified lists replace the originals BEFORE the shadow plan and the real pass.
  const verifyAt = src.indexOf('for (const [name, items] of kept) lists.set(name, items);');
  const shadowAt = src.indexOf('const shadow = {');
  assert.ok(verifyAt > 0 && shadowAt > verifyAt, 'verification must run before the plan that pre-writes guides');
});

test('confirmed keeps the claim; a venue the claim lacked is filled in', () => {
  const item = { name: 'VnExpress Marathon Hai Phong', city: 'Hai Phong', startDate: '2026-12-27', endDate: '2026-12-27', summary: 'Kept.' };
  const r = applyVerdict(item, V({ status: 'confirmed', startDate: '2026-12-27', endDate: '2026-12-27', venue: null }), 'Vietnam');
  assert.deepEqual([r.ok, r.changed, r.item.summary], [true, [], 'Kept.']);
  const b = applyVerdict({ name: 'Skate Berlin', city: 'Berlin', startDate: '2027-02-09', endDate: '2027-02-13' },
    V({ status: 'confirmed', startDate: '2027-02-09', endDate: '2027-02-13', venue: 'Wellblechpalast' }), 'Germany');
  assert.equal(b.item.venue, 'Wellblechpalast');
});

test('unconfirmed, not found, no source, no date, other city: not written', () => {
  const item = { name: 'X', city: 'Kolkata', startDate: '2027-01-07' };
  for (const v of [
    V({ status: 'unconfirmed', note: 'only 2026 dates published' }),
    // The status decides even when the reply also carries a date and a page.
    V({ status: 'unconfirmed', startDate: '2027-01-07', note: 'last edition page only' }),
    V({ status: 'not_found', startDate: '2027-01-07' }),
    V({ status: 'not_found' }),
    V({ status: 'confirmed', startDate: '2027-01-07', sourceUrl: null }),
    V({ status: 'confirmed', startDate: null }),
    V({ status: 'corrected', startDate: '2027-01-07', city: 'Mumbai', inClaimedCity: false }),
    null,
  ]) assert.equal(applyVerdict(item, v, 'India').ok, false, JSON.stringify(v));
});

test('an event that has been called off is not written, whichever days it was to have', () => {
  const item = { name: 'X', city: 'Seoul', startDate: '2027-01-07', endDate: '2027-01-09' };
  const on = (o) => applyVerdict(item, V({ status: 'confirmed', startDate: '2027-01-07', endDate: '2027-01-09', ...o }), 'South Korea');
  assert.equal(on({ calledOff: '2027-01-07', note: 'The promoter says so.' }).why, 'called off — The promoter says so.');
  assert.equal(on({ calledOff: '2027-01' }).why, 'called off');
  assert.equal(on({ status: 'corrected', startDate: '2027-02-05', endDate: '2027-02-05', calledOff: '2027-02-05' }).ok, false, 'the right days, and off');
  // another year's edition, one night of three, nothing usable
  for (const day of ['2026-01-07', '2027-01-08', '2027-02', '2027-13-07', 'null', '', null, undefined, false, true]) assert.equal(on({ calledOff: day }).ok, true, String(day));
  // a claim across two months, one that only knows its month, and one without days
  assert.equal(calledOff({ calledOff: '2027-01' }, { startDate: '2026-12-30', endDate: '2027-01-02' }), true);
  assert.equal(calledOff({ calledOff: '2027-01-08' }, item, true), true);
  assert.equal(calledOff({ calledOff: '2027-01-07' }, { startDate: null }), false);
  assert.equal(calledOff({ calledOff: '2027-01' }, { startDate: null, endDate: '2027-01-09' }), false);
  // a day that does not exist names no edition
  assert.equal(calledOff({ calledOff: '2027-02-31' }, { startDate: '2027-02-01', endDate: '2027-02-28' }, true), false);
  assert.equal(calledOff({ calledOff: '2027-02-28' }, { startDate: '2027-02-01', endDate: '2027-02-28' }, true), true);
  // the day claimed is off because it moved: the new days are written
  assert.equal(on({ status: 'corrected', startDate: '2027-02-05', endDate: '2027-02-05', calledOff: '2027-01-07' }).item.startDate, '2027-02-05');
  assert.equal(calledOff({ calledOff: '' }, { startDate: '' }), false);
  // the right days bring their own ticket page; the claimed ones keep theirs
  const sold = (o) => applyVerdict({ ...item, ticketUrl: 'https://tickets.example.org/7' }, V({ status: 'corrected', startDate: '2027-01-07', endDate: '2027-01-09', ticketUrl: 'https://tickets.example.org/new', ...o }), 'South Korea').item.ticketUrl;
  assert.equal(sold({ startDate: '2027-02-05', endDate: '2027-02-05', calledOff: '2027-01-07' }), 'https://tickets.example.org/new');
  assert.equal(sold({ startDate: '2027-02-05', endDate: '2027-02-05', ticketUrl: null }), 'https://tickets.example.org/7');
  assert.equal(sold({}), 'https://tickets.example.org/7');
  // the second question has no dates to compare with
  assert.match(verifyPrompt({ ...item, startDate: null, endDate: null }, 'South Korea'), /leaves the dates out on purpose/);
  assert.doesNotMatch(verifyPrompt(item, 'South Korea'), /leaves the dates out on purpose/);
  const asked = verifyPrompt(item, 'South Korea');
  for (const field of ['"calledOff":"the first day (YYYY-MM-DD', 'when only one night of several is off', '"repeats":true if']) assert.ok(asked.includes(field), field);
});

test('without the booleans, place names fall back to the strings', () => {
  const item = { name: 'X', city: 'Ho Chi Minh City', startDate: '2027-01-07' };
  const base = { status: 'confirmed', startDate: '2027-01-07', sourceUrl: 'https://e.org' };
  assert.equal(applyVerdict(item, { ...base, city: 'Ho Chi Minh', country: 'Vietnam' }, 'Vietnam').ok, true);
  assert.equal(applyVerdict(item, { ...base, city: 'Hanoi', country: 'Vietnam' }, 'Vietnam').ok, false);
  assert.equal(applyVerdict(item, { ...base, city: 'Ho Chi Minh City', country: 'Thailand' }, 'Vietnam').ok, false);
});

test('an end before the start collapses to one day', () => {
  const r = applyVerdict({ name: 'X', city: 'Seoul', startDate: '2027-01-07' }, V({ status: 'confirmed', startDate: '2027-01-07', endDate: '2027-01-05' }), 'South Korea');
  assert.equal(r.item.endDate ?? r.item.startDate, '2027-01-07');
  const s = applyVerdict({ name: 'X', city: 'Seoul', startDate: '2027-01-01', endDate: '2027-01-03' }, V({ status: 'corrected', startDate: '2027-01-07', endDate: '2027-01-05' }), 'South Korea');
  assert.deepEqual([s.item.startDate, s.item.endDate], ['2027-01-07', '2027-01-07']);
});

test('reply parsing and dates', () => {
  assert.deepEqual(parseVerdict('Here: {"status":"confirmed"} done'), { status: 'confirmed' });
  assert.equal(parseVerdict('no json'), null);
  assert.equal(parseVerdict('[1,2]'), null);
  assert.equal(humanDate('2026-12-30', '2027-01-02'), 'December 30, 2026 - January 2, 2027');
  assert.equal(humanDate('2026-11-28', '2026-12-01'), 'November 28 - December 1, 2026');
  assert.match(verifyPrompt({ name: 'A', city: 'B' }, 'C'), /"inClaimedCity"/);
});

// Review, 12-01: unreadable replies, shared ids.
test('a verdict after prose with braces is still read', () => {
  assert.equal(parseVerdict('I will search {"q":1}. {"status":"confirmed","startDate":"2027-01-07"}').status, 'confirmed');
});
test('discovery ids verify asks by position, retries an unreadable reply, and fails loudly when most are unreadable', () => {
  const src = readFileSync(new URL('../discover-events.mjs', import.meta.url), 'utf8');
  assert.match(src, /id: `v\$\{asks\.length\}`/);
  assert.match(src, /if \(!v\) v = parseVerdict\(textOf\(await ask\(a\)\)\);/);
  assert.match(src, /failures\.push\(`\$\{a\.country\} verify/);
  assert.match(src, /tally\.unreadable \* 2 > tally\.asked\) \{\s*throw new Error/);
});

// 12-22: the ticket page the check saw is kept, a reseller's is not, and one
// the guide already had is never replaced.
test('a confirmed event gains its official ticket page, never a reseller\'s', () => {
  const item = { name: 'X', city: 'Seoul', startDate: '2027-01-01', endDate: '2027-01-01' };
  const v = (ticketUrl) => V({ status: 'confirmed', startDate: '2027-01-01', endDate: '2027-01-01', ticketUrl });
  assert.equal(applyVerdict(item, v('https://tickets.interpark.com/goods/1'), 'South Korea').item.ticketUrl, 'https://tickets.interpark.com/goods/1');
  assert.equal(applyVerdict(item, v('https://www.viagogo.com/x'), 'South Korea').item.ticketUrl, undefined);
  assert.equal(applyVerdict(item, v(null), 'South Korea').item.ticketUrl, undefined);
  assert.equal(applyVerdict({ ...item, ticketUrl: 'https://own.example/t' }, v('https://other.example/t'), 'South Korea').item.ticketUrl, 'https://own.example/t');
});
