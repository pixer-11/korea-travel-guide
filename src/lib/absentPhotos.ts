// A photo that never arrives gives up its place (2026-12-24).
//
// Our own photos come from our own address. A few still come from outside:
// Foursquare, narrow Wikimedia files, the map tiles beside a guide. In mainland
// China, a third of our search readers, some of those hosts are blocked, and a
// block either refuses at once or simply never answers. Either way the reader
// got an empty box. An outside photo that has failed for good, or has not come
// ten seconds after it was scrolled to, folds away; if it arrives later, on a
// slow line, it comes back.
// scripts/live/outside-photos-blocked.mjs plays both kinds of block.
const WAIT_MS = 10_000;
// What disappears together with the photo. Anything else keeps its place and
// its background, without the broken-image mark.
const BOX = '.gallery figure, .article-hero, .exh-photo, .map-facade';

const outside = (img: HTMLImageElement) => {
  try { return new URL(img.currentSrc || img.src, location.href).host !== location.host; } catch { return false; }
};
const late = new WeakSet<HTMLImageElement>();
const absent = (img: HTMLImageElement) => late.has(img) || (img.complete && img.naturalWidth === 0);

function settle(img: HTMLImageElement) {
  const box = img.closest<HTMLElement>(BOX);
  if (!box) { img.style.visibility = absent(img) ? 'hidden' : ''; return; }
  // The map is four tiles: with one missing it is not a map.
  box.style.display = [...box.querySelectorAll('img')].some(absent) ? 'none' : '';
  const set = box.closest<HTMLElement>('.gallery');
  if (set) set.style.display = [...set.querySelectorAll('figure')].every((f) => f.style.display === 'none') ? 'none' : '';
}

const isPhoto = (x: EventTarget | null): x is HTMLImageElement => x instanceof HTMLImageElement;
// Neither load nor error bubbles; both can be caught on the way down.
document.addEventListener('load', (e) => { const img = e.target; if (isPhoto(img) && late.delete(img)) settle(img); }, true);

const watch = new IntersectionObserver((seen) => {
  for (const { isIntersecting, target } of seen) {
    if (!isIntersecting) continue;
    watch.unobserve(target);
    setTimeout(() => { const img = target as HTMLImageElement; if (!img.complete) { late.add(img); settle(img); } }, WAIT_MS);
  }
}, { rootMargin: '300px' });
// The photo's own onerror runs after this one and may ask for its next address, so
// look again once it has. That address can be an outside one nobody is waiting for
// yet: our own copy went missing and the original never answers.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (isPhoto(img)) setTimeout(() => { if (!outside(img)) return; settle(img); if (!img.complete) watch.observe(img); });
}, true);
for (const img of document.images) {
  if (!outside(img)) continue;
  if (absent(img)) settle(img);
  else if (!img.complete) watch.observe(img);
}
