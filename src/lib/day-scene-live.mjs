// Moves one drawn day (components/DayScene.astro) in the browser: the label, the sun
// and the people follow the hour under the mouse, a tap or the arrow keys.
//
// The picture and the words beside it are complete without this. Nothing loops, and
// a reader who asked for less motion gets every change at once.

const LEVELS = { q: 'quiet', m: 'mid', b: 'busy', c: 'closed' };
const DOTS = { q: '#4d8a63', m: '#d6a23c', b: '#d1553f', c: '#8a8f98' };
const POP = 'cubic-bezier(.2,.9,.25,1.2)';

/**
 * @param {HTMLElement} root the .day element
 * @param {{words: Record<string, string>, isNow?: (row: number, column: number) => boolean, rise?: boolean}} o
 *   words: quiet/mid/busy/closed, and "now" with its {hour}; rise: the sun comes up
 *   with the people when the picture is first seen
 */
export function mountDay(root, { words, isNow = () => false, rise = false }) {
  let d = JSON.parse(root.dataset.day);
  const n = d.labels.length;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const all = (s) => [...root.querySelectorAll(s)];
  const input = root.querySelector('input');
  const tag = root.querySelector('.day-tag');
  const [tagHour, tagLevel] = tag.children;
  const orb = root.querySelector('.day-orb');
  const hours = all('.day-hours span');
  const folk = all('.day-one').map((el) => ({ el, i: Number(el.dataset.i), j: Number(el.dataset.j) }));
  const people = { c: 0, q: d.people[0], m: d.people[1], b: d.people[2] }; // the same for every place with as many columns
  const stands = (f) => f.j < people[d.rows[row][f.i]];
  const fresh = new Set(); // people who changed clothes since the last pick()
  let row = 0;
  let column = -1;

  const place = (ms) => {
    const x = ((column + 0.5) / n) * root.clientWidth;
    const move = calm.matches || !ms ? 'none' : `transform ${ms}ms cubic-bezier(.2,.8,.2,1)`;
    if (orb) {
      const y = -d.height[column] * orb.clientHeight;
      for (const el of orb.children) {
        el.style.transition = move === 'none' ? 'opacity .25s' : `${move}, opacity .25s`;
        el.style.transform = `translate(${x}px,${y}px)`;
      }
    }
    const w = tag.offsetWidth;
    tag.style.transition = move;
    tag.style.transform = `translateX(${Math.min(root.clientWidth - w - 10, Math.max(10, x - w / 2))}px)`;
  };

  const show = (i, { ms = 0, hop = false } = {}) => {
    if (i === column) return;
    column = i;
    const level = d.rows[row][i];
    const said = isNow(row, i) ? words.now.replace('{hour}', d.labels[i]) : d.labels[i];
    tagHour.textContent = said;
    tagLevel.textContent = words[LEVELS[level]];
    tagLevel.style.setProperty('--level', DOTS[level]);
    hours.forEach((el, k) => el.classList.toggle('on', k === i));
    root.classList.toggle('after-dark', d.night[i] === '1');
    place(ms);
    input.setAttribute('aria-valuetext', `${said}, ${words[LEVELS[level]]}`);
    if (!hop || calm.matches) return;
    folk.filter((f) => f.i === i && stands(f)).forEach((f, k) => f.el.animate(
      [{ translate: '0 0' }, { translate: `0 ${-6 - (k % 3) * 2}px`, offset: 0.4 }, { translate: '0 0' }],
      { duration: 320, delay: k * 24, easing: 'cubic-bezier(.3,.1,.3,1)' },
    ));
  };

  /** Another group of days: people come and go, the hours stay where they are. */
  const pick = (k, first = false) => {
    row = k;
    hours.forEach((el, i) => el.classList.toggle('shut', d.rows[k][i] === 'c'));
    for (const f of folk) {
      const was = !f.el.classList.contains('off') && !fresh.has(f);
      const now = stands(f);
      f.el.classList.toggle('off', !now);
      if (first || was || !now || calm.matches) continue;
      f.el.animate([{ opacity: 0, translate: '0 10px', scale: 0.66 }, { opacity: 1, translate: '0 0', scale: 1 }], { duration: 300, delay: f.i * (fresh.size ? 24 : 14) + f.j * 10, easing: POP, fill: 'backwards' });
    }
    const far = fresh.size > 0;
    fresh.clear();
    column = -1;
    input.value = String(d.start[k]);
    show(d.start[k], { ms: first ? 0 : far ? 700 : 420 });
  };

  /**
   * Another place takes its turn in the same picture (lib/home-day.mjs dayTurns):
   * its sky, its setting, its people. Call pick() next for its forecast.
   */
  const load = (next) => {
    d = { ...d, ...next };
    root.className = root.className.replace(/\bday--(town|green|plain)\b/, `day--${d.set}`);
    all('.day-sky i').forEach((el, i) => { el.style.backgroundColor = d.sky[i]; });
    all('.day-land i').forEach((el, i) => { el.style.backgroundColor = d.land[i]; });
    hours.forEach((el, i) => el.classList.toggle('light', d.light[i] === '1'));
    for (const [what, on] of [['.day-stars b', d.dark], ['.day-windows b', d.night], ['.day-lamps u', d.night]]) {
      for (const el of all(what)) el.classList.toggle('off', on[Number(el.dataset.i)] !== '1');
    }
    folk.forEach((f, k) => {
      const use = f.el.querySelector('use');
      const [file, id] = use.getAttribute('href').split('#');
      if (d.who[k] === '-' || d.who[k] === id) return;
      use.setAttribute('href', `${file}#${d.who[k]}`);
      fresh.add(f);
    });
  };

  const under = (e) => {
    const box = root.getBoundingClientRect();
    return Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * n)));
  };
  input.addEventListener('input', () => show(Number(input.value), { ms: 180, hop: true }));
  // A finger on its way down the page presses the slider first, and the hour jumped to
  // wherever it landed (measured on a phone, 2026-12-26). Once the browser takes the
  // movement for a scroll it cancels the press: the hour from before comes back.
  let before = null;
  input.addEventListener('pointerdown', (e) => { before = e.pointerType === 'mouse' ? null : input.value; });
  input.addEventListener('pointercancel', () => {
    if (before === null) return;
    input.value = before;
    show(Number(before), { ms: 240 });
    before = null;
  });
  // Safari does not move a range to where it is tapped, so the tap is read here.
  root.addEventListener('click', (e) => {
    if (!e.clientX && !e.clientY) return;
    input.value = String(under(e));
    show(under(e), { ms: 180, hop: true });
  });
  root.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) show(under(e), { ms: 240, hop: true }); });
  root.addEventListener('pointerleave', () => show(Number(input.value), { ms: 420 }));
  new ResizeObserver(() => { if (column >= 0) place(0); }).observe(root);

  return { pick, load, start() {
    root.classList.add('live');
    if (column >= 0) place(0);
    if (calm.matches || !('IntersectionObserver' in window)) return;
    // The people walk in once, when the picture first comes into view.
    root.classList.add('waiting');
    const step = Math.min(52, 620 / n);
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((x) => x.isIntersecting)) return;
      io.disconnect();
      root.classList.remove('waiting');
      for (const f of folk) {
        if (f.el.classList.contains('off')) continue;
        f.el.animate([{ opacity: 0, translate: '0 12px', scale: 0.6 }, { opacity: 1, translate: '0 0', scale: 1 }], { duration: 360, delay: 60 + f.i * step + f.j * 18, easing: POP, fill: 'backwards' });
      }
      if (!rise || !orb || d.night[column] === '1') return;
      const path = d.height.slice(0, column + 1).flatMap((h, i) => (d.night[i] === '1' ? [] : [{ transform: `translate(${((i + 0.5) / n) * root.clientWidth}px,${-h * orb.clientHeight}px)` }]));
      if (path.length > 1) orb.children[0].animate(path, { duration: 160 + path.length * step * 1.5, easing: 'cubic-bezier(.35,0,.25,1)' });
    }, { threshold: 0.3 });
    io.observe(root);
  } };
}
