import test from 'node:test';
import assert from 'node:assert/strict';
import { sortRefreshCandidates, lastLooked, lastSeasonTurn, refreshQueue, rotationDays, ROTATION_WARN_DAYS } from './refresh-order.mjs';

const order = (cands, checked = {}) => sortRefreshCandidates(cands, checked).map((c) => c.file);

test('a post checked long ago goes before a never-checked post published since', () => {
  // The 2026-11-18 case: checked 08-02, parked behind 522 never-checked posts,
  // most of them newer than its check. It would have crossed 120 days on 11-30.
  assert.deepEqual(
    order(
      [{ file: 'new-last-week.md', pubDate: '2026-11-10' }, { file: 'abu-dhabi-art-house-cafe.md', pubDate: '2026-07-22' }],
      { 'abu-dhabi-art-house-cafe.md': '2026-08-02' },
    ),
    ['abu-dhabi-art-house-cafe.md', 'new-last-week.md'],
  );
});

test('a never-checked post older than any check still goes first', () => {
  assert.deepEqual(
    order(
      [{ file: 'a.md', pubDate: '2026-07-01' }, { file: 'z.md', pubDate: '2026-07-20' }],
      { 'a.md': '2026-08-09' },
    ),
    ['z.md', 'a.md'],
  );
});

test('a re-check counts, not the publication date behind it', () => {
  // Published first, checked last: it is the freshest of the three.
  assert.deepEqual(
    order(
      [
        { file: 'old-but-checked.md', pubDate: '2026-07-01' },
        { file: 'mid.md', pubDate: '2026-09-01' },
        { file: 'newer.md', pubDate: '2026-10-01' },
      ],
      { 'old-but-checked.md': '2026-11-01' },
    ),
    ['mid.md', 'newer.md', 'old-but-checked.md'],
  );
});

test('among never-checked, the oldest publication goes first — not the earliest filename', () => {
  // The 2026-11-17 case: a July "seoul-…" post waited behind newer posts whose
  // names sorted earlier, and crossed the 120-day alarm while they were served.
  assert.deepEqual(
    order([
      { file: 'abu-dhabi-new.md', pubDate: '2026-11-10T00:00:00.000Z' },
      { file: 'seoul-euljiro.md', pubDate: '2026-07-20T00:00:00.000Z' },
      { file: 'hanoi-mid.md', pubDate: new Date('2026-09-01') },
    ]),
    ['seoul-euljiro.md', 'hanoi-mid.md', 'abu-dhabi-new.md'],
  );
});

test('checked posts go oldest check first, filename breaking the tie', () => {
  assert.deepEqual(
    order(
      [
        { file: 'c.md', pubDate: '2026-07-01' },
        { file: 'b.md', pubDate: '2026-10-01' },
        { file: 'a.md', pubDate: '2026-09-01' },
      ],
      { 'a.md': '2026-09-10', 'b.md': '2026-08-09', 'c.md': '2026-09-10' },
    ),
    ['b.md', 'a.md', 'c.md'],
  );
});

test('a check and a publication on the same day tie, and filename settles it', () => {
  // The cursor stores a day and pubDate carries a time; they must compare as days.
  // The checked post is the LATER filename on purpose: compared as raw strings
  // '2026-09-10' sorts before '2026-09-10T15:30…' and z.md would lead, so this
  // only passes when both are reduced to a day (Codex, 2026-11-18: with a.md
  // checked, a comparator that skipped the reduction passed all the same).
  assert.deepEqual(
    order(
      [{ file: 'a.md', pubDate: '2026-09-10T15:30:00.000Z' }, { file: 'z.md', pubDate: '2026-07-01' }],
      { 'z.md': '2026-09-10' },
    ),
    ['a.md', 'z.md'],
  );
});

test('a quoted timestamp with an offset is read by its written day, as the alarm reads it', () => {
  assert.equal(lastLooked({ file: 'z.md', pubDate: '2026-07-20T23:30:00-05:00' }, {}), '2026-07-20');
  assert.equal(lastLooked({ file: 'z.md', pubDate: new Date('2026-07-20T00:00:00Z') }, {}), '2026-07-20');
});

test('same pubDate falls back to filename, and a missing pubDate is treated as oldest', () => {
  assert.deepEqual(
    order([
      { file: 'b.md', pubDate: '2026-07-20' },
      { file: 'a.md', pubDate: '2026-07-20' },
      { file: 'nodate.md' },
      { file: 'garbage.md', pubDate: 'not a date' },
    ]),
    ['garbage.md', 'nodate.md', 'a.md', 'b.md'],
  );
});

test('lastLooked: the check when there is one, the publication day when there is not', () => {
  assert.equal(lastLooked({ file: 'a.md', pubDate: '2026-07-01' }, { 'a.md': '2026-08-09' }), '2026-08-09');
  assert.equal(lastLooked({ file: 'a.md', pubDate: '2026-07-01T09:00:00Z' }, {}), '2026-07-01');
  assert.equal(lastLooked({ file: 'a.md' }, {}), '');
});

test('the slow-rotation warning speaks before the alarm can, and is quiet today', async () => {
  const { SHARES } = await import('./places-budget.mjs');
  assert.ok(ROTATION_WARN_DAYS < 120, 'a warning at or past the alarm is no warning');
  // 2026-11-18: 2,637 venue posts at today's share. Quiet, or every run reports it.
  assert.ok(rotationDays(2637, SHARES.refresh) <= ROTATION_WARN_DAYS);
  // The 11-17 state — the same posts at 20 a day — is the case it exists for.
  assert.equal(rotationDays(2637, 20), 132);
  assert.ok(rotationDays(2637, 20) > ROTATION_WARN_DAYS);
  assert.equal(rotationDays(100, 0), Infinity, 'a zero share never finishes a pass');
});

test('a rotation on this order never lets a post reach the 120-day alarm', () => {
  // The site on 2026-11-18 in miniature: one post checked in early August, the
  // rest never checked and published across the months since, at a rate the
  // daily budget covers, starting while the oldest post is 100 days old. Under
  // two queues the checked post waits out the alarm (measured: 1 overdue).
  const ALARM_DAYS = 120, PER_DAY = 35;
  const d0 = Date.UTC(2026, 6, 20);
  const iso = (n) => new Date(d0 + n * 864e5).toISOString().slice(0, 10);
  const posts = [{ file: 'checked-early.md', pubDate: iso(2) }];
  for (let i = 0; i < 2600; i++) posts.push({ file: `p${String(i).padStart(4, '0')}.md`, pubDate: iso(i % 118) });
  const checked = { 'checked-early.md': iso(13) };
  let worst = 0;
  for (let n = 100; n < 100 + 200; n++) {
    const overdue = posts.filter((p) => n - (Date.parse(lastLooked(p, checked)) - d0) / 864e5 > ALARM_DAYS).length;
    worst = Math.max(worst, overdue);
    sortRefreshCandidates(posts, checked);
    for (const p of posts.slice(0, PER_DAY)) checked[p.file] = iso(n);
  }
  assert.equal(worst, 0);
});

// ── the hours lane ───────────────────────────────────────────
const week = (h) => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `${d}: ${h}`);
const sight = (file, reviews, more = {}) => ({ file, category: 'attraction', pubDate: '2026-08-01', hours: week('9:00 AM – 5:00 PM'), reviews, ...more });

test('the last turn of the season, on both sides of New Year', () => {
  assert.equal(lastSeasonTurn('2026-12-25'), '2026-11-01');
  assert.equal(lastSeasonTurn('2027-02-01'), '2026-11-01');
  assert.equal(lastSeasonTurn('2027-04-05'), '2027-04-05');
  assert.equal(lastSeasonTurn('2027-10-31'), '2027-04-05');
});

test('the most visited sights last read in the other season go first', () => {
  const c = [
    { file: 'oldest-cafe.md', category: 'restaurant', pubDate: '2026-07-01', hours: week('9:00 AM – 5:00 PM'), reviews: 9 },
    sight('small.md', 10), sight('palace.md', 90000), sight('tower.md', 50000),
  ];
  // 7 calls: 3 for the lane, then the rotation.
  assert.deepEqual(refreshQueue(c, { checked: {} }, 7, '2026-12-25').map((x) => x.file), ['palace.md', 'tower.md', 'small.md', 'oldest-cafe.md']);
  assert.deepEqual(refreshQueue(c, { checked: {} }, 3, '2026-12-25').map((x) => x.file)[0], 'palace.md');
  assert.deepEqual(refreshQueue(c, { checked: {} }, 3, '2026-12-25').map((x) => x.file)[1], 'oldest-cafe.md');
  // Read since the turn: nothing to gain, back to its place in the rotation.
  const read = { checked: { 'palace.md': '2026-12-01' }, hours: { 'palace.md': '2026-12-01' } };
  assert.equal(refreshQueue(c, read, 3, '2026-12-25')[0].file, 'tower.md');
  // A look that never read the hours (every look before 2026-12-24) does not count.
  assert.equal(refreshQueue(c, { checked: { 'palace.md': '2026-12-01' } }, 3, '2026-12-25')[0].file, 'palace.md');
  assert.equal(refreshQueue([sight('new.md', 5, { pubDate: '2026-12-02' }), c[0]], { checked: {} }, 7, '2026-12-25')[0].file, 'oldest-cafe.md');
});

test('no door, no lane: always open, ours, a draft, a restaurant, no hours', () => {
  const rest = { file: 'a-first.md', category: 'restaurant', pubDate: '2026-07-01' };
  for (const more of [{ hours: week('Open 24 hours') }, { hoursOurs: true }, { draft: true }, { category: 'restaurant' }, { hours: undefined }, { hours: [] }]) {
    assert.equal(refreshQueue([sight('z.md', 99, more), rest], { checked: {} }, 35, '2026-12-25')[0].file, 'a-first.md', JSON.stringify(more).slice(0, 60));
  }
});

test('nobody is listed twice or left out', () => {
  const c = Array.from({ length: 50 }, (_, i) => sight(`p${i}.md`, i));
  const q = refreshQueue(c, { checked: {} }, 35, '2026-12-25');
  assert.equal(new Set(q.map((x) => x.file)).size, 50);
  assert.equal(q.length, 50);
});

test('the lane never pushes the rotation into the 120-day alarm', () => {
  // The site on 2026-12-25 in proportion: 2,820 venue posts published over 157
  // days, a pass and a half behind them, half of them sights with doors, 35
  // calls a day, eight new venue posts a day.
  const d0 = Date.UTC(2026, 6, 20);
  const iso = (n) => new Date(d0 + n * 864e5).toISOString().slice(0, 10);
  const posts = [];
  const add = (i, n) => posts.push({ file: `p${String(i).padStart(5, '0')}.md`, pubDate: iso(n), category: i % 2 ? 'attraction' : 'restaurant', hours: week('9:00 AM – 5:00 PM'), reviews: (i * 7919) % 90000 });
  for (let i = 0; i < 2820; i++) add(i, Math.floor((i * 157) / 2820));
  const cursor = { checked: {}, hours: {} };
  for (let n = 80; n < 158; n++) { // the look-backs before the lane existed
    const old = posts.filter((p) => p.pubDate <= iso(n));
    for (const p of sortRefreshCandidates(old, cursor.checked).slice(0, 35)) cursor.checked[p.file] = iso(n);
  }
  let worst = 0, laneDone = null;
  for (let n = 158; n < 158 + 130; n++) {
    const today = iso(n);
    for (const p of refreshQueue(posts, cursor, 35, today).slice(0, 35)) { cursor.checked[p.file] = today; cursor.hours[p.file] = today; }
    worst = Math.max(worst, ...posts.map((p) => n - (Date.parse(lastLooked(p, cursor.checked)) - d0) / 864e5));
    if (!laneDone && !posts.some((p) => p.category === 'attraction' && (cursor.hours[p.file] ?? p.pubDate) < '2026-11-01')) laneDone = today;
  }
  assert.ok(worst < 120, `the longest wait reached ${worst} days`);
  assert.ok(laneDone && laneDone < '2027-04-05', `every sight re-read before the next turn (${laneDone})`);
});

test('a sight that answered without a table does not hold the lane every night', () => {
  const c = [sight('palace.md', 90000), { file: 'a-first.md', category: 'restaurant', pubDate: '2026-07-01' }];
  const first = (hoursTried, today = '2026-12-25') => refreshQueue(c, { checked: {}, hoursTried }, 3, today)[0].file;
  assert.equal(first(undefined), 'palace.md');
  assert.equal(first({ 'palace.md': '2026-12-24' }), 'a-first.md');
  assert.equal(first({ 'palace.md': '2026-12-24' }, '2027-01-14'), 'palace.md', 'asked again after three weeks');
});
