// Live check (2026-12-26): the redesigned home page says what its data says.
//
// In five languages, on a desk and on a phone:
//   · the drawn day: five places, each tab changes the place, the people, the two
//     answers and the guide the link opens; fewer people at a quiet hour than at a
//     busy one, nobody while the gates are shut; the arrow keys move the hour; the
//     line under it says where the place is; a phone shows more than one name;
//   · this month: two or three picks on show, each with a date that has not passed
//     for the reader, the first one bigger on a desk;
//   · the itineraries: another city under the mouse brings its own map and its own
//     link; the photo pins stand apart and inside the map;
//   · the countries: the eSIM link never covers the number of guides (1024 px did);
//   · the editor's photos arrive; the sign-up form is there (never sent from here);
//   · every link of these sections answers 200, nothing is wider than the screen,
//     no script error.
//
// Run: node scripts/live/home-day.mjs [base]
import { launch, BASE, verdict, deployLag, sticksOut } from './lib.mjs';

const { lag } = await deployLag();
const b = await launch();
const fails = [];
const hrefs = new Set();
let seen = 0;

async function look(lang, width) {
  const errs = [];
  const problems = [];
  const pg = await b.newPage({ viewport: { width, height: width > 600 ? 900 : 780 }, hasTouch: width < 600 });
  pg.on('pageerror', (e) => errs.push(e.message));
  try {
    const res = await pg.goto(`${BASE}${lang === 'en' ? '' : `/${lang}`}/`, { waitUntil: 'load', timeout: 60000 });
    if (res?.status() !== 200) return [`${res?.status()} 응답`];
    const day = pg.locator('[data-dayline]');
    if (!(await day.count())) return ['하루 그림이 없다'];
    await day.locator('.day').scrollIntoViewIfNeeded();
    await pg.waitForTimeout(1300);

    // ── The drawn day.
    const read = () => day.evaluate((box) => {
      const root = box.querySelector('.day');
      const n = box.querySelectorAll('.day-hours span').length;
      return {
        live: root.classList.contains('live') && !root.classList.contains('waiting'),
        people: Array.from({ length: n }, (_, i) => [...root.querySelectorAll(`.day-one[data-i="${i}"]`)].filter((e) => !e.classList.contains('off')).length),
        tag: root.querySelector('.day-tag').innerText.trim(),
        where: box.querySelector('[data-where]').textContent.trim(),
        say: [box.querySelector('[data-quiet]').textContent.trim(), box.querySelector('[data-busy]').textContent.trim()],
        guide: box.querySelector('[data-guide]').getAttribute('href'),
        on: [...box.querySelectorAll('[data-place]')].findIndex((e) => e.getAttribute('aria-pressed') === 'true'),
        row: [...box.querySelectorAll('[data-group]')].findIndex((e) => e.getAttribute('aria-pressed') === 'true'),
        turns: JSON.parse(box.querySelector('[data-turns]').textContent).places.map((p) => ({ rows: p.rows, href: p.href })),
      };
    });
    let was = await read();
    if (!was.live) problems.push('그림이 움직임 준비를 못 했다');
    if (was.turns.length < 4) problems.push(`장소가 ${was.turns.length}곳뿐`);
    // On a phone the days once took the row, and one cut-off name was all there was to press.
    if ((await day.locator('[data-place]').nth(1).evaluate((e) => innerWidth - e.getBoundingClientRect().left)) < 40) problems.push('둘째 장소 이름이 화면 밖에 있다');
    was.turns.forEach((p) => hrefs.add(p.href));
    const people = (r, k) => {
      const row = r.turns[k].rows[Math.max(0, r.row)];
      const at = (c) => r.people.filter((_, i) => row[i] === c);
      if (at('q').length && at('b').length && Math.max(...at('q')) >= Math.min(...at('b'))) problems.push(`${k + 1}번째 장소: 한산한 시간에 사람이 더 많다`);
      if (at('c').some((x) => x > 0)) problems.push(`${k + 1}번째 장소: 문 닫은 시간에 사람이 서 있다`);
      if (!r.people.some((x) => x > 0)) problems.push(`${k + 1}번째 장소: 서 있는 사람이 없다`);
      if (!r.tag || !r.where || r.say.some((x) => !x)) problems.push(`${k + 1}번째 장소: 시각·지역·답 가운데 빈 것이 있다`);
      if (r.guide !== r.turns[k].href) problems.push(`${k + 1}번째 장소: 링크가 다른 글을 연다`);
    };
    people(was, 0);
    for (let k = 1; k < was.turns.length; k++) {
      await day.locator('[data-place]').nth(k).click();
      await pg.waitForTimeout(120);
      const now = await read();
      if (now.on !== k) { problems.push(`${k + 1}번째 장소를 눌러도 안 바뀐다`); continue; }
      if (now.guide === was.guide) problems.push(`${k + 1}번째 장소: 앞 장소의 링크가 남았다`);
      people(now, k);
      was = now;
    }
    if ((await day.locator('[data-group]:visible').count()) > 1) {
      const other = was.row ? 0 : 1;
      await day.locator('[data-group]').nth(other).click();
      await pg.waitForTimeout(120);
      const now = await read();
      if (now.row !== other) problems.push('요일을 눌러도 안 바뀐다'); else people(now, now.on);
    }
    const before = (await read()).tag;
    await day.locator('input[type="range"]').focus();
    await pg.keyboard.press('ArrowLeft');
    await pg.keyboard.press('ArrowLeft');
    await pg.keyboard.press('ArrowRight');
    if ((await read()).tag === before && !(await day.locator('input[type="range"]').evaluate((e) => Number(e.value) <= 1))) problems.push('화살표로 시각이 안 바뀐다');

    // ── This month, the itineraries, the countries, the photos.
    const rest = await pg.evaluate(() => {
      const vis = (e) => !!e && e.checkVisibility();
      const box = (e) => e.getBoundingClientRect();
      const picks = [...document.querySelectorAll('[data-monthly] .story')].filter(vis);
      const today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10); // a day's grace for the time zones
      const pins = [...document.querySelectorAll('.rt:not(.off) .rt-pin')].map(box);
      const frame = document.querySelector('.rt-frame') && box(document.querySelector('.rt-frame'));
      const covered = [...document.querySelectorAll('.hv3-c')].filter((c) => {
        const pill = c.querySelector('.hv3-c-esim');
        const small = c.querySelector('small');
        if (!vis(pill) || !small) return false;
        const r = document.createRange(); r.selectNodeContents(small);
        const a = r.getBoundingClientRect(), q = box(pill);
        return a.right > q.left + 1 && a.bottom > q.top && q.bottom > a.top;
      }).map((c) => c.textContent.trim().slice(0, 24));
      return {
        monthly: !!document.querySelector('[data-monthly]'),
        picks: picks.map((p) => ({ at: p.dataset.at, end: p.dataset.evEnd ?? '', date: p.querySelector('.leaf b')?.textContent.trim() ?? '', w: box(p.querySelector('.story-pic')).width, href: p.getAttribute('href') })),
        late: picks.filter((p) => p.dataset.evEnd && p.dataset.evEnd < today).length,
        rows: document.querySelectorAll('.itin-row').length,
        apart: pins.length < 2 ? 99 : Math.min(...pins.flatMap((a, i) => pins.slice(i + 1).map((c) => Math.hypot(a.x - c.x, a.y - c.y) / a.width))),
        outside: frame ? pins.filter((p) => p.left < frame.left || p.right > frame.right || p.top < frame.top || p.bottom > frame.bottom).length : 0,
        covered,
        form: !!document.querySelector('.newsletter-band form input[type="email"]'),
        over: document.documentElement.scrollWidth - innerWidth,
        links: [...document.querySelectorAll('[data-dayline] a, [data-monthly] a, .sec-tools a, .sec-trust a, .sec-ess a, .sec-spot a')].map((a) => a.getAttribute('href')).filter((h) => h?.startsWith('/')),
      };
    });
    rest.links.forEach((h) => hrefs.add(h.split('#')[0]));
    if (rest.monthly) {
      if (rest.picks.length < 2 || rest.picks.length > 3) problems.push(`이번 달 추천이 ${rest.picks.length}개`);
      if (rest.late) problems.push(`끝난 행사 ${rest.late}개가 이번 달에 남아 있다`);
      if (rest.picks.some((p) => !p.date)) problems.push('이번 달 추천에 날짜가 없다');
      if (width >= 900 && rest.picks.length === 3 && !(rest.picks[0].at === '0' && rest.picks[0].w > 1.5 * rest.picks[1].w)) problems.push('이번 달 첫 추천이 크게 안 나온다');
    }
    if (rest.rows < 3) problems.push(`일정이 ${rest.rows}줄`);
    if (rest.apart < 1) problems.push('지도 위 사진 핀이 서로 겹친다');
    if (rest.outside) problems.push(`지도 밖으로 나간 핀 ${rest.outside}개`);
    if (rest.covered.length) problems.push(`eSIM 단추가 가이드 수를 덮는다: ${rest.covered.slice(0, 2).join(' / ')}`);
    if (!rest.form) problems.push('구독 칸이 없다');
    if (rest.over > 0) problems.push(`가로 넘침 ${rest.over}px: ${await sticksOut(pg)}`);
    if (width >= 900 && (await pg.locator('.itin-row[data-it]').count()) > 1) {
      const map = () => pg.evaluate(() => [document.querySelector('[data-rt-link]').getAttribute('href'), document.querySelector('.rt:not(.off) .rt-base').getAttribute('src'), document.querySelector('[data-rt-say]').textContent]);
      const one = await map();
      await pg.locator('.itin-row[data-it]').nth(1).hover();
      await pg.waitForTimeout(400);
      const two = await map();
      if (one.some((x, i) => x === two[i])) problems.push('다른 도시를 가리켜도 지도가 안 바뀐다');
      const file = await fetch(new URL(two[1], `${BASE}/`));
      if (!file.ok) problems.push(`지도 그림이 없다 ${two[1]}`);
    }
    await pg.locator('.ed-row').scrollIntoViewIfNeeded().catch(() => problems.push('에디터 사진 줄이 없다'));
    await pg.waitForFunction(() => [...document.querySelectorAll('.ed-row img')].filter((i) => i.getBoundingClientRect().left < innerWidth).every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 12000 }).catch(() => problems.push('에디터 사진이 안 뜬다'));
    if (errs.length) problems.push(`오류 ${errs[0].slice(0, 80)}`);
  } catch (e) {
    problems.push(String(e.message).split('\n')[0].slice(0, 100));
  } finally {
    await pg.close();
  }
  return problems;
}

const jobs = ['en', 'ko', 'ja', 'es', 'zh'].flatMap((l, k) => [[l, k % 2 ? 1280 : 1024], [l, k % 2 ? 390 : 360]]);
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const problems = await look(...j);
    seen++;
    if (problems.length && lag) { console.log(`WARN ${j.join(' ')}px — 배포 전: ${problems.join(' · ')}`); continue; }
    console.log(`${problems.length ? '✗' : '✓'} ${j.join(' ')}px${problems.length ? ` ${problems.join(' · ')}` : ''}`);
    if (problems.length) fails.push(j.join(' '));
  }
}));
await b.close();

const dead = [];
const list = [...hrefs];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let h = list.shift(); h; h = list.shift()) {
    const r = await fetch(BASE + h, { redirect: 'manual' });
    await r.body?.cancel().catch(() => {});
    if (r.status !== 200) dead.push(`${r.status} ${h}`);
  }
}));
if (dead.length) { console.log(`${lag ? 'WARN' : '✗'} 200이 아닌 링크 ${dead.length}개: ${dead.slice(0, 6).join(', ')}`); if (!lag) fails.push('links'); }
verdict(`\n${fails.length ? `${fails.length}건 문제` : `새 홈 ${seen}화면 · 링크 ${hrefs.size}개 모두 정상`}`, fails.length > 0 || seen < 10);
