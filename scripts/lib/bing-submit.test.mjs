import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { bingSubmitPool, bingSubmitLanes, pickBingSubmissions, getSubmissionQuota, submitUrlBatch, loadPostsForBing, MAX_PER_RUN, SITE } from './bing-submit.mjs';

const posts = [
  { slug: 'ev-soon', category: 'event', pubDate: '2026-09-20', eventStartDate: '2026-10-15', langs: ['en', 'ja', 'ko'] },
  { slug: 'ev-over', category: 'event', pubDate: '2026-09-01', eventStartDate: '2026-09-15', langs: ['en', 'ja'] },
  { slug: 'new-a', category: 'attraction', pubDate: '2026-10-08', eventStartDate: '', langs: ['en', 'ja', 'zh', 'es', 'ko'] },
  { slug: 'old-b', category: 'restaurant', pubDate: '2026-07-01', eventStartDate: '', langs: ['en'] },
];

test('pool: soon events (en then ja), then every ja post, then en, then zh/es/ko; ended events dropped', () => {
  const pool = bingSubmitPool(posts, '2026-10-10');
  assert.deepEqual(pool, [
    `${SITE}posts/ev-soon/`, `${SITE}ja/posts/ev-soon/`,
    `${SITE}ja/posts/new-a/`,
    `${SITE}posts/new-a/`, `${SITE}posts/old-b/`,
    `${SITE}zh/posts/new-a/`, `${SITE}es/posts/new-a/`,
    `${SITE}ko/posts/new-a/`, `${SITE}ko/posts/ev-soon/`,
  ]);
});

test('pick: bounded by quota and MAX_PER_RUN, zero quota means nothing, rotates by day', () => {
  assert.deepEqual(pickBingSubmissions(posts, '2026-10-10', 0), []);
  assert.equal(pickBingSubmissions(posts, '2026-10-10', 3).length, 3);
  const many = Array.from({ length: 350 }, (_, i) => ({ slug: `p${String(i).padStart(3, '0')}`, category: 'attraction', pubDate: '2026-09-01', eventStartDate: '', langs: ['en'] }));
  const d1 = pickBingSubmissions(many, '2026-10-10', 1000);
  const d2 = pickBingSubmissions(many, '2026-10-11', 1000);
  assert.equal(d1.length, MAX_PER_RUN);
  assert.equal(new Set([...d1, ...d2]).size, 2 * MAX_PER_RUN);
});

test('lanes (12-01): a fresh guide and the events starting soon are sent every day, not once in 167', () => {
  const places = Array.from({ length: 4000 }, (_, i) => ({ slug: `pl${i}`, category: 'attraction', pubDate: '2026-08-01', eventStartDate: '', langs: ['en', 'ja', 'zh', 'es', 'ko'] }));
  const events = Array.from({ length: 30 }, (_, i) => ({ slug: `ev${i}`, category: 'event', pubDate: '2026-11-01', eventStartDate: '2027-01-10', langs: ['en', 'ja', 'zh', 'es', 'ko'] }));
  const fresh = { slug: 'new-one', category: 'event', pubDate: '2026-11-30', eventStartDate: '2027-01-20', langs: ['en', 'ja', 'zh', 'es', 'ko'] };
  const all = [...places, ...events, fresh];
  const day = pickBingSubmissions(all, '2026-12-01', 100);
  assert.equal(day.length, 100);
  assert.equal(new Set(day).size, 100, 'no URL twice in a day');
  // the fresh guide, its languages together, Chinese first; Korean waits for the general lane
  assert.deepEqual(day.slice(0, 4), ['zh', 'ja', 'en', 'es'].map((l) => `${SITE}${l === 'en' ? '' : l + '/'}posts/new-one/`));
  // the soon events take the next share in Chinese and Japanese only, both every day
  const ev = day.filter((u) => /\/posts\/ev\d+\/$/.test(u));
  assert.ok(ev.length >= 36, `events got ${ev.length}`);
  assert.ok(ev.every((u) => /\/(zh|ja)\//.test(u)));
  for (let d = 1; d <= 28; d++) {
    const any = pickBingSubmissions(all, `2026-12-${String(d).padStart(2, '0')}`, 100);
    assert.ok(any.some((u) => /\/zh\/posts\/ev/.test(u)) && any.some((u) => /\/ja\/posts\/ev/.test(u)), `day ${d} sends both`);
  }
  // over ten days every soon event goes out in Chinese at least once
  const tenDays = new Set();
  for (let d = 1; d <= 10; d++) for (const u of pickBingSubmissions(all, `2026-12-${String(d).padStart(2, '0')}`, 100)) tenDays.add(u);
  for (let i = 0; i < 30; i++) assert.ok(tenDays.has(`${SITE}zh/posts/ev${i}/`), `ev${i} zh`);
  // the old pool still gets its share
  assert.ok(day.some((u) => /\/posts\/pl\d+\/$/.test(u)));
});

test('lanes: an ended event and a draft-free past are not resent; lanes pass unused room down', () => {
  const ended = { slug: 'ended', category: 'event', pubDate: '2026-11-30', eventStartDate: '2026-11-29', langs: ['en', 'zh'] };
  const lanes = bingSubmitLanes([ended, ...posts], '2026-12-01');
  assert.ok(![...lanes.fresh, ...lanes.events, ...lanes.general].some((u) => u.includes('/ended/')));
  // only places, quota 100, pool smaller: everything once
  const small = pickBingSubmissions(posts, '2026-10-10', 100);
  assert.equal(small.length, new Set(bingSubmitPool(posts, '2026-10-10')).size);
});

test('quota and batch calls use Bing\'s shapes', async () => {
  const q = await getSubmissionQuota('k', async (url) => {
    assert.match(url, /GetUrlSubmissionQuota\?siteUrl=.*apikey=k$/);
    return { ok: true, json: async () => ({ d: { DailyQuota: 100, MonthlyQuota: 2200 } }) };
  });
  assert.deepEqual(q, { daily: 100, monthly: 2200 });
  let sent;
  const n = await submitUrlBatch('k', ['https://wanderatlasguides.com/posts/a/'], async (url, init) => {
    assert.match(url, /SubmitUrlBatch\?apikey=k$/);
    sent = JSON.parse(init.body);
    return { ok: true, text: async () => '{"d":null}' };
  });
  assert.equal(n, 1);
  assert.deepEqual(sent, { siteUrl: SITE, urlList: ['https://wanderatlasguides.com/posts/a/'] });
  await assert.rejects(submitUrlBatch('k', ['x'], async () => ({ ok: false, status: 400, text: async () => 'bad' })), /HTTP 400 bad/);
});

test('loader reads the real content tree and finds Japanese translations', () => {
  const all = loadPostsForBing(fileURLToPath(new URL('../../src/content/', import.meta.url)));
  assert.ok(all.length > 2000);
  const p = all.find((x) => x.slug === 'incheon-wolmi-theme-park');
  assert.ok(p && p.langs.includes('ja') && p.langs.includes('en'));
  const pool = bingSubmitPool(all, '2026-10-10');
  assert.ok(pool.length > 10000, 'five languages of live posts');
});
