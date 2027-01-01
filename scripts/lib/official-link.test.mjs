import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linkState, checkLink, checkLinks, dropDeadLinks, dropDeadSources, patrolVerdict, takenOver, tooManyDead } from './official-link.mjs';

test('only 404, 410 and a vanished host mean the page is gone', () => {
  assert.equal(linkState({ status: 404 }), 'dead');
  assert.equal(linkState({ status: 410 }), 'dead');
  assert.equal(linkState({ code: 'ENOTFOUND' }), 'dead');
});

// The reverse: ticketmaster and axs answer a script with 401/403, and a seller
// having a bad minute is not a seller that closed.
test('bot protection, timeouts and server trouble are not a verdict', () => {
  for (const s of [{ status: 401 }, { status: 403 }, { status: 423 }, { status: 429 }, { status: 500 }, { status: 503 }, { code: 'ETIMEDOUT' }, { code: 'EAI_AGAIN' }, { code: 'ECONNRESET' }, { code: 'CERT_HAS_EXPIRED' }, {}])
    assert.equal(linkState(s), 'unmeasured', JSON.stringify(s));
  assert.equal(linkState({ status: 200 }), 'alive');
  assert.equal(linkState({ status: 302 }), 'alive');
});

test('checkLink reads the status, and the cause of a failed request', async () => {
  assert.equal(await checkLink('https://a.example/', { fetchImpl: async () => ({ status: 404 }) }), 'dead');
  assert.equal(await checkLink('https://a.example/', { fetchImpl: async () => ({ status: 200 }) }), 'alive');
  const fail = (code) => async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code } }); };
  assert.equal(await checkLink('https://a.example/', { fetchImpl: fail('ENOTFOUND') }), 'dead');
  assert.equal(await checkLink('https://a.example/', { fetchImpl: fail('ECONNREFUSED') }), 'unmeasured');
});

test('checkLinks asks each page once and one page at a time per host', async () => {
  const busy = new Map(); let asked = 0;
  const check = async (url) => {
    const h = new URL(url).hostname;
    assert.ok(!busy.get(h), `two requests at once on ${h}`);
    busy.set(h, true); asked++; await new Promise((r) => setTimeout(r, 2)); busy.set(h, false);
    return 'alive';
  };
  const states = await checkLinks(['https://a.example/1', 'https://a.example/2', 'https://a.example/1', 'https://b.example/', 'not a url'], { check });
  assert.equal(asked, 3);
  assert.deepEqual([...states.keys()].sort(), ['https://a.example/1', 'https://a.example/2', 'https://b.example/']);
});

test('a find keeps the pages that work and loses the ones that are gone', async () => {
  const items = [
    { name: 'A', ticketUrl: 'https://gone.example/t', organizerUrl: 'https://ok.example/' },
    { name: 'B', ticketUrl: 'https://ok.example/b', organizerUrl: null },
    { name: 'C', ticketUrl: 'https://blocked.example/c' },
  ];
  const check = async (u) => (u.includes('gone') ? 'dead' : u.includes('blocked') ? 'unmeasured' : 'alive');
  const dropped = await dropDeadLinks(items, { check });
  assert.deepEqual(dropped, [{ name: 'A', key: 'ticketUrl', url: 'https://gone.example/t' }]);
  assert.equal(items[0].ticketUrl, null);
  assert.equal(items[0].organizerUrl, 'https://ok.example/');
  assert.equal(items[1].ticketUrl, 'https://ok.example/b');
  assert.equal(items[2].ticketUrl, 'https://blocked.example/c', 'unmeasured is kept');
});

test('a runner with no network drops nothing', async () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ name: `E${i}`, ticketUrl: `https://h${i}.example/` }));
  assert.deepEqual(await dropDeadLinks(items, { check: async () => 'dead' }), []);
  assert.ok(items.every((x) => x.ticketUrl));
  assert.equal(tooManyDead(new Map([['a', 'dead'], ['b', 'alive']])), false, 'one dead page out of two is news, not an outage');
});

test('a stored page is let go only when it was dead on an earlier day too', () => {
  const states = new Map([['x', 'dead'], ['y', 'alive'], ['z', 'unmeasured'], ...Array.from({ length: 30 }, (_, i) => [`ok${i}`, 'alive'])]);
  const first = patrolVerdict({}, states, '2026-12-27');
  assert.deepEqual(first, { book: { x: '2026-12-27' }, gone: [], skipped: false });
  assert.deepEqual(patrolVerdict(first.book, states, '2026-12-27').gone, [], 'the same day twice is still one day');
  const second = patrolVerdict(first.book, states, '2026-12-30');
  assert.deepEqual(second, { book: {}, gone: ['x'], skipped: false });
});

test('a page that came back is forgotten, one that could not be read keeps its note', () => {
  const ok = Array.from({ length: 30 }, (_, i) => [`ok${i}`, 'alive']);
  assert.deepEqual(patrolVerdict({ x: '2026-12-27' }, new Map([['x', 'alive'], ...ok]), '2026-12-30').book, {});
  assert.deepEqual(patrolVerdict({ x: '2026-12-27' }, new Map([['x', 'unmeasured'], ...ok]), '2026-12-30').book, { x: '2026-12-27' });
  assert.deepEqual(patrolVerdict({ old: '2026-12-01' }, new Map(ok), '2026-12-30').book, {}, 'no longer stored anywhere');
});

test('an outage changes nothing in the notebook', () => {
  const states = new Map(Array.from({ length: 20 }, (_, i) => [`h${i}`, 'dead']));
  assert.deepEqual(patrolVerdict({ h1: '2026-12-20' }, states, '2026-12-30'), { book: { h1: '2026-12-20' }, gone: [], skipped: true });
});

// The library is worth nothing if no path calls it.
// A lapsed domain answers 200 (the Pandawa Beach festival, 2027-01-01).
test('an address that sells slots or itself now is gone', async () => {
  const page = (title) => async () => new Response(`<!doctype html><html><head><title>${title}</title></head><body>x</body></html>`, { status: 200 });
  for (const title of ['NAGASPIN99: Link Coblos Situs Slot Gacor Hari Ini Dengan Tampilan Mobile Responsif', 'Daftar Judi Online Terpercaya', 'This domain is for sale | Registrar', '안전한 토토사이트 추천']) {
    assert.equal(await checkLink('https://a.example/', { fetchImpl: page(title) }), 'dead', title);
  }
  // A casino's own show, a slot-car race and a town called Bandar are real organisers.
  for (const title of ['ICE Barcelona 2027 | International casino exhibition', 'Casino Lisboa, Macau', 'Slot Car World Championship', 'Visit Bandar Lampung', 'House for sale by the river: open-air play', '']) {
    assert.equal(await checkLink('https://a.example/', { fetchImpl: page(title) }), 'alive', title);
  }
  assert.equal(takenOver('<body>situs slot gacor</body>'), false, 'only the title is read: a hacked footer does not close a real organiser');
  assert.equal(takenOver(undefined), false);
});

test('a country guide loses the source lines that are gone and nothing else', async () => {
  const md = '**Quick answer:** x\n\n## Visa & entry\n- [Portal](https://gone.example/in-the-text)\n\n## Official sources\n- [One](https://ok.example/1)\n- [Two](https://gone.example/2)\n- [Three](https://blocked.example/3)\n- [Four](https://ok.example/4)\n\n## Driving\n- [Five](https://gone.example/5)\n';
  const check = async (u) => (u.includes('gone') ? 'dead' : u.includes('blocked') ? 'unmeasured' : 'alive');
  const r = await dropDeadSources(md, { check });
  assert.deepEqual(r.dropped, ['https://gone.example/2']);
  assert.equal(r.md, md.replace('- [Two](https://gone.example/2)\n', ''));
  const clean = await dropDeadSources(md, { check: async () => 'alive' });
  assert.equal(clean.md, md);
  const offline = await dropDeadSources(md, { check: async () => 'dead' });
  assert.equal(offline.md, md, 'every line gone at once is our own line');
  assert.equal((await dropDeadSources('no such section', { check })).md, 'no such section');
});

test('an address with brackets of its own is asked whole', async () => {
  const url = 'https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/consumers/travellers';
  const md = `## Official sources\n- [IRAS (GST relief)](${url})\n- [ICA](https://www.ica.gov.sg/)\n- [Gone](https://gone.example/a-(b)/c)\n- [A](https://a.example/)\n- [B](https://b.example/)\n`;
  const asked = [];
  const { md: out, dropped } = await dropDeadSources(md, { check: async (u) => { asked.push(u); return u.startsWith('https://gone.') ? 'dead' : 'alive'; } });
  assert.ok(asked.includes(url), asked.join(' '));
  assert.deepEqual(dropped, ['https://gone.example/a-(b)/c']);
  assert.ok(out.includes(url) && !out.includes('gone.example'));
});

test('every path that stores an official page asks first', () => {
  const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const discover = src('discover-events.mjs');
  const call = discover.indexOf('await dropDeadLinks(');
  assert.ok(call > 0 && call < discover.indexOf('const prewritten = new Map()'), 'before the writer is asked');
  assert.equal(src('recheck-upcoming-events.mjs').match(/await standing\(ticketToStore\(/g)?.length, 2);
  const country = src('build-essentials.mjs');
  const asks = country.indexOf('await dropDeadSources(body)');
  assert.ok(asks > 0 && asks < country.indexOf('await writeFile(file, out'), 'before the country guide is written');
  const flow = readFileSync(new URL('../../.github/workflows/discover-events.yml', import.meta.url), 'utf8');
  assert.ok(flow.indexOf('patrol-official-links.mjs') > 0 && flow.indexOf('patrol-official-links.mjs') < flow.indexOf('recheck-upcoming-events.mjs'), 'before the re-check, which can find a new page the same night');
  assert.match(flow, /git add [^\n]*data\/official-link-health\.json/);
});
