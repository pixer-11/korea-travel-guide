// ─────────────────────────────────────────────────────────────
//  IS THIS PHOTO STILL ON WIKIMEDIA COMMONS?
//
//  Commons deletes files, nearly always because the uploader had no right to
//  give them away, and renames files whose name said the wrong thing. Either
//  way the old address answers 404 from that day on, and once a photo was on a
//  page nothing of ours asked again. All 5,814 were asked on 2026-12-31: four
//  deleted (the cover of the BTS guide for Sydney among them) and two renamed,
//  one of them "Cusco-Cathedral.jpg", now "Cusco Compañía de Jesús.jpg", which
//  is the church next door.
//
//  Three answers, and the third is not a verdict: gone, renamed, NOT ASKED. A
//  throttled call says nothing about the photo.
// ─────────────────────────────────────────────────────────────
import { politeFetch } from './polite-fetch.mjs';

const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'photo-check/1.0'; // a plain name, like the mirror's: whose site this is stays out of it
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Ask Commons about files by name ("Foo_bar.jpg", underscores or spaces).
 * @param {string[]} names
 * @returns {Promise<{ gone: string[], renamed: [string, string][], unasked: string[] }>} in the names given
 */
export async function askCommons(names, { get = politeFetch, pauseMs = 1500, size = 50, withinMs = 20 * 60_000 } = {}) {
  const gone = [], renamed = [], unasked = [];
  const until = Date.now() + withinMs;
  for (let i = 0; i < names.length; i += size) {
    // Five minutes on a good day, hours when every call is throttled. The job has 45 for this and the refill.
    if (Date.now() > until) { unasked.push(...names.slice(i)); break; }
    const part = names.slice(i, i + size);
    let query = null;
    try {
      const res = await get(API, {
        method: 'POST',
        headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' },
        body: String(new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', redirects: '1', titles: part.map((n) => `File:${n}`).join('|') })),
        signal: AbortSignal.timeout(120_000), // a dropped connection must not hold the job for minutes
        tries: 5,
        baseMs: 5000,
      });
      if (res.ok) {
        const answer = await res.json();
        if (!answer.error) query = answer.query;
      }
    } catch { /* not asked */ }
    const pairs = (list) => new Map((list ?? []).map((x) => [x.from, x.to]));
    const spelled = pairs(query?.normalized), moved = pairs(query?.redirects);
    const pages = new Map((query?.pages ?? []).map((p) => [p.title, p]));
    for (const name of part) {
      const asked = spelled.get(`File:${name}`) ?? `File:${name}`;
      let now = asked;
      for (let hop = 0; hop < 5 && moved.has(now); hop++) now = moved.get(now);
      const page = pages.get(now);
      if (!page || page.invalid) unasked.push(name);
      else if (page.missing) gone.push(name);
      else if (now !== asked) renamed.push([name, now.replace(/^File:/, '')]);
    }
    if (i + size < names.length) await sleep(pauseMs);
  }
  return { gone, renamed, unasked };
}
