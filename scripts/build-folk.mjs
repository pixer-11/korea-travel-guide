// Draws the people who stand in the "When is it quiet?" picture (2026-12-26) and
// writes them to src/assets/folk.svg, one <symbol> each. Run it after changing a
// figure; src/lib/day-scene.test.mjs fails while the file and this code disagree.
//
//   node scripts/build-folk.mjs
//
// Drawn by hand from flat shapes: feet at (0,0), an adult about 112 tall, facing
// right. Lines end round, faces stay empty, and hair, posture and what somebody
// carries tell them apart. Which of them may stand where is in src/lib/day-scene.mjs.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const C = {
  coral: '#df6a4f', gold: '#e2a93f', teal: '#2f7f80', navy: '#27405f', cream: '#f4e6c9', brick: '#a9402f',
  sage: '#86a783', rose: '#e6a08f', sky: '#8fc0c9', plum: '#6d4460', ochre: '#c07a2c', ink: '#2b2320', olive: '#77803f',
};
const SK = ['#f2cba9', '#dba57b', '#ae7049', '#7b4b31'];
const HA = { black: '#2a211d', brown: '#5d3b26', chestnut: '#8b5531', blond: '#d3a75c', grey: '#cfc8ba', red: '#a64f2b' };

const legs = (c, shoe, spread = 7) => `<path d="M${-spread},-46L${-spread - 1},-5M${spread},-46L${spread + 1},-5" stroke="${c}" stroke-width="12" stroke-linecap="round" fill="none"/><path d="M${-spread - 3},-3h8M${spread - 1},-3h9" stroke="${shoe}" stroke-width="6.4" stroke-linecap="round"/>`;
const bare = (skin, shoe, spread = 6) => `<path d="M${-spread},-30L${-spread},-6M${spread},-30L${spread + 1},-6" stroke="${skin}" stroke-width="7.5" stroke-linecap="round" fill="none"/><path d="M${-spread - 1},-3h7M${spread},-3h8" stroke="${shoe}" stroke-width="6" stroke-linecap="round"/>`;
const TORSO = {
  tee: 'M-15,-43C-18,-62 -18,-78 -11,-84Q0,-90 11,-84C18,-78 18,-62 15,-43Q0,-37 -15,-43Z',
  coat: 'M-19,-25C-20,-56 -19,-79 -11,-85Q0,-91 11,-85C19,-79 20,-56 19,-25Q0,-18 -19,-25Z',
  dress: 'M-22,-22C-15,-46 -16,-78 -9,-84Q0,-89 9,-84C16,-78 15,-46 22,-22Q0,-13 -22,-22Z',
  puff: 'M-19,-41C-24,-50 -24,-60 -20,-64C-22,-72 -19,-82 -11,-86Q0,-91 11,-86C19,-82 22,-72 20,-64C24,-60 24,-50 19,-41Q0,-35 -19,-41Z',
};
const torso = (k, c) => `<path d="${TORSO[k]}" fill="${c}"/>`;
const head = (s) => `<rect x="-4.5" y="-94" width="9" height="12" rx="4" fill="${s}"/><circle cx="1" cy="-103" r="13" fill="${s}"/>`;
const hair = {
  short: (c) => `<path d="M14,-107C15,-119 -3,-123 -11,-114C-17,-107 -14,-96 -10,-93C-9,-99 -8,-103 -3,-106C3,-108 9,-107 14,-107Z" fill="${c}"/>`,
  bob: (c) => `<path d="M15,-106C16,-121 -5,-124 -13,-114C-19,-105 -18,-93 -15,-88C-9,-84 -3,-87 -3,-92C-5,-99 -3,-105 3,-107C8,-108 11,-107 15,-106Z" fill="${c}"/>`,
  long: (c) => `<path d="M15,-106C16,-121 -5,-124 -13,-114C-20,-104 -19,-80 -17,-68C-11,-64 -4,-68 -3,-74C-4,-90 -5,-101 1,-106C7,-108 11,-107 15,-106Z" fill="${c}"/>`,
  bun: (c) => `<circle cx="-11" cy="-119" r="6.4" fill="${c}"/><path d="M14,-107C15,-120 -4,-123 -12,-113C-17,-106 -14,-97 -10,-94C-9,-100 -7,-104 -2,-107C4,-109 9,-108 14,-107Z" fill="${c}"/>`,
  curly: (c) => `<g fill="${c}"><circle cx="-9" cy="-112" r="8.5"/><circle cx="0" cy="-118" r="8.5"/><circle cx="9" cy="-114" r="7.5"/><circle cx="-13" cy="-103" r="7.5"/><circle cx="-11" cy="-95" r="6"/></g>`,
  bald: (c) => `<path d="M12,-101C13,-92 6,-88 0,-89C-5,-90 -8,-94 -9,-98C-3,-95 5,-95 12,-101Z" fill="${c}"/>`,
};
const hat = {
  sun: (c, b) => `<path d="M-12,-109C-12,-126 13,-126 13,-109Z" fill="${c}"/><path d="M-12,-110.5C-5,-108.5 6,-108.5 13,-110.5" stroke="${b}" stroke-width="4" fill="none"/><ellipse cx="1" cy="-108" rx="24" ry="4.6" fill="${c}"/>`,
  cap: (c) => `<path d="M-13.5,-105C-14,-124 14.5,-124 14.5,-107C19,-107.5 25,-106.5 26,-104C24,-102.4 18,-103 13,-103.6C4,-104.6 -5,-104.6 -13.5,-105Z" fill="${c}"/>`,
  beanie: (c, b) => `<circle cx="0" cy="-124" r="4.6" fill="${b}"/><path d="M-13,-106C-14,-124 15,-124 15,-107Z" fill="${c}"/><path d="M-13,-106.5C-4,-104.5 7,-104.5 15,-107" stroke="${b}" stroke-width="5.4" stroke-linecap="round" fill="none"/>`,
};
const arm = {
  down: (c, s) => `<path d="M2,-76C5,-66 5,-58 3,-49" stroke="${c}" stroke-width="9.5" stroke-linecap="round" fill="none"/><circle cx="2.5" cy="-44" r="4.4" fill="${s}"/>`,
  phone: (c, s) => `<path d="M0,-75C3,-64 8,-59 17,-66" stroke="${c}" stroke-width="9.5" stroke-linecap="round" fill="none"/><circle cx="20" cy="-69" r="4.4" fill="${s}"/><rect x="18.5" y="-81" width="6.4" height="12" rx="1.8" fill="${C.ink}" transform="rotate(14 21 -75)"/>`,
  strap: (c, s) => `<path d="M0,-75C5,-68 10,-69 9,-77" stroke="${c}" stroke-width="9" stroke-linecap="round" fill="none"/><circle cx="8.5" cy="-79" r="4.2" fill="${s}"/>`,
  photo: (c, s) => `<path d="M2,-77C10,-73 16,-80 17,-92" stroke="${c}" stroke-width="9" stroke-linecap="round" fill="none"/><circle cx="17.5" cy="-96" r="4.2" fill="${s}"/><rect x="13" y="-107" width="14" height="9.5" rx="2.4" fill="${C.ink}"/>`,
  back: (c, s) => `<path d="M-4,-76C-9,-66 -13,-58 -20,-51" stroke="${c}" stroke-width="9.5" stroke-linecap="round" fill="none"/><circle cx="-22.5" cy="-48" r="4.4" fill="${s}"/>`,
  up: (c, s) => `<path d="M4,-77C12,-82 17,-92 19,-103" stroke="${c}" stroke-width="9" stroke-linecap="round" fill="none"/><circle cx="19.6" cy="-107" r="4.3" fill="${s}"/>`,
  map: (c, s) => `<path d="M0,-75C4,-63 9,-60 16,-63" stroke="${c}" stroke-width="9.5" stroke-linecap="round" fill="none"/><path d="M9,-76l8,-3 8,3 8,-3v15l-8,3 -8,-3 -8,3Z" fill="${C.cream}"/><path d="M17,-79v15M25,-76v15" stroke="${C.coral}" stroke-width="1.5"/><circle cx="18" cy="-61" r="4.2" fill="${s}"/>`,
};
const pack = (c, d) => `<rect x="-30" y="-84" width="19" height="36" rx="8" fill="${c}"/><rect x="-28" y="-65" width="12" height="13" rx="4" fill="${d}"/>`;
const strap = (c) => `<path d="M-7,-86C-9,-74 -8,-64 -11,-55" stroke="${c}" stroke-width="4.4" fill="none" stroke-linecap="round"/>`;
const suitcase = (c, d) => `<path d="M-24,-48L-30,-36" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/><rect x="-42" y="-38" width="24" height="33" rx="5.5" fill="${c}"/><path d="M-36,-33v23M-24,-33v23" stroke="${d}" stroke-width="2.4" stroke-linecap="round"/><circle cx="-37" cy="-3" r="2.8" fill="${C.ink}"/><circle cx="-23" cy="-3" r="2.8" fill="${C.ink}"/>`;
const tote = (c) => `<path d="M-2,-60C-1,-52 7,-52 8,-60" stroke="${c}" stroke-width="2.6" fill="none"/><path d="M-9,-51h25l-3,24h-19Z" fill="${c}"/>`;
const parasol = (c, d) => `<path d="M19,-104L15,-138" stroke="${C.ink}" stroke-width="2.6" stroke-linecap="round"/><path d="M-20,-128C-16,-156 40,-160 49,-133Q41,-139 33,-133Q24,-138 15,-131Q6,-136 -3,-129Q-12,-134 -20,-128Z" fill="${c}"/><path d="M13,-151C4,-146 -2,-138 -3,-129Q6,-136 15,-131C15,-139 15,-146 13,-151Z" fill="${d}"/>`;
const camera = () => `<path d="M-6,-85L9,-65" stroke="${C.ink}" stroke-width="2.4"/><rect x="3" y="-68" width="15" height="10" rx="2.6" fill="${C.ink}"/><circle cx="11" cy="-63" r="3" fill="${C.sky}"/>`;
const scarf = (c) => `<path d="M-9,-88C-3,-83 6,-83 11,-88" stroke="${c}" stroke-width="7" stroke-linecap="round" fill="none"/><path d="M-6,-86C-10,-78 -10,-72 -9,-66" stroke="${c}" stroke-width="6.4" stroke-linecap="round" fill="none"/>`;

export const FOLK = {
  a: pack(C.gold, C.ochre) + legs(C.navy, C.ink) + torso('tee', C.coral) + strap(C.ochre) + head(SK[0]) + hair.short(HA.black) + arm.phone(C.brick, SK[0]),
  b: bare(SK[1], C.brick) + torso('dress', C.teal) + head(SK[1]) + hair.long(HA.brown) + hat.sun(C.cream, C.coral) + arm.down('#256a6b', SK[1]) ,
  c: legs('#51453d', C.ink) + torso('coat', C.gold) + head(SK[2]) + hair.curly(HA.black) + arm.map('#c98f2c', SK[2]),
  d: suitcase(C.teal, '#256a6b') + legs(C.ink, C.brick) + torso('coat', C.cream) + scarf(C.coral) + head(SK[0]) + hair.bob(HA.chestnut) + arm.back('#dccaa4', SK[0]),
  e: legs(C.sage, C.cream) + torso('tee', C.navy) + head(SK[3]) + `<path d="M-12,-106C-14,-98 -12,-94 -9,-92C-9,-97 -8,-101 -5,-105Z" fill="${HA.black}"/>` + hat.cap(C.gold) + arm.photo('#1d3149', SK[3]),
  f: legs(C.navy, C.ink) + torso('puff', C.brick) + head(SK[1]) + hair.short(HA.black) + hat.beanie(C.teal, C.cream) + arm.down('#8c3325', SK[1]),
  g: bare(SK[2], C.gold) + torso('dress', C.rose) + head(SK[2]) + hair.bun(HA.black) + arm.up('#d48a78', SK[2]) + parasol(C.cream, C.rose),
  h: legs('#8a7c62', C.brick) + torso('tee', C.sage) + camera() + head(SK[0]) + hair.bald(HA.grey) + `<path d="M-11,-108C-13,-101 -12,-97 -9,-95" stroke="${HA.grey}" stroke-width="5" stroke-linecap="round" fill="none"/>` + arm.down('#6f926d', SK[0]),
  i: pack(C.navy, C.teal) + legs(C.olive, C.ink) + torso('tee', C.cream) + strap(C.navy) + head(SK[1]) + hair.long(HA.black) + arm.strap('#dccaa4', SK[1]),
  j: legs(C.plum, C.ink) + torso('coat', C.sky) + head(SK[0]) + hair.bob(HA.grey) + arm.down('#74a7b1', SK[0]) + tote(C.brick),
  k: legs(C.ink, C.cream) + torso('puff', C.olive) + head(SK[2]) + hair.short(HA.brown) + arm.phone('#626a32', SK[2]),
  l: legs(C.brick, C.ink) + torso('coat', C.plum) + head(SK[1]) + `<path d="M14,-108C14,-122 -5,-124 -13,-114C-19,-104 -17,-90 -12,-84C-2,-79 9,-80 14,-86C8,-88 5,-92 5,-98C5,-104 8,-108 14,-108Z" fill="${C.gold}"/>` + arm.down('#573549', SK[1]),
  m: legs(C.teal, C.ink) + torso('tee', C.ochre) + head(SK[3]) + hair.curly(HA.black) + arm.strap('#a06321', SK[3]),
  n: bare(SK[0], C.navy) + torso('dress', C.coral) + head(SK[0]) + hair.bob(HA.red) + arm.photo('#c4563d', SK[0]),
};
FOLK.r = legs(C.ink, C.brick) + torso('coat', C.navy) + scarf(C.gold) + head(SK[0]) + hair.short(HA.black) + arm.phone('#1d3149', SK[0]);
FOLK.s = legs(C.teal, C.ink) + torso('puff', C.cream) + head(SK[1]) + hair.long(HA.black) + arm.strap('#dccaa4', SK[1]) + tote(C.coral);
FOLK.t = legs(C.brick, C.ink) + torso('coat', C.ochre) + scarf(C.cream) + head(SK[3]) + hair.short(HA.black) + hat.beanie(C.navy, C.gold) + arm.down('#a06321', SK[3]);
FOLK.u = legs(C.navy, C.ink) + torso('coat', C.sage) + head(SK[0]) + hair.bob(HA.brown) + hat.beanie(C.coral, C.cream) + arm.photo('#6f926d', SK[0]);
// Umbrellas come out only in months when it rains often.
const brolly = (c, d) => `<path d="M9,-79L6,-140" stroke="${C.ink}" stroke-width="2.6" stroke-linecap="round"/><path d="M-32,-126C-30,-158 42,-158 44,-126Q35,-131 26,-126Q16,-131 6,-126Q-4,-131 -14,-126Q-23,-131 -32,-126Z" fill="${c}"/><path d="M6,-150C-6,-146 -13,-137 -14,-126Q-4,-131 6,-126Q16,-131 26,-126C25,-137 18,-146 6,-150Z" fill="${d}"/>`;
FOLK.v = legs(C.navy, C.brick) + torso('coat', C.gold) + head(SK[1]) + hair.bob(HA.black) + arm.strap('#c98f2c', SK[1]) + brolly(C.navy, '#365478');
FOLK.w = legs(C.ink, C.ink) + torso('coat', C.teal) + head(SK[0]) + hair.short(HA.brown) + arm.strap('#256a6b', SK[0]) + brolly(C.coral, C.cream);
// The hot rainy season: summer clothes under an umbrella.
FOLK.A = bare(SK[1], C.brick) + torso('dress', C.coral) + head(SK[1]) + hair.long(HA.black) + arm.strap('#c4563d', SK[1]) + brolly(C.gold, C.cream);
FOLK.B = legs(C.olive, C.ink) + torso('tee', C.cream) + head(SK[2]) + hair.short(HA.black) + arm.strap('#dccaa4', SK[2]) + brolly(C.teal, '#4b9696');
FOLK.D = bare(SK[0], C.ink) + torso('dress', C.navy) + head(SK[0]) + hair.bob(HA.chestnut) + arm.strap('#1d3149', SK[0]) + brolly(C.rose, C.cream);
FOLK.E = legs('#8a7c62', C.brick) + torso('tee', C.brick) + head(SK[3]) + hair.curly(HA.black) + arm.strap('#8c3325', SK[3]) + brolly(C.sky, C.cream);
FOLK.F = pack(C.gold, C.ochre) + legs(C.navy, C.cream) + torso('tee', C.sage) + strap(C.ochre) + head(SK[0]) + hair.bun(HA.brown) + arm.strap('#6f926d', SK[0]) + brolly(C.plum, '#87597a');
FOLK.G = legs(C.plum, C.ink) + torso('coat', C.cream) + head(SK[2]) + hair.bun(HA.black) + arm.strap('#dccaa4', SK[2]) + brolly(C.gold, C.ochre);
const kid = (inner) => `<g transform="scale(.62)">${inner}</g>`;
FOLK.o = kid(bare(SK[1], C.coral) + torso('tee', C.gold) + bare(SK[1], C.coral) + `<g transform="translate(0,-86) scale(1.22) translate(0,90)">${head(SK[1])}${hair.short(HA.black)}</g>` + arm.up('#c98f2c', SK[1]) + `<path d="M20,-108C24,-130 18,-146 24,-164" stroke="${C.ink}" stroke-width="1.8" fill="none"/><path d="M8,-184C8,-202 40,-202 40,-184C40,-172 28,-166 24,-163C20,-166 8,-172 8,-184Z" fill="${C.coral}"/>`);
FOLK.p = kid(legs(C.navy, C.brick) + torso('puff', C.sky) + `<g transform="translate(0,-86) scale(1.22) translate(0,90)">${head(SK[0])}${hat.beanie(C.coral, C.cream)}</g>` + arm.down('#74a7b1', SK[0]));
FOLK.q = kid(bare(SK[2], C.cream) + torso('dress', C.teal) + `<g transform="translate(0,-86) scale(1.22) translate(0,90)">${head(SK[2])}${hair.bun(HA.black)}</g>` + arm.strap('#256a6b', SK[2]));
FOLK.y = kid(legs(C.brick, C.navy) + torso('coat', C.gold) + `<g transform="translate(0,-86) scale(1.22) translate(0,90)"><path d="M-14,-90C-19,-104 -13,-120 1,-120C14,-120 18,-108 15,-96L6,-91Z" fill="#c98f2c"/><circle cx="4" cy="-104" r="10.5" fill="${SK[1]}"/></g>` + arm.up('#c98f2c', SK[1]));

const SHADOW = '<ellipse cy="1" rx="19" ry="3.4" fill="#1d2b3a" opacity=".2"/>';
export const folkSvg = () => `<svg xmlns="http://www.w3.org/2000/svg">${Object.entries(FOLK).map(([id, art]) => `<symbol id="${id}" viewBox="-60 -170 120 176" overflow="visible">${SHADOW}${art}</symbol>`).join('')}</svg>\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = fileURLToPath(new URL('../src/assets/folk.svg', import.meta.url));
  writeFileSync(out, folkSvg());
  console.log(`${Object.keys(FOLK).length} figures → ${out}`);
}
