import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOffer, normalizePerformer, officialPage } from './eventOffers.mjs';

test('an official https ticket page is kept', () => {
  assert.deepEqual(normalizeOffer({ url: 'https://www.fujirockfestival.com/ticket/' }),
    { url: 'https://www.fujirockfestival.com/ticket/' });
});

test('resellers and aggregators are refused', () => {
  for (const url of [
    'https://www.viagogo.com/Concert-Tickets/x',
    'https://www.stubhub.com/x',
    'https://www.getyourguide.com/x',
    'https://www.klook.com/x',
    'https://en.wikipedia.org/wiki/x',
    'https://www.facebook.com/events/1234',
    'https://wanderatlasguides.com/posts/x/', // our own page is not the offer
    'https://askjapantickets.com/event/ateez-world-tour/', // buys a ticket for you; not the sale
    'https://www.japanconcerttickets.com/event/ateez-in-tokyo-2027-02-02/',
    'https://www.runningcalendar.co.nz/calendar/running/marathons/', // a list of races
    'https://www.theticketmerchant.co.nz/concerts-tickets/le-currents-tickets', // sells tickets on
    'https://tokyocheapo.com/events/wrestle-kingdom/', // a magazine's own calendar
  ]) assert.equal(normalizeOffer({ url }), null, url);
});

test('http and malformed URLs are refused', () => {
  assert.equal(normalizeOffer({ url: 'http://example.com/tickets' }), null);
  assert.equal(normalizeOffer({ url: 'tickets here' }), null);
  assert.equal(normalizeOffer({ url: '' }), null);
});

test('free is stored only with a usable currency', () => {
  assert.deepEqual(normalizeOffer({ free: true, currency: 'thb' }), { free: true, currency: 'THB' });
  assert.equal(normalizeOffer({ free: true, currency: 'baht' }), null, 'not an ISO code — say nothing');
  assert.equal(normalizeOffer({ free: true }), null, 'price 0 with no currency is invalid schema');
});

test('free and a ticket page can coexist', () => {
  assert.deepEqual(normalizeOffer({ url: 'https://example.org/register', free: true, currency: 'JPY' }),
    { url: 'https://example.org/register', free: true, currency: 'JPY' });
});

test('ordinary sellers with a similar look are kept', () => {
  for (const url of [
    'https://ticketplus.com.tw/',
    'https://www.ticket2u.com.my/event/51414/borneo-half-marathon-2027',
    'https://t.pia.jp/pia/event/event.do?eventCd=1',
    'https://feverup.com/m/868870',
    'https://www.teleticket.com.pe/campaign/fuerza-regida',
    'https://www.ticketmaster.co.nz/le-currents-taupo-tickets/artist/1',
  ]) assert.deepEqual(normalizeOffer({ url }), { url }, url);
});

test('a name inside another name is not that site', () => {
  for (const url of [
    'https://www.aviatorsports.com/events/', // "viator"
    'https://www.biletix.com/etkinlik/1', // "x.com"
    'https://www.netflix.com/tudum',
    'https://festival.example/tickets?utm_source=instagram.com', // the campaign, not the site
  ]) { assert.deepEqual(normalizeOffer({ url }), { url }, url); assert.equal(officialPage(url), url); }
});

test('an organiser may have an http site, but not a profile, a calendar or a reseller', () => {
  assert.equal(officialPage(' http://www.city.example.jp/matsuri/ '), 'http://www.city.example.jp/matsuri/');
  assert.equal(officialPage('https://track.example/c?u=https%3A%2F%2Fwww.viagogo.com%2Fx'), null, 'a tracking link in front of a reseller');
  for (const url of ['https://www.youtube.com/@FestivalOfficial', 'https://www.linkedin.com/company/festival/', 'https://www.facebook.com/somefestival', 'https://x.com/somefestival', 'https://www.ahotu.com/event/x', 'https://www.stubhub.com/x', 'https://en.wikipedia.org/wiki/x', 'not a page', null]) {
    assert.equal(officialPage(url), null, String(url));
  }
});

// The reverse direction: a rule that refuses everything would pass the tests
// above, so assert that ordinary good input still survives.
test('free:false is simply not an offer, not an error', () => {
  assert.equal(normalizeOffer({ free: false }), null);
  assert.deepEqual(normalizeOffer({ url: 'https://example.org/t', free: false }), { url: 'https://example.org/t' });
});

test('a named act is kept with its kind', () => {
  assert.deepEqual(normalizePerformer({ name: 'Coldplay', kind: 'group' }), { name: 'Coldplay', kind: 'group' });
  assert.deepEqual(normalizePerformer({ name: 'Hikaru Utada', kind: 'person' }), { name: 'Hikaru Utada', kind: 'person' });
});

test('a line-up is not a performer', () => {
  assert.equal(normalizePerformer({ name: 'Various artists', kind: 'group' }), null);
  assert.equal(normalizePerformer({ name: 'Multiple headliners', kind: 'group' }), null);
  assert.equal(normalizePerformer({ name: 'TBA', kind: 'group' }), null);
  assert.equal(normalizePerformer({ name: 'Fuji Rock line-up', kind: 'group' }), null);
});

test('a performer with no kind is not stored', () => {
  assert.equal(normalizePerformer({ name: 'Coldplay' }), null);
  assert.equal(normalizePerformer({ name: 'Coldplay', kind: 'band' }), null);
  assert.equal(normalizePerformer({ name: '', kind: 'group' }), null);
});
