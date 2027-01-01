// Is an official page we send readers to still there?
//
// On 2026-12-24 five of 223 ticket buttons on upcoming guides led to a "not
// found" page: four shows in Lima and one in Taipei, whose sellers had moved
// them. Nothing noticed. The weekly link check reads only our own pages, since
// other sites' hiccups would drown it. So this asks one narrow question and
// takes only three answers as "gone":
//
//   dead        404, 410, a host name that no longer exists, or an address that
//               someone else owns now (its title sells slots or the domain)
//   alive       anything under 400
//   unmeasured  everything else: bot protection (401, 403, 429), a timeout, a
//               certificate, a 5xx. Not a verdict, and never acted on.
//
// Used at birth (discover-events, build-essentials), before a re-check stores a
// ticket page (recheck-upcoming-events) and on the stored ones (patrol-official-links).

// What any visitor's browser sends. A bare "node" is refused by half the sellers.
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36',
  accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en',
};

/** @returns {'dead'|'alive'|'unmeasured'} */
export function linkState({ status = 0, code = '' } = {}) {
  if (status === 404 || status === 410 || code === 'ENOTFOUND') return 'dead';
  return status >= 200 && status < 400 ? 'alive' : 'unmeasured';
}

// A lapsed domain answers 200. On 2027-01-01 the site of a Bali beach festival
// showed an Indonesian slot page. Only the title is read, and only wording no
// organiser, museum or ministry would put there: a casino's own show is fine.
const TAKEN_OVER = /slot\s*gacor|(?:situs|link|agen|daftar)\s+(?:slot|judi|togel|toto)|judi\s+(?:online|bola|slot)|\btogel\b|deneme\s+bonusu|nhà\s+cái|카지노\s*사이트|토토\s*사이트|(?:this\s+)?domain\s+(?:name\s+)?(?:is|may\s+be)\s+for\s+sale|buy\s+this\s+domain/i;
export const takenOver = (html) => TAKEN_OVER.test(String(html ?? '').match(/<title[^>]*>([^<]*)/i)?.[1] ?? '');

/** The first part of a page, enough to hold its title; the rest is not fetched. */
async function headOf(res, limit = 60000) {
  const reader = res.body?.getReader?.();
  if (!reader) return '';
  const dec = new TextDecoder();
  let html = '';
  try {
    while (html.length < limit && !/<\/title>/i.test(html)) {
      const { done, value } = await reader.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
    }
  } catch { /* cut off: judge what came */ }
  await reader.cancel().catch(() => {});
  return html;
}

/** Ask the page itself. GET, because sellers answer HEAD with whatever they like. */
export async function checkLink(url, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  try {
    const r = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: HEADERS });
    const state = linkState({ status: r.status });
    if (state !== 'alive') { await r.body?.cancel?.().catch(() => {}); return state; }
    return takenOver(await headOf(r)) ? 'dead' : state;
  } catch (e) {
    return linkState({ code: e?.cause?.code ?? e?.code ?? '' });
  }
}

/**
 * Every url once, a few at a time and never two at once on the same host.
 * @returns {Promise<Map<string, 'dead'|'alive'|'unmeasured'>>}
 */
export async function checkLinks(urls, { check = checkLink, workers = 8 } = {}) {
  const hosts = new Map();
  for (const url of new Set(urls)) {
    let host = '';
    try { host = new URL(url).hostname; } catch { continue; }
    hosts.set(host, [...(hosts.get(host) ?? []), url]);
  }
  const queue = [...hosts.values()];
  const out = new Map();
  await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, async () => {
    for (let q = queue.shift(); q; q = queue.shift()) for (const url of q) out.set(url, await check(url));
  }));
  return out;
}

/**
 * Many pages gone at once is our own line, not theirs: a runner without DNS says
 * ENOTFOUND to everything. Then nothing is believed.
 */
export const tooManyDead = (states) => {
  const all = [...states.values()];
  const dead = all.filter((s) => s === 'dead').length;
  return dead > Math.max(3, all.length * 0.15);
};

/**
 * A found event whose ticket or organiser page is gone is written without it,
 * so neither the button nor the text sends anyone there. Changes the items.
 * @returns {Promise<{name: string, key: string, url: string}[]>} what was dropped
 */
export async function dropDeadLinks(items, { check = checkLink } = {}) {
  const jobs = items.flatMap((item) => ['ticketUrl', 'organizerUrl']
    .filter((key) => /^https?:\/\//.test(String(item?.[key] ?? '').trim()))
    .map((key) => ({ item, key, url: String(item[key]).trim() })));
  const states = await checkLinks(jobs.map((j) => j.url), { check });
  if (tooManyDead(states)) return [];
  const gone = jobs.filter((j) => states.get(j.url) === 'dead');
  for (const { item, key } of gone) item[key] = null;
  return gone.map(({ item, key, url }) => ({ name: item.name, key, url }));
}

/**
 * A country guide without the lines of its source list whose page is gone. The
 * model writes those addresses itself: six of the thirty guides of 2026-12-02
 * named one that answers 404 (found 2027-01-01).
 * @returns {Promise<{md: string, dropped: string[]}>}
 */
export async function dropDeadSources(md, { check = checkLink, heading = '## Official sources' } = {}) {
  const at = md.indexOf(heading);
  if (at < 0) return { md, dropped: [] };
  const next = md.indexOf('\n## ', at + heading.length);
  const end = next < 0 ? md.length : next;
  const lines = md.slice(at, end).split('\n');
  // An address may carry brackets of its own (…/goods-services-tax-(gst)/…). Cut at the first
  // one it answers 404: Singapore's tax office lost its line that way on 2027-01-01.
  const urlOf = (line) => line.match(/^\s*[-*]\s.*?\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\)/)?.[1];
  const states = await checkLinks(lines.map(urlOf).filter(Boolean), { check });
  if (tooManyDead(states)) return { md, dropped: [] };
  const kept = lines.filter((line) => states.get(urlOf(line)) !== 'dead');
  return {
    md: md.slice(0, at) + kept.join('\n') + md.slice(end),
    dropped: [...states].filter(([, s]) => s === 'dead').map(([url]) => url),
  };
}

/**
 * What tonight's answers do to the notebook of dead pages, and which are let go.
 * A page is let go when it was dead on an earlier day too: sellers do take a
 * page down for an hour. `book` is { url: day first seen dead }.
 */
export function patrolVerdict(book, states, today) {
  if (tooManyDead(states)) return { book, gone: [], skipped: true };
  const next = {}, gone = [];
  for (const [url, since] of Object.entries(book)) {
    // Still stored but not answered tonight: the note stays as it was.
    if (states.get(url) === 'unmeasured') next[url] = since;
  }
  for (const [url, state] of states) {
    if (state !== 'dead') continue;
    const since = book[url];
    if (since && since < today) gone.push(url);
    else next[url] = since ?? today;
  }
  return { book: next, gone, skipped: false };
}
