// Miles, feet and acres inside a translation, as kilometres, metres and hectares.
//
// 2026-12-26: about 90 Chinese, 70 Japanese, 70 Korean and 50 Spanish guides gave a
// distance in miles alone (「距市区约三英里」, 「약 3마일 떨어진」), and as many an area in
// acres, on a site whose readers are 63% Chinese and Japanese. The conversion has one
// right answer, so it is a rewrite and no model call, like lib/localize-clock beside
// it. English keeps its own units: the house rule in lib/prose-style asks for metric
// there, with miles in brackets where the signs say miles.
//
// Left alone: a figure that already stands beside its metric one, a name (Seven Mile
// Beach, 17-Mile Drive), "hundreds of acres", and inches, yards and pounds, which here
// are screens, football and burgers.
const D = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const HAN = { 半: 0.5, 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 十二 · 二十 · 两百 · 一百五十 */
const han = (s) => {
  if (s in HAN) return HAN[s];
  const m = /^(?:([一二两三四五六七八九])百)?(?:([二三四五六七八九])?(十))?([一二三四五六七八九])?$/.exec(s);
  return m && (m[1] || m[3]) ? (HAN[m[1]] ?? 0) * 100 + (m[3] ? (HAN[m[2]] ?? 1) * 10 : 0) + (HAN[m[4]] ?? 0) : NaN;
};
const HAN_NUM = '[一二两三四五六七八九]百(?:[二三四五六七八九]?十[一二三四五六七八九]?)?|[二三四五六七八九]?十[一二三四五六七八九]?|[半一二两三四五六七八九]';
const ES = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100, media: 0.5, medio: 0.5, 'un cuarto de': 0.25, 'tres cuartos de': 0.75 };
const KO = { 반: 0.5, 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 };

const NEVER = /(?!)/;
const LANG = {
  zh: {
    num: `${D}|四分之一|四分之三|${HAN_NUM}`, not: '第每几数上点几', word: (s) => (s === '四分之一' ? 0.25 : s === '四分之三' ? 0.75 : han(s)),
    many: '万', plus: '[多余来]', sep: '\\\\?[-–—~〜～至到x×乘]', half: '半(?!径|岛|个|天|小时)',
    units: { 平方英里: 'sqmi', 平方英尺: 'sqft', 英里: 'mile', 英尺: 'foot', 英亩: 'acre' },
    name: '海滩|沙滩|大?桥|大道|风景|公路|湾|溪|大奖赛|的?(?:标准)?球台',
    named: /(?:华丽|壮丽|黄金|奇迹|咖喱|皇家|文化|购物|艺术|[“「『"])$/,
    out: { km: '公里', m: '米', cm: '厘米', ha: '公顷', m2: '平方米', km2: '平方公里' },
    loose: /(?:约|大约|近|将近|大概|差不多|左右)$/, looseAfter: /^(?:左右|上下)/,
    over: /(?:超过|逾)$/, overAfter: /^(?:以上|开外|多)/, under: /(?:不到|不足)$/, underAfter: /^(?:以内|之内)/,
  },
  ja: {
    num: `${D}|(?:4|四)分の(?:1|一)|(?:4|四)分の(?:3|三)|${HAN_NUM}`, not: '第数何千万', word: (s) => (/分の(?:1|一)$/.test(s) ? 0.25 : /分の(?:3|三)$/.test(s) ? 0.75 : han(s)),
    many: '万', plus: '余り?', sep: '\\\\?[-–—~〜～x×]|から', half: '半(?!径|島)',
    units: { 平方マイル: 'sqmi', 平方フィート: 'sqft', マイル: 'mile', フィート: 'foot', エーカー: 'acre' },
    name: '[ァ-ヴー・目]|の?(?:標準|フルサイズ)?(?:テーブル|台)', named: /[「『“"・]$/,
    out: { km: 'km', m: 'メートル', cm: 'センチ', ha: 'ヘクタール', m2: '平方メートル', km2: '平方キロメートル' },
    loose: /(?:約|およそ|ほぼ)$/, looseAfter: /^(?:ほど|くらい|ぐらい|前後|余り|あまり|弱|強)/,
    over: /超$/, overAfter: /^(?:以上|超|を超|を上回|余り|あまり)/, under: NEVER, underAfter: /^(?:以内|未満|足らず|弱)/,
  },
  ko: {
    num: `${D}|4분의 1|4분의 3|[반한두세네]|다섯`, not: '가-힣', word: (s) => (s === '4분의 1' ? 0.25 : s === '4분의 3' ? 0.75 : KO[s]),
    many: ' ?만', plus: ' ?여', sep: '\\\\?[-–—~〜～x×]|에서', half: ' 반(?![가-힣])',
    units: { 제곱마일: 'sqmi', 평방마일: 'sqmi', 제곱피트: 'sqft', 평방피트: 'sqft', 마일: 'mile', 피트: 'foot', 에이커: 'acre' },
    name: ' ?(?:비치|해변|드라이브|브리지|다리(?!로)|스톤|하우스|베이|크리크|(?:표준 )?테이블|당구대)', named: /[“‘"'「]$/,
    out: { km: 'km', m: '미터', cm: 'cm', ha: '헥타르', m2: '제곱미터', km2: '제곱킬로미터' },
    loose: /(?:약|대략|거의|얼추) ?$/, looseAfter: /^ ?(?:정도|쯤|가량|남짓|안팎|내외)/,
    over: NEVER, overAfter: /^(?: ?(?:이상|남짓)|[이가]? ?넘|[을를] ?넘|[을를] ?웃)/, under: NEVER, underAfter: /^ ?(?:이내|미만|[이가도]? ?채 (?:안|되지)|도 안)/,
  },
  es: {
    num: String.raw`\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?|un cuarto de|tres cuartos de|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|quince|veinte|treinta|cuarenta|cincuenta|cien|medi[ao]`,
    not: 'A-Za-zÁ-úñü', word: (s) => ES[s.toLowerCase()],
    many: '(?!)', plus: '(?!)', sep: String.raw`\\?[-–—~x×]| a | o | y | por `, half: ' y medi[ao]',
    units: { 'milla cuadrada': 'sqmi', 'millas cuadradas': 'sqmi', 'pies cuadrados': 'sqft', 'pie cuadrado': 'sqft', millas: 'mile', milla: 'mile', pies: 'foot', acres: 'acre', acre: 'acre' },
    name: '[A-Za-zÁ-úñü]| náutica| escocesa| de oro', named: /[«“"]$/,
    out: { km: 'km', m: 'metros', cm: 'cm', ha: 'hectáreas', m2: 'metros cuadrados', km2: 'km²' },
    loose: /(?:unos|unas|cerca de|casi|aproximadamente|alrededor de|a unos|a unas) $/i, looseAfter: /^ aproximadamente/,
    over: /más de $/i, overAfter: /^ (?:o más|largos)/, under: /menos de $/i, underAfter: NEVER,
  },
};
const FACTOR = { mile: 1.609344, foot: 0.3048, acre: 0.40468564, sqft: 0.09290304, sqmi: 2.58998811 };
const METRIC = String.raw`(?:平方)?(?:公里|千米|米|キロ|メートル)|公顷|厘米|ヘクタール|(?:제곱)?(?:킬로미터|미터)|헥타르|kilómetros|metros|hectáreas|㎡|[kc]?m²?(?![A-Za-z])`;
const BESIDE_AFTER = new RegExp(String.raw`^[^\s（()）,.，。、]{0,4}\s*[（(][^）)\n]{0,16}?(?:${METRIC})`);
const BESIDE_SLASH = new RegExp(String.raw`^\s*[/／=]\s*\d[\d.,]*\s?(?:${METRIC})`);
const BESIDE_BEFORE = new RegExp(String.raw`[\d万만]\s?(?:${METRIC})[^。.!?！？\d]{0,13}$`); // 10公里**：合6.2英里, 5km（約3マイル）

// 码头一英里（Marina Mile）, 「食べまくりの1マイル」: with its English name behind it, or at the end of a quotation.
const NAMED = /^[^\s（()）]{0,3}\s*[（(][^）)\n]*\bMile\b|^[」』”"'»]/;

const RE = Object.fromEntries(Object.entries(LANG).map(([lang, l]) => {
  const units = Object.keys(l.units).join('|');
  const sp = lang === 'es' ? '[ \u00a0-]' : '[ \u00a0]?';
  return [lang, new RegExp(
    String.raw`(?<![\d.,/${l.not}])(${l.num})(${l.many})?(${l.plus})?(?:(\s?)(${l.sep})(\s?)(${l.num})(${l.many})?(${l.plus})?)?(${sp})(${units})(?!${l.name})(${l.half})?`,
    lang === 'es' ? 'gi' : 'g',
  )];
}));

const HALF_RANGE = Object.fromEntries(Object.entries(LANG).map(([lang, l]) => [lang, new RegExp(String.raw`\d\s?(?:${l.sep})\s?$`)]));

const parse = (s, l, lang) => {
  if (!/^[\d.,]+$/.test(s)) return l.word(s); // 三, 4分の1, 반, un cuarto de
  // Spanish pages write 3,000 and 3.000 for three thousand, 2,5 and 2.5 for two and a half.
  if (lang === 'es') return Number(/^\d{1,3}(?:[.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, '') : s.replace(',', '.'));
  return Number(s.replaceAll(',', ''));
};
const sigOf = (v) => String(v).replace('.', '').replace(/^0+|0+$/g, '').length;
/** To steps of `p`; dir < 0 not above the value ("over 200 acres"), dir > 0 not below, give or take 1%. */
function toStep(x, p, dir) {
  const near = Math.round(x / p) * p;
  const n = dir < 0 && near > x * 1.01 ? Math.floor(x / p) * p : dir > 0 && near < x * 0.99 ? Math.ceil(x / p) * p : near;
  return Number(n.toPrecision(12));
}
const toSig = (x, sig, dir) => toStep(x, 10 ** (Math.floor(Math.log10(x)) + 1 - sig), dir);
/** As exact as the source and no more: "about 3 miles" is 5 km, a 3-mile loop 4.8 km, 1,030 feet 314 m. */
function shape(x, sig, { loose, dir }) {
  if (sig < 2 && x >= 50 && x < 100) return toStep(x, 5, dir); // 200 feet is 60 m, not 61
  if (x >= 10) return toSig(x, Math.min(Math.max(2, sig), String(Math.round(x)).length), dir);
  if (!dir && (Math.abs(x - Math.round(x)) < 0.15 || (loose && sig < 2 && x >= 3.5))) return Math.round(x);
  return toSig(x, 2, dir);
}
/** @returns {[number, string]} the figure and its unit's key */
export function toMetric(value, unit, how = {}) {
  // 4,200 feet is the Golden Gate's 1,280 m, "about 1,300 feet" is 400.
  const x = value * FACTOR[unit], sig = sigOf(value) + (value >= 1000 && sigOf(value) > 1 && !how.loose ? 1 : 0);
  if (unit === 'mile') return x < 0.95 ? [Math.max(50, Math.round((x * 1000) / 50) * 50), 'm'] : [shape(x, sig, how), 'km'];
  if (unit === 'foot') return x < 0.95 ? [Math.round(x * 10) * 10, 'cm'] : [shape(x, sig, how), 'm'];
  if (unit === 'acre') return x >= 10000 ? [shape(x / 100, Math.min(sig, 2), how), 'km2'] : x < 0.3 ? [toSig(x * 10000, 2, how.dir), 'm2'] : [shape(x, sig, how), 'ha'];
  return [shape(x, sig, how), unit === 'sqft' ? 'm2' : 'km2'];
}
const print = (n, lang) => {
  if (lang !== 'es') return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
  const [i, f] = String(Math.round(n * 10) / 10).split('.');
  return (i.length > 4 ? i.replace(/\B(?=(\d{3})+$)/g, '.') : i) + (f ? `,${f}` : '');
};

// 마일 ends in a consonant and km in a vowel: 「3마일을」 is 「4.8km를」.
const KO_PARTICLE = [[/^을/, '를'], [/^은(?=[\s,.]|$)/, '는'], [/^과(?=[\s,.]|$)/, '와'], [/^이(?=[\s,.]|$)/, '가'], [/^이나(?=[\s,.]|$)/, '나'], [/^이(?=면|라(?:서)?[\s,.])/, '']];
// millas is feminine and km masculine; acres masculine and hectáreas feminine.
const ES_AFTER = /^(,? (?:[a-zá-úñ]+[ai]d|complet|enter|larg))[ao]s(?![a-zá-úñ])/;
const ES_BEFORE = /(?<![A-Za-zÁ-úñü])(?:(?:un|l|algun|es|est|otr)[ao]s )(?:(?:últim|primer|mism|otr)[ao]s )?$/i;
const PROTECTED = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`|\]\([^)]*\)|https?:\/\/[^\s)）]+|<[^>\n]+>)/g;

function convert(text, lang, names) {
  const l = LANG[lang];
  let out = '', at = 0;
  for (const m of text.matchAll(RE[lang])) {
    const [all, a, manyA, plusA, s1, sep, s2, b, manyB, plusB, gap, unitWord, half] = m;
    const unit = l.units[unitWord.toLowerCase()], end = m.index + all.length;
    const before = text.slice(0, m.index), after = text.slice(end);
    if (BESIDE_AFTER.test(after) || BESIDE_BEFORE.test(before) || BESIDE_SLASH.test(after)) continue;
    if (NAMED.test(after) || l.named.test(before)) continue;
    // The second half of a range whose first half did not match: never convert one side alone.
    if (HALF_RANGE[lang].test(before)) continue;
    // "dos pies" is a pair of feet, "un pie" a footnote, "las 500 Millas" a race.
    if (lang === 'es' && ((unit === 'foot' && !/^\d/.test(a)) || /^M/.test(unitWord))) continue;
    const value = (s, many) => parse(s, l, lang) * (many ? 10000 : 1);
    const v1 = value(a, manyA), v2 = b ? value(b, manyB) + (half ? 0.5 : 0) : null;
    if (!(v1 > 0) || (b && !(v2 > v1))) continue;
    const over = plusA || plusB || l.over.test(before) || l.overAfter.test(after);
    const how = {
      dir: over ? -1 : l.under.test(before) || l.underAfter.test(after) ? 1 : 0,
      loose: Boolean(b) || l.loose.test(before) || l.looseAfter.test(after),
    };
    const [n1, u1] = toMetric(b ? v1 : v1 + (half ? 0.5 : 0), unit, how);
    // "The 8K is just under 5 miles": the race's own name already says it.
    if (u1 === 'km' && new RegExp(String.raw`(?<![\d.,])${n1}\s?k(?![a-z])`, 'i').test(before.slice(-40) + '|' + after.slice(0, 40))) continue;
    const space = lang === 'es' ? ' ' : lang === 'ko' ? '' : gap;
    let put;
    if (b) {
      const [n2, u2] = toMetric(v2, unit, how);
      if (u1 === u2 && n1 === n2) put = `${print(n1, lang)}${space}${l.out[u1]}`;
      else put = `${print(n1, lang)}${u1 === u2 ? '' : space + l.out[u1]}${s1}${sep}${s2}${print(n2, lang)}${plusB ?? ''}${space}${l.out[u2]}`;
    } else put = `${print(n1, lang)}${plusA ?? ''}${space}${l.out[u1]}`;
    // "Ironman 70.3" and "Daytona 500" are named after their miles: the figure stays, with km beside it.
    if (!b && names && new RegExp(String.raw`(?<![\d.])${a.replace(/[.]/g, '\\.')}(?![\d])`).test(names)) {
      const open = lang === 'zh' || lang === 'ja' ? ['（', '）'] : lang === 'es' ? [' (', ')'] : ['(', ')'];
      out += text.slice(at, end) + open[0] + put + open[1]; at = end; continue;
    }
    let head = text.slice(at, m.index), skip = 0;
    if (lang === 'ko' && unit === 'mile') {
      const p = KO_PARTICLE.find(([re]) => re.test(after));
      if (p) { const was = p[0].exec(after)[0]; put += p[1]; skip = was.length; }
    }
    if (lang === 'es') {
      const o = u1 === 'ha' ? 'a' : 'o';
      head = head.replace(ES_BEFORE, (w) => w.replace(/[ao]s /gi, `${o}s `));
      const adjective = ES_AFTER.exec(after);
      if (adjective) { put += `${adjective[1]}${o}s`; skip = adjective[0].length; }
    }
    out += head + put;
    at = end + skip;
  }
  return out + text.slice(at);
}

/**
 * Rewrite miles, feet and acres ("约3英里", "125エーカー", "70피트 높이", "unas 2 millas") for `lang`.
 * `names`: the guide's title, for a figure that belongs to the name.
 */
export function metricUnits(text, lang, names = '') {
  if (!LANG[lang] || typeof text !== 'string') return text;
  return text.split(PROTECTED).map((chunk, i) => (i % 2 ? chunk : convert(chunk, lang, names))).join('');
}
