import test from 'node:test';
import assert from 'node:assert/strict';

// 2026-10-08: an event's own Commons category is its past editions.
test('eventCategoryFits: 행사 이름·도시 단어로만 된 분류만 받는다', async () => {
  const { eventCategoryFits } = await import('./commons.mjs');
  assert.ok(eventCategoryFits('Lucca Comics & Games 2024', 'Lucca Comics and Games', 'Lucca'));
  assert.ok(eventCategoryFits('2022 United States Grand Prix', 'F1 United States Grand Prix', 'Austin'));
  assert.ok(eventCategoryFits('Dubai Sevens 2012', 'Emirates Dubai Sevens Rugby Sevens', 'Dubai'));
  assert.ok(eventCategoryFits('Deepavali in Singapore', 'Deepavali (Diwali) Little India Festival', 'Singapore'));
  assert.equal(eventCategoryFits('Cosplay at Lucca Comics & Games', 'Lucca Comics and Games', 'Lucca'), false);
  assert.equal(eventCategoryFits('Watkins Glen International', 'F1 United States Grand Prix', 'Austin'), false);
  assert.equal(eventCategoryFits('Singapore', 'Deepavali Little India Festival', 'Singapore'), false, 'a city alone is not the event');
});

test('eventCategoryFits 역방향 (코덱스 10-09 재현 3건)', async () => {
  const { eventCategoryFits } = await import('./commons.mjs');
  assert.equal(eventCategoryFits('Music festivals', 'Seoul Music Festival', 'Seoul'), false, 'a kind of event is not this event');
  assert.equal(eventCategoryFits('UK Grand Prix', 'US Grand Prix', 'Austin'), false, 'two-letter words decide');
  assert.equal(eventCategoryFits('Marathons in Bangkok', 'Bangkok Marathon', 'Bangkok'), false, 'a plural kind is a collection');
  assert.ok(eventCategoryFits('Bangkok Marathon', 'Bangkok Marathon', 'Bangkok'));
  // 10-17: the city's own category, when the city is also in the event's name.
  assert.equal(eventCategoryFits('Hong Kong', 'Hong Kong Sixes', 'Hong Kong'), false, 'Category:Hong Kong is the city, not the Sixes');
  assert.equal(eventCategoryFits('Bangkok', 'Bangkok Marathon', 'Bangkok'), false);
  // 10-17: a sibling edition — the stadium ISTAF went into the ISTAF Indoor guide.
  assert.equal(eventCategoryFits('ISTAF 2019', 'ISTAF Indoor Berlin', 'Berlin'), false, 'indoor is a different meet');
  assert.ok(eventCategoryFits('ISTAF Indoor 2024', 'ISTAF Indoor Berlin', 'Berlin'));
  assert.equal(eventCategoryFits('Bangkok Marathon', 'Bangkok Half Marathon', 'Bangkok'), false);
  assert.ok(eventCategoryFits('Maratona internazionale di Palermo', 'Palermo Marathon (Maratona Internazionale di Palermo)', 'Palermo'));
});

// 2026-10-26: BIGBANG's category is "Big Bang (musical group from South Korea)"
// — no fixed suffix spelled it — and Norway and the UK have bands of the same
// name. Tokyo's guide carried the Norwegian band's photo.
test('pickPerformerCategory: namesakes are told apart by the guide, or not at all', async () => {
  const { pickPerformerCategory } = await import('./commons.mjs');
  const titles = ['Bigbang', 'Bigbang (musical group from Norway)', 'Big Bang (musical group from South Korea)',
    'Øystein Greni', 'Big Bang', 'Daesung', 'G-Dragon', 'Big Bang (musical group from South Korea) in 2016'];
  assert.equal(pickPerformerCategory('BIGBANG', titles), null, 'two namesakes and no evidence: none');
  assert.equal(pickPerformerCategory('BIGBANG', titles, new Map([
    ['Big Bang (musical group from South Korea)', 2], ['Bigbang (musical group from Norway)', 0]])),
  'Big Bang (musical group from South Korea)');
  assert.equal(pickPerformerCategory('BIGBANG', titles, new Map([
    ['Big Bang (musical group from South Korea)', 2], ['Bigbang (musical group from Norway)', 2]])), null, 'a tie is not a winner');
  assert.equal(pickPerformerCategory('Babymonster', ['Babymonster (musical group from South Korea)', 'Baby Monster (film)']),
    'Babymonster (musical group from South Korea)', 'one musical match needs no evidence');
  assert.equal(pickPerformerCategory('Khalid', ['Khalid (politician)', 'Khalid Sheikh']), null, 'not a musical category');
});

// 2026-12-26: one category, two championships. The figure skating guide wore a speed skater.
test('namesSiblingEvent: this event\'s own name with one word inside it changed', async () => {
  const { namesSiblingEvent } = await import('./commons.mjs');
  const isu = 'ISU Four Continents Figure Skating Championships 2027';
  assert.ok(namesSiblingEvent('ISU Four Continents Speed Skating Championships 2022 Centre de glaces Quebec 14', isu));
  assert.ok(namesSiblingEvent('FIDE World FR Chess Championship 2019 - Wesley So', 'FIDE World Cadet Chess Championship 2026'));
  for (const [file, name, why] of [
    ['2019 ISU Four Continents Figure Skating Championships Anaheim', isu, 'a past edition'],
    ['2020 Four Continents Championships Seoul ladies podium', isu, 'a shorter name names no other event'],
    ['BNP Paribas Paris Masters 2015 final', 'Rolex Paris Masters', 'another sponsor in front'],
    ['Babymetal - US Tour 2019 01', 'BABYMETAL World Tour 2026', 'an act is itself on every tour'],
    ['Crowd at the 2023 Lucca Comics and Games', 'Lucca Comics and Games', 'the event itself'],
    ['Start of the marathon', 'Bangkok Marathon', 'too short to tell'],
    ['', isu, 'no name'],
  ]) assert.equal(namesSiblingEvent(file, name), false, why);
});

// 2026-12-31: Category:Exhibitions gave Malaga's Munch and Picasso guide a sculpture show in Yerevan,
// Category:Christmas gave Auckland's Christmas in the Park a street light in Portugal.
test('eventCategoryFits: exhibitions and Christmas are kinds, not events', async () => {
  const { eventCategoryFits } = await import('./commons.mjs');
  assert.equal(eventCategoryFits('Exhibitions', 'Exhibition', 'Malaga'), false);
  assert.equal(eventCategoryFits('Christmas', 'Christmas in the Park Auckland', 'Auckland'), false);
  assert.ok(eventCategoryFits('Christmas in Auckland', 'Christmas in the Park Auckland', 'Auckland'));
  assert.ok(eventCategoryFits('Striezelmarkt', 'Dresden Striezelmarkt (Dresden Christmas Market)', 'Dresden'));
});

test('eventCategoryPhotos: another country\'s event of the same name is left out, without a second request', async () => {
  const { eventCategoryPhotos } = await import('./commons.mjs');
  const page = (id, title, desc, cats) => [id, { title: `File:${title}`, imageinfo: [{ mime: 'image/jpeg', width: 4000, height: 2600, thumbwidth: 2400, thumbheight: 1560,
    url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${encodeURIComponent(title)}`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`,
    extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'Someone' }, ImageDescription: { value: desc }, Categories: { value: cats } } }] }];
  const real = globalThis.fetch; const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url)); const q = new URL(url).searchParams;
    const body = q.get('list') === 'search' ? { query: { search: [] } } : q.get('list') === 'categorymembers' ? { query: { categorymembers: [] } }
      : { query: { pages: Object.fromEntries([
        page(1, 'EDC2024 Ferris wheel.jpg', 'Ferris Wheel at Electric Daisy Carnival at the Las Vegas Speedway in Las Vegas, Nevada, USA', 'Electric Daisy Carnival 2024'),
        page(2, 'EDC crowd by day.jpg', 'Electric Daisy Carnival at the Autódromo Hermanos Rodríguez', 'Electric Daisy Carnival|2018 in Mexico City'),
        page(3, 'EDC stage detail.jpg', 'Main stage', 'Electric Daisy Carnival'),
      ]) } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const names = async (where) => (await eventCategoryPhotos('Electric Daisy Carnival', where)).map((c) => c.title).sort();
    assert.deepEqual(await names({ region: 'Mexico City', country: 'Mexico' }), ['EDC crowd by day', 'EDC stage detail'], 'a record that names no place is not refused');
    const calls = asked.length;
    assert.equal((await names({ region: 'Mexico City' })).length, 3, 'without a country there is nothing to compare with');
    assert.equal(asked.length, calls * 2, 'the place test costs no request');
  } finally { globalThis.fetch = real; }
});

test('eventCategoryPhotos: a category named after a stage work gives only photos that say they are from here', async () => {
  const { eventCategoryPhotos } = await import('./commons.mjs');
  const real = globalThis.fetch;
  const serve = (cat, rows) => { globalThis.fetch = async (url) => {
    const q = new URL(url).searchParams;
    const pages = q.get('gcmtitle') === `Category:${cat}` ? Object.fromEntries(rows.map(([title, desc, cats], i) => [i + 1, { title: `File:${title}`, imageinfo: [{ mime: 'image/jpeg', width: 4000, height: 2600, thumbwidth: 2400, thumbheight: 1560,
      url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${encodeURIComponent(title)}`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`,
      extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'Someone' }, ImageDescription: { value: desc }, Categories: { value: cats } } }] }])) : {};
    return new Response(JSON.stringify(q.get('list') === 'search' ? { query: { search: [{ title: `Category:${cat}` }] } } : q.get('list') ? { query: { categorymembers: [] } } : { query: { pages } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }; };
  const names = async (event, where) => (await eventCategoryPhotos(event, where)).map((c) => c.title);
  try {
    serve('Oliver!', [['Oliver in Nederland tijdens repetitie.jpg', 'Oliver in Nederland tijdens repetitie', 'Oliver!|Fotocollectie Anefo'], ['Oliver on stage in Cairo.jpg', 'Oliver! at the Fabrica Theatre, Cairo', 'Oliver!']]);
    assert.deepEqual(await names('Oliver The Musical (Fabrica Theatre)', { region: 'Cairo', country: 'Egypt' }), ['Oliver on stage in Cairo']);
    serve('Carmen (opera)', [["Chorégies d'Orange Carmen.jpg", 'Carmen en 2008', 'Carmen (opera)']]);
    assert.deepEqual(await names('Carmen Opera Night', { region: 'Istanbul', country: 'Turkey' }), []);
    // a festival keeps the photo that names no place
    serve('Lucca Comics & Games', [['LCG25 crowd.jpg', 'Lucca Comics & Games', 'Lucca Comics & Games']]);
    assert.equal((await names('Lucca Comics & Games', { region: 'Tuscany', country: 'Italy' })).length, 1);
  } finally { globalThis.fetch = real; }
});

test('every caller of the category search says which country the event is in', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['scripts/backfill-photos-alt.mjs', 'scripts/discover-events.mjs', 'scripts/backfill-gallery.mjs', 'scripts/lib/inbody-candidates.mjs']) {
    const calls = readFileSync(f, 'utf8').match(/(?<!function\*? )\b(?:eventCategoryPhotos|eventInBodyCandidates)\((?!\))[^\n]*/g) ?? [];
    assert.ok(calls.length, f);
    for (const c of calls) assert.match(c, /\bcountry\b/, `${f}: ${c.slice(0, 80)}`);
  }
});
