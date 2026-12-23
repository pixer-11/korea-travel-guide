// 끝난 행사 글의 "다음 대회" (2026-10-19 주간 제안 2번에서 나온 것).
//   node --test src/lib/event-next.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventKind, isMonthOnly, nextEventFor } from './event-next.mjs';

const ev = (id, title, start, end, extra = {}) => ({ id, data: { category: 'event', title, eventStartDate: start, eventEndDate: end, ...extra } });

test('the narrow kinds win over the broad ones', () => {
  assert.equal(eventKind(ev('a', 'ITTF World Youth Championships (Table Tennis)').data), 'table-tennis');
  assert.equal(eventKind(ev('a', "2026 Xi'an Grand Prix (Snooker)").data), 'snooker');
  assert.equal(eventKind(ev('a', 'MotoGP Japanese Grand Prix').data), 'motogp');
  assert.equal(eventKind(ev('a', 'Formula 1 Las Vegas Grand Prix').data), 'f1');
  assert.equal(eventKind(ev('a', '73rd Macau Grand Prix').data), null);   // F3 and bikes — not F1
  assert.equal(eventKind(ev('a', 'Rolex Shanghai Masters', null, null, { eventVenue: 'Qi Zhong Tennis Center' }).data), 'tennis');
  assert.equal(eventKind(ev('a', 'Bangkok Marathon').data), 'marathon');
  assert.equal(eventKind({ category: 'attraction', title: 'Tennis club' }), null);
});

test('a finished tennis event points at the next tennis event, wherever it is', () => {
  const shanghai = ev('shanghai', 'Rolex Shanghai Masters', '2026-10-07', '2026-10-18', { eventVenue: 'Qi Zhong Tennis Center' });
  const posts = [
    shanghai,
    ev('beijing', 'China Open (tennis)', '2026-09-30', '2026-10-06'),            // already over
    ev('turin', 'Nitto ATP Finals', '2026-11-15', '2026-11-22'),
    ev('wta', 'WTA Finals', '2026-11-01', '2026-11-08'),
    ev('snooker', 'International Championship (Snooker)', '2026-10-25', '2026-11-01'),
  ];
  const r = nextEventFor(shanghai, posts, '2026-10-19');
  assert.equal(r.post.id, 'wta');      // the earliest one still ahead
  assert.equal(r.why, 'kind');
});

test("the performer's next stop beats the same kind", () => {
  const a = ev('bigbang-hanoi', 'BIGBANG World Tour in Hanoi', '2026-10-10', '2026-10-10', { eventPerformer: { name: 'BIGBANG', kind: 'group' } });
  const posts = [a,
    ev('other-concert', 'Some Concert', '2026-10-20', '2026-10-20'),
    ev('bigbang-bkk', 'BIGBANG World Tour in Bangkok', '2026-11-02', '2026-11-02', { eventPerformer: { name: 'Bigbang', kind: 'group' } })];
  const r = nextEventFor(a, posts, '2026-10-19');
  assert.equal(r.post.id, 'bigbang-bkk');
  assert.equal(r.why, 'performer');
});

test('nothing ahead, drafts and unknown kinds give no link', () => {
  const a = ev('m1', 'Florence Marathon', '2026-03-01', '2026-03-01');
  assert.equal(nextEventFor(a, [a, ev('m2', 'Old Marathon', '2026-01-01', '2026-01-01')], '2026-10-19'), null);
  assert.equal(nextEventFor(a, [a, { ...ev('m3', 'Draft Marathon', '2026-12-01', '2026-12-01'), data: { ...ev('m3', 'Draft Marathon', '2026-12-01', '2026-12-01').data, draft: true } }], '2026-10-19'), null);
  const b = ev('x', 'Lantern Festival', '2026-02-01', '2026-02-01');
  assert.equal(nextEventFor(b, [b, ev('y', 'Lantern Festival 2027', '2027-02-01', '2027-02-01')], '2026-10-19'), null);
});

test('near: a finished concert leads to what is next in its city, then its country', () => {
  const at = (region, country, extra = {}) => ({ region, country, ...extra });
  const done = ev('concert', 'A Concert', '2026-12-18', '2026-12-20', at('Beijing', 'China', { eventPerformer: { name: 'A' } }));
  const fair = ev('fair', 'Temple Fair', '2026-12-25', '2026-12-26', at('Beijing', 'China'));
  const show = ev('show', 'B Concert', '2027-01-09', '2027-01-09', at('Beijing', 'China', { eventPerformer: { name: 'B' } }));
  const away = ev('away', 'C Concert', '2026-12-24', '2026-12-24', at('Shanghai', 'China', { eventPerformer: { name: 'C' } }));
  const abroad = ev('abroad', 'D Concert', '2026-12-24', '2026-12-24', at('Beijing', 'Elsewhere', { eventPerformer: { name: 'D' } }));
  const next = (list, opts = { near: true }) => { const r = nextEventFor(done, [done, ...list], '2026-12-24', opts); return r && [r.post.id, r.why]; };
  assert.deepEqual(next([abroad, away, fair, show]), ['show', 'city']);
  assert.deepEqual(next([abroad, away, fair]), ['fair', 'city']);
  assert.deepEqual(next([abroad, away]), ['away', 'country']);
  assert.equal(next([abroad]), null);
  // Without the option nothing changes: followingEvent keeps its own pick.
  assert.equal(next([fair, show], {}), null);
});

test('a finished race leads to the next one near home; a tour is followed abroad', () => {
  const at = (region, country) => ({ region, country });
  const done = ev('akl', 'Auckland Marathon', '2026-11-01', '2026-11-01', at('Auckland', 'New Zealand'));
  const gold = ev('gold', 'Gold Coast Marathon ballot', '2026-12-28', '2026-12-29', at('Gold Coast', 'Australia'));
  const chch = ev('chch', 'Christchurch Marathon', '2027-01-10', '2027-01-10', at('Christchurch', 'New Zealand'));
  const home = ev('home', 'Auckland Coastal Marathon', '2027-01-17', '2027-01-17', at('Auckland', 'New Zealand'));
  const next = (list) => nextEventFor(done, [done, ...list], '2026-12-24', { near: true })?.post.id;
  assert.equal(next([gold, chch, home]), 'home');
  assert.equal(next([gold, chch]), 'chch');
  assert.equal(next([gold]), 'gold');
  const masters = ev('sh', 'Rolex Shanghai Masters', '2026-10-07', '2026-10-18', { eventVenue: 'Qi Zhong Tennis Center', ...at('Shanghai', 'China') });
  const finals = ev('fin', 'Nitto ATP Finals', '2026-11-15', '2026-11-22', at('Turin', 'Italy'));
  const local = ev('open', 'Shanghai Tennis Open', '2027-09-01', '2027-09-02', at('Shanghai', 'China'));
  assert.equal(nextEventFor(masters, [masters, local, finals], '2026-10-19', { near: true })?.post.id, 'fin');
});

test('dates as Date objects (what the content schema hands the page)', () => {
  const D = (s) => new Date(s + 'T00:00:00Z');
  const a = ev('a', 'Rolex Shanghai Masters', D('2026-10-07'), D('2026-10-18'), { eventVenue: 'Qi Zhong Tennis Center' });
  const r = nextEventFor(a, [a, ev('t', 'Nitto ATP Finals', D('2026-11-15'), D('2026-11-22'))], '2026-10-19');
  assert.equal(r?.post.id, 't');
});

test('a guide with real dates beats a month-only one (2026-12-18, Hangzhou BWF Finals)', () => {
  const hz = ev('hangzhou', 'BWF World Tour Finals', '2026-12-09', '2026-12-13');
  const posts = [hz,
    ev('istanbul', 'Victor Türkiye International Challenge (Badminton)', '2026-12-01', '2026-12-31'),
    ev('qingdao', 'Badminton Asia Mixed Team Championships 2027', '2027-01-12', '2027-01-17')];
  assert.equal(nextEventFor(hz, posts, '2026-12-18')?.post.id, 'qingdao');
  // with nothing better, the month-only guide is still a way on
  assert.equal(nextEventFor(hz, posts.slice(0, 2), '2026-12-18')?.post.id, 'istanbul');
});

test('month-only dates', () => {
  const d = (s, e) => ev('x', 'x', s, e).data;
  assert.equal(isMonthOnly(d('2026-12-01', '2026-12-31')), true);
  assert.equal(isMonthOnly(d('2027-02-01', '2027-02-28')), true);
  assert.equal(isMonthOnly(d('2026-11-01', '2026-11-30')), true);
  assert.equal(isMonthOnly(d('2026-12-01', '2026-12-30')), false);
  assert.equal(isMonthOnly(d('2026-12-01', '2026-12-01')), false);
  assert.equal(isMonthOnly(d('2027-01-12', '2027-01-17')), false);
  assert.equal(isMonthOnly(d('2026-11-01', '2026-12-31')), false);
  assert.equal(isMonthOnly(ev('x', 'x', new Date('2026-12-01T00:00:00Z'), new Date('2026-12-31T00:00:00Z')).data), true);
});

test('a guide to an event still ahead offers the next one on the same calendar, after it ends', async () => {
  const { followingEvent } = await import('./event-next.mjs');
  const wtt = ev('wtt-shanghai', 'WTT Champions Shanghai', '2027-01-19', '2027-01-24');
  const posts = [wtt,
    ev('same-week', 'WTT Youth Contender', '2027-01-20', '2027-01-22'),      // overlaps: not "after"
    ev('month', 'WTT Contender Somewhere', '2027-02-01', '2027-02-28'),      // no real date yet
    ev('smash', 'Singapore Smash (Table Tennis)', '2027-02-20', '2027-03-01'),
    ev('singer', 'A Folk Singer in Shanghai', '2027-02-01', '2027-02-01')];
  assert.equal(followingEvent(wtt, posts, '2026-12-22')?.post.id, 'smash');
  assert.equal(followingEvent(wtt, posts.slice(0, 3), '2026-12-22'), null, 'a month-only guide is not worth the swap');
  assert.equal(followingEvent(posts[4], posts, '2026-12-22'), null, 'no performer, no kind: the city pick stays');
  // stored as one day, but the guide only ever says "in February 2027"
  const vague = { ...ev('vague', 'WTT Star Contender', '2027-02-01', '2027-02-01'), body: 'It returns in February 2027.' };
  assert.equal(followingEvent(wtt, [wtt, vague], '2026-12-22'), null);
  // the same performer without a date does not hide the dated event of the kind
  const a = ev('a', 'WTT Champions Macao', '2027-01-10', '2027-01-11', { eventPerformer: { name: 'X' } });
  const undated = ev('b', 'X live', '2027-02-01', '2027-02-28', { eventPerformer: { name: 'X' } });
  assert.equal(followingEvent(a, [a, undated, posts[3]], '2026-12-22')?.post.id, 'smash');
});
