// Live check: where the affiliate links added on 2026-10-04 go, by rules that
// hold however many cities or venues the tables grow to.
//  - city pages, guides and plans carry one luggage card where the city has a
//    storage page (2026-12-26);
//  - /essentials/luggage-storage (5 languages): a "book by city" list of
//    Radical Storage deep links (p=5867), every one rel=sponsored, 100+ of them;
//  - a country page shows its storage cities once (Japan: under its luggage
//    section; the UK: under "Getting around");
//  - a ticketed attraction's "tickets" link is its own Tiqets product page
//    (Colosseum), a free one keeps the city page (Trevi Fountain);
//  - Sydney goes to Tiqets, Brisbane stays on Klook (Tiqets stock too thin).
// No page errors. Run: node scripts/live/affiliate-surfaces.mjs [base]
import { BASE, verdict } from './lib.mjs';

const fails = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) fails.push(msg); };
const get = async (p) => { const r = await fetch(BASE + p, { headers: { 'User-Agent': 'Mozilla/5.0 (WanderAtlas live check)' } }); return { status: r.status, html: r.ok ? await r.text() : '' }; };
const hrefs = (html) => [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/g)].map((m) => ({ tag: m[0], href: m[1].replace(/&amp;/g, '&') }));

for (const l of ['', '/ko', '/ja', '/es', '/zh']) {
  const { status, html } = await get(`${l}/essentials/luggage-storage/`);
  const rs = hrefs(html).filter((a) => /[?&]p=5867\b/.test(a.href));
  const cityLinks = rs.filter((a) => decodeURIComponent(a.href).includes('radicalstorage.com/luggage-storage/'));
  check(status === 200 && cityLinks.length >= 100 && rs.every((a) => /rel="[^"]*sponsored/.test(a.tag)),
    `${l || '/en'}/essentials/luggage-storage: ${cityLinks.length} city links, all sponsored`);
}

for (const [p, min] of [['/essentials/japan/', 3], ['/essentials/united-kingdom/', 5], ['/ko/essentials/spain/', 5]]) {
  const { status, html } = await get(p);
  const boxes = (html.match(/class="ess-rs"/g) || []).length;
  const n = hrefs(html).filter((a) => /[?&]p=5867\b/.test(a.href)).length;
  check(status === 200 && boxes === 1 && n >= min, `${p}: ${boxes} storage box, ${n} cities`);
}

// The luggage card in the "plan your trip" block (2026-12-26): on every page of
// a city with a storage page, districts included, and nowhere else.
for (const [p, slug] of [['/ko/regions/rome/', 'rome'], ['/posts/rome-colosseum/', 'rome'], ['/zh/regions/tsim-sha-tsui/', 'hong-kong'], ['/itinerary/tokyo-3-days/', 'tokyo']]) {
  const { status, html } = await get(p);
  const cards = hrefs(html).filter((a) => /class="plan-card"/.test(a.tag) && /[?&]p=5867\b/.test(a.href));
  check(status === 200 && cards.length === 1 && /rel="[^"]*sponsored/.test(cards[0].tag) && decodeURIComponent(cards[0].href).includes(`/luggage-storage/${slug}&`),
    `${p}: one luggage card, to ${slug}`);
}
{
  const { status, html } = await get('/regions/sukhothai/');
  check(status === 200 && !/data-affiliate-placement="plan-trip-luggage"/.test(html), 'Sukhothai (no storage page) has no luggage card');
}

const venue = (html) => hrefs(html).filter((a) => /sub_id=post_place/.test(a.href)).map((a) => decodeURIComponent(a.href));
{
  const { html } = await get('/ko/posts/rome-colosseum/');
  const v = venue(html);
  check(v.length > 0 && v.every((u) => /tiqets\.com\/ko\/[a-z0-9-]+-tickets-l\d+\//.test(u)), `Colosseum tickets → its product page (${v[0]?.split('&u=')[1] ?? 'none'})`);
}
{
  const { html } = await get('/posts/rome-trevi-fountain/');
  check(venue(html).length === 0, 'Trevi Fountain (free) keeps the city page');
}
{
  const s = await get('/regions/sydney/');
  const b = await get('/regions/brisbane/');
  const tq = (h) => hrefs(h).filter((a) => /[?&]p=2074\b/.test(a.href)).length;
  check(tq(s.html) > 0, `Sydney → Tiqets (${tq(s.html)} links)`);
  check(tq(b.html) === 0 && /\/go\/klook/.test(b.html), 'Brisbane stays on Klook');
}

// City pass card (lib/gocity.mjs): on plans whose paid stops it covers, not elsewhere.
{
  const ny = await get('/ko/itinerary/new-york-3-days/');
  const bcn = await get('/itinerary/barcelona-3-days/');
  const dxb = await get('/itinerary/dubai-3-days/');
  const card = (h) => /class="ith-card ith-pass"/.test(h);
  const passLink = (h) => hrefs(h).filter((a) => /gocity\.tpx\.lv\//.test(a.href) && /rel="[^"]*sponsored/.test(a.tag)).length;
  check(card(ny.html) && passLink(ny.html) === 1, 'New York plan has the city pass card');
  check(card(bcn.html) && passLink(bcn.html) === 1, 'Barcelona plan has the city pass card');
  check(!card(dxb.html), 'Dubai plan (mostly free stops) has none');
}

verdict(`\n${fails.length ? fails.length + ' failed' : 'all passed'}`, fails.length > 0);
