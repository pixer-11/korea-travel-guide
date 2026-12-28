// Live check (2026-12-26): the drawn day on place guides ("When is it quiet?") says
// what the forecast says and works with a mouse, a finger and the arrow keys.
//
// One guide of every shape the forecast comes in, a different one each day, in five
// languages: weekdays and weekend apart, a single group of days, three or more
// groups, a place that never closes, one open for a few hours, one whose hours the
// guide leaves out because they change with the season. On each:
//   · the people stand (the shared drawing answered) and are fewer at the quiet
//     hour than at the busy one;
//   · the label names an hour, the arrow keys move it, a tap moves it;
//   · every group of days has a button, or its name in words when it is the only
//     one and not the whole week — "weekends only" must not read as "every day";
//   · exactly one pair of answers shows, and it changes with the button;
//   · where the hours are left out, people stand only at the hours the forecast speaks
//     for, and the note sends the reader to the times in the guide (2026-12-28);
//   · nothing runs out of the page at 360 px, and no script error.
// The guides come from the checkout, so a retired one cannot fail the run.
//
// Run: node scripts/live/guide-crowd.mjs [base]
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { launch, BASE, ROOT, verdict, deployLag } from './lib.mjs';
import { readFrontmatter } from '../lib/frontmatter-edit.mjs';
import { weekRows } from '../../src/lib/crowd-chart.mjs';

const dir = path.join(ROOT, 'src', 'content', 'posts');
const shapes = { '평일·주말 둘': [], '한 줄뿐': [], '셋 이상': [], '24시간': [], '짧게 여는 곳': [], '시간을 비워 둔 곳': [] };
const told = new Map(); // for the last shape: how many hours the forecast speaks for
const recent = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
for (const f of readdirSync(dir)) {
  if (!f.endsWith('.md')) continue;
  const raw = readFileSync(path.join(dir, f), 'utf8');
  if (!/^ {2}busyness:/m.test(raw)) continue;
  const d = readFrontmatter(raw);
  // Published this week: the page may not be up yet.
  if (d.draft || d.category === 'event' || new Date(d.pubDate).toISOString().slice(0, 10) > recent) continue;
  const rows = weekRows(d.place?.busyness, d.place?.openingHours);
  if (!rows.length) continue;
  const id = f.slice(0, -3);
  const longest = Math.max(...rows.map((r) => r.cells.length));
  if (d.place.hoursOmitted && !d.place.openingHours?.length) { shapes['시간을 비워 둔 곳'].push(id); told.set(id, longest); }
  else if (rows.length === 1 && rows[0].days.length < 7) shapes['한 줄뿐'].push(id);
  else if (rows.length >= 3) shapes['셋 이상'].push(id);
  else if (longest === 24) shapes['24시간'].push(id);
  else if (longest <= 6) shapes['짧게 여는 곳'].push(id);
  else if (rows.length === 2) shapes['평일·주말 둘'].push(id);
}
const askHours = [...readFileSync(path.join(ROOT, 'src', 'i18n', 'post-strings.ts'), 'utf8').matchAll(/'ps\.crowdHours': '([^']+)'/g)].map((m) => m[1]);
const day = Math.floor(Date.now() / 86_400_000);
const { lag } = await deployLag();
const b = await launch();
const fails = [];
let seen = 0;

async function look(l, shape, id) {
  const errs = [];
  const pg = await b.newPage({ viewport: { width: 360, height: 780 }, hasTouch: true });
  pg.on('pageerror', (e) => errs.push(e.message));
  const problems = [];
  try {
    const res = await pg.goto(`${BASE}${l}/posts/${id}/`, { waitUntil: 'load', timeout: 60000 });
    if (res?.status() !== 200) return [`${res?.status()} 응답`];
    const box = pg.locator('[data-crowd]');
    if (!(await box.count())) return ['혼잡 그림이 없다'];
    await box.locator('.day').scrollIntoViewIfNeeded();
    await pg.waitForTimeout(1500);
    const read = () => pg.evaluate(() => {
      const box = document.querySelector('[data-crowd]');
      const root = box.querySelector('.day');
      const d = JSON.parse(root.dataset.day);
      const people = d.labels.map((_, i) => [...root.querySelectorAll(`.day-one[data-i="${i}"]`)].filter((e) => e.checkVisibility({ checkOpacity: true })).length);
      return {
        rows: d.rows, people, live: root.classList.contains('live'), waiting: root.classList.contains('waiting'),
        tag: root.querySelector('.day-tag b').textContent.trim(), level: root.querySelector('.day-tag em').textContent.trim(), said: root.querySelector('input').getAttribute('aria-valuetext'),
        folk: new URL(root.querySelector('.day-one use').getAttribute('href'), location.href).href,
        buttons: [...box.querySelectorAll('[data-crowd-row]')].map((e) => [e.textContent.trim(), e.getAttribute('aria-pressed')]),
        only: box.querySelector('.pcrowd-only')?.textContent.trim() ?? '',
        answers: [...box.querySelectorAll('.pcrowd-say')].filter((e) => e.checkVisibility()).map((e) => e.innerText.trim()),
        days: JSON.parse(box.dataset.days),
        note: box.querySelector('.pcrowd-note')?.textContent ?? '',
        over: document.documentElement.scrollWidth - innerWidth,
      };
    });
    const r = await read();
    const row = Math.max(0, r.buttons.findIndex(([, on]) => on === 'true'));
    if (!r.live || r.waiting) problems.push('그림이 움직임 준비를 못 했다');
    const sprite = await fetch(r.folk.split('#')[0]);
    if (!sprite.ok || !(await sprite.text()).includes(`id="${r.folk.split('#')[1]}"`)) problems.push(`사람 그림 파일이 없다 ${r.folk}`);
    const at = (k) => r.people.filter((_, i) => r.rows[row][i] === k);
    if (at('q').length && at('b').length && Math.max(...at('q')) >= Math.min(...at('b'))) problems.push(`한산한 시간에 사람이 더 많다 ${r.people.join(',')}`);
    if (at('c').some((x) => x > 0)) problems.push('문 닫은 시간에 사람이 서 있다');
    if (told.has(id)) {
      const drawn = r.people.filter((x) => x > 0).length;
      if (drawn !== told.get(id)) problems.push(`예측은 ${told.get(id)}시간인데 사람은 ${drawn}시간에 서 있다`);
      if (!askHours.some((s) => r.note.includes(s))) problems.push('이용 시간을 확인하라는 말이 없다');
    }
    if (!r.people.some((x) => x > 0)) problems.push('서 있는 사람이 없다');
    if (!r.tag || !r.level) problems.push('시각 표시가 비었다');
    if (r.days.length > 1 ? r.buttons.length !== r.days.length || r.buttons.some(([t]) => !t) : r.days[0].length < 7 && !r.only) problems.push('어느 요일인지 안 적혀 있다');
    if (r.answers.length !== 1 || r.answers[0].split('\n').filter(Boolean).length < 4) problems.push(`한산·붐빔 답이 ${r.answers.length}벌`);
    if (r.over > 0) problems.push(`360px 가로 넘침 ${r.over}px`);
    // Arrow key, tap, and the other days.
    await pg.locator('.day input').focus();
    await pg.keyboard.press(r.rows[row].length - 1 > (await pg.locator('.day input').inputValue()) ? 'ArrowRight' : 'ArrowLeft');
    const key = await read();
    if (key.tag === r.tag || key.said === r.said) problems.push('화살표로 시각이 안 바뀐다');
    const size = await pg.locator('.day').boundingBox();
    await pg.touchscreen.tap(size.x + size.width - 6, size.y + size.height / 2);
    await pg.waitForTimeout(60);
    const tap = await read();
    if (!tap.tag.includes(await pg.evaluate(() => JSON.parse(document.querySelector('.day').dataset.day).labels.at(-1)))) problems.push(`오른쪽 끝을 눌렀는데 ${tap.tag}`);
    // Scrolling past with the finger on the picture moves the page, not the hour.
    const cdp = await pg.context().newCDPSession(pg);
    await pg.locator('.day input').focus();
    await pg.keyboard.press('Home');
    await pg.evaluate(() => { const b = document.querySelector('.day').getBoundingClientRect(); scrollTo({ top: scrollY + b.top - innerHeight / 2, behavior: 'instant' }); });
    await pg.waitForTimeout(400);
    const was = await pg.evaluate(() => { const b = document.querySelector('.day').getBoundingClientRect(); return { y: scrollY, hour: document.querySelector('.day input').value, px: b.left + b.width * 0.7, py: b.top + b.height / 2 }; });
    const finger = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: was.px, y: was.py - dy }] });
    await finger('touchStart', 0);
    for (let k = 1; k <= 12; k++) { await finger('touchMove', 15 * k); await pg.waitForTimeout(16); }
    await finger('touchEnd');
    await pg.waitForTimeout(500);
    const past = await pg.evaluate(() => ({ y: scrollY, hour: document.querySelector('.day input').value }));
    if (past.y - was.y < 60) problems.push(`그림 위에서 밀면 화면이 안 내려간다 (${Math.round(past.y - was.y)}px)`);
    if (past.hour !== was.hour) problems.push(`스쳐 내려갔는데 시각이 바뀐다 ${was.hour}→${past.hour}`);
    if (r.buttons.length > 1) {
      const other = (row + 1) % r.buttons.length;
      await pg.locator('[data-crowd-row]').nth(other).click();
      await pg.waitForTimeout(700);
      const next = await read();
      if (next.buttons[other][1] !== 'true' || next.answers.length !== 1) problems.push('요일을 눌러도 답이 안 바뀐다');
      const lv = next.rows[other];
      if ([...lv].some((k, i) => (k === 'c') !== (next.people[i] === 0))) problems.push('다른 요일의 사람 수가 예측과 다르다');
    }
    if (errs.length) problems.push(`오류 ${errs[0].slice(0, 80)}`);
  } catch (e) {
    problems.push(String(e.message).split('\n')[0].slice(0, 90));
  } finally {
    await pg.close();
  }
  return problems;
}

const jobs = [];
Object.entries(shapes).forEach(([shape, ids], s) => {
  if (!ids.length) fails.push(`${shape}: 고를 글이 없다`);
  else ['', '/ko', '/ja', '/es', '/zh'].forEach((l, k) => jobs.push([l, shape, ids[(day * 5 + k + s * 7) % ids.length]]));
});
// Three pages at a time: one after the other they took over two minutes.
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const [l, shape, id] = j;
    const problems = await look(l, shape, id);
    seen++;
    if (problems.length && lag) { console.log(`WARN ${l || '/en'}/posts/${id} (${shape}) — 배포 전: ${problems.join(' · ')}`); continue; }
    console.log(`${problems.length ? '✗' : '✓'} ${l || '/en'}/posts/${id} (${shape})${problems.length ? ` ${problems.join(' · ')}` : ''}`);
    if (problems.length) fails.push(id);
  }
}));
await b.close();
verdict(`\n${fails.length ? `${fails.length}건 문제` : `혼잡 그림 ${seen}쪽 모두 정상`}`, fails.length > 0 || seen < 20);
