import test from 'node:test';
import assert from 'node:assert/strict';
import { clip, strongRating, ratingBadge, withRatingSignal } from './serp.mjs';
import { makeTitle } from './titles.mjs';

test('strongRating: only real, strong ratings qualify — never invented', () => {
  assert.equal(strongRating(null), null); // placeless post
  assert.equal(strongRating({}), null); // venue with no rating stored
  assert.equal(strongRating({ rating: 3.9, userRatingsTotal: 5000 }), null); // below 4.0
  assert.equal(strongRating({ rating: 4.8, userRatingsTotal: 99 }), null); // thin sample
  assert.deepEqual(strongRating({ rating: 4.2, userRatingsTotal: 335 }), { rating: 4.2, total: 335 });
});

test('ratingBadge formats the stored numbers exactly', () => {
  assert.equal(ratingBadge({ rating: 4.9, userRatingsTotal: 39410 }), '4.9★ (39,410 reviews)');
  assert.equal(ratingBadge({ rating: 5, userRatingsTotal: 120 }), '5.0★ (120 reviews)');
  assert.equal(ratingBadge({ rating: 3.2, userRatingsTotal: 9000 }), '');
});

test('withRatingSignal appends a terminal-punctuated sentence once', () => {
  const desc = 'A quiet grill house on Mina Street.';
  const place = { rating: 4.9, userRatingsTotal: 1961 };
  const out = withRatingSignal(desc, place);
  assert.equal(out, 'A quiet grill house on Mina Street. 4.9★ (1,961 reviews) — what visitors say, hours, and tips.');
  assert.match(out, /[.!?]$/); // TRUNCATED-DESCRIPTION gate: terminal punctuation
  assert.equal(withRatingSignal(out, place), out); // idempotent — never double-appends
});

test('withRatingSignal leaves writer-woven review copy untouched', () => {
  const woven = 'A busy, well-rated (4.9-star, 39,000+ reviews) grill house.';
  assert.equal(withRatingSignal(woven, { rating: 4.9, userRatingsTotal: 39410 }), woven);
  assert.equal(withRatingSignal('No data here.', null), 'No data here.');
});

test('clip ends on a sentence or closes the fragment as one', () => {
  const twoSentences = 'S'.repeat(80) + '. ' + 'T'.repeat(200) + '.';
  assert.match(clip(twoSentences), /\.$/);
  assert.equal(clip('short.'), 'short.');
});

test('clip never ends inside an address abbreviation', () => {
  // lyon-jardin-des-curiosites, 2026-08-10: clipped at "8 Pl." and the rating
  // badge was then welded on, leaving "(8 Pl. 4.7★ (2,109 reviews) — …".
  const qa = "Jardin des Curiosités is a small hilltop garden in Lyon's Fourvière district (8 Pl. de l'Abbé Larue, 69005) with sweeping views over the Saône and the city's rooftops. It's open daily 8am–10pm.";
  const out = clip(qa);
  assert.equal(out.endsWith('Pl.'), false);
  assert.equal(out.endsWith("city's rooftops."), true);
  const withBadge = withRatingSignal(out, { rating: 4.7, userRatingsTotal: 2109 });
  assert.equal((withBadge.match(/\(/g) || []).length, (withBadge.match(/\)/g) || []).length);
});

test('withRatingSignal closes a fragment inherited from an older post', () => {
  const out = withRatingSignal('A hilltop garden in the Fourvière district (8 Pl', { rating: 4.7, userRatingsTotal: 2109 });
  assert.equal(out, 'A hilltop garden in the Fourvière district. 4.7★ (2,109 reviews) — what visitors say, hours, and tips.');
});

test('makeTitle appends the star badge only within the 60-char budget', () => {
  const strong = { rating: 4.9, userRatingsTotal: 1961 };
  assert.equal(
    makeTitle('Garden to Table Chiangmai', { category: 'restaurant', region: 'Chiang Mai' }, strong),
    'Garden to Table Chiangmai: Where to Eat in Chiang Mai (4.9★)'
  );
  // 77-char title → badge skipped, name never truncated to make room.
  assert.equal(
    makeTitle('Wheels Coffee Roasters - Heritage Lifestyle Hub (Riau)', { category: 'trendy', region: 'Bandung' }, strong),
    'Wheels Coffee Roasters - Heritage Lifestyle Hub (Riau): Bandung Travel Guide'
  );
  // No place / weak rating → exact pre-badge behavior (no title churn).
  assert.equal(
    makeTitle('Shwi', { category: 'restaurant', region: 'Paris' }),
    'Shwi: Where to Eat in Paris'
  );
  assert.equal(
    makeTitle('Shwi', { category: 'restaurant', region: 'Paris' }, { rating: 3.8, userRatingsTotal: 500 }),
    'Shwi: Where to Eat in Paris'
  );
});

test('makeTitle keeps Italian and other connectors attached to the city (Bing audit, 10-05)', async () => {
  const { makeTitle } = await import('./titles.mjs');
  for (const [name, region] of [['Arena di Verona', 'Verona'], ['Portici di Bologna', 'Bologna'], ['Reggia di Monza', 'Monza'], ['Parco Nazionale delle Cinque Terre', 'Cinque Terre'], ['Schloss von Berlin', 'Berlin']]) {
    const t = makeTitle(name, { region, category: 'attraction' });
    assert.ok(t.startsWith(`${name}:`), `${name} → ${t}`);
  }
  // The echo is still stripped when what remains stands alone.
  assert.equal(makeTitle('Flavors Grill Abu Dhabi', { region: 'Abu Dhabi', category: 'restaurant' }), 'Flavors Grill: Where to Eat in Abu Dhabi');
});

// The publish gate kept a shorter connector list than makeTitle: "Quais de
// Saône à: Lyon Travel Guide" passed it as clean (2026-10-05 audit). Both now
// read TITLE_CONNECTORS; this is the gate's own expression.
test('the dangling-connector gate flags what makeTitle would never write', async () => {
  const { makeTitle, CONNECTOR_HEAD } = await import('./titles.mjs');
  const gate = new RegExp(String.raw`${CONNECTOR_HEAD}\s*:\s`, 'iu');
  for (const t of ['Quais de Saône à: Lyon Travel Guide', 'Arena di: Verona Travel Guide', 'Classical Gardens of: Suzhou Travel Guide']) assert.ok(gate.test(t), t);
  for (const t of ['Panthéon: Paris Travel Guide', 'Quais de Saône à Lyon: Travel Guide (4.5★)', 'Tokyo Tower: Travel Guide']) assert.ok(!gate.test(t), t);
  assert.equal(makeTitle('Quais de Saône à Lyon', { region: 'Lyon', category: 'attraction' }), 'Quais de Saône à Lyon: Travel Guide');
});

// A lone A/E/Y after Group, Division… names a part of the event, not a connector
// (IIHF U20 "Division III Group A:", 2026-12-07). Both directions.
test('a group letter before the colon is not a dangling connector', async () => {
  const { makeTitle, CONNECTOR_HEAD } = await import('./titles.mjs');
  const gate = new RegExp(String.raw`${CONNECTOR_HEAD}\s*:\s`, 'iu');
  for (const t of ['IIHF U20 World Championship Division III Group A: Dates, Tickets & Venue (Istanbul)', 'Pool E: Rugby Guide', 'Hall Y: Expo Guide']) assert.ok(!gate.test(t), t);
  for (const t of ['Group of: Lyon Travel Guide', 'Viaggio a: Roma Travel Guide', 'Casa y: Madrid Travel Guide', 'Arena di: Verona Travel Guide']) assert.ok(gate.test(t), t);
  assert.equal(makeTitle('Hall A Bangkok', { region: 'Bangkok', category: 'attraction' }), 'Hall A: Bangkok Travel Guide');
  assert.equal(makeTitle('Arena di Verona', { region: 'Verona', category: 'attraction' }), 'Arena di Verona: Travel Guide');
});
