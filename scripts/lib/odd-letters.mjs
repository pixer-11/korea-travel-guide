// A Han letter the language does not write. Chinese and Japanese translations carry two
// kinds of slip nobody could see from the outside (found 2026-12-25, about 270 places in
// 70 guides and 27 stored names): a letter that is almost the right one (雰囲気 with the
// wrong first letter, 槟榔屿 with a broken one), and a letter from the other script (築地
// or 廣場 in a Simplified page, 场内 in a Japanese one).
//
// The measure is the everyday character set of each country: GB2312 (6,763 letters) for
// Simplified Chinese, JIS X 0208 (6,355) for Japanese. A letter outside it is almost
// always a slip, and now and then a real name (飞驒, 紙杻) or a sign quoted in its own
// writing — so this names letters for a second look. It never decides alone.
const decode = (label, a1, a2) => {
  const d = new TextDecoder(label), set = new Set();
  for (let a = a1; a <= a2; a++) for (let b = 0xa1; b <= 0xfe; b++) {
    const c = d.decode(Uint8Array.of(a, b));
    if (/^\p{Script=Han}$/u.test(c)) set.add(c);
  }
  return set;
};
const SETS = {};
const everyday = (lang) => (SETS[lang] ??= lang === 'zh' ? decode('gbk', 0xb0, 0xf7) : decode('euc-jp', 0xb0, 0xf4));

// 々 and 〇 are written everywhere in Japanese; 〇 also in Chinese years.
const ALSO = new Set(['々', '〇', '〆', 'ヶ']);

/**
 * The letters of `text` that are outside the everyday set of `lang` (zh or ja) and are not
 * in `source` either — the English guide quotes some names in their own writing
 * (老地方看飛機觀景台), and those are kept as they are.
 * @returns {{letter: string, around: string}[]} one entry per different letter
 */
export function oddLetters(text, lang, source = '') {
  if (lang !== 'zh' && lang !== 'ja') return [];
  const ok = everyday(lang), t = String(text ?? ''), src = String(source ?? '');
  const seen = new Map();
  for (const m of t.matchAll(/\p{Script=Han}/gu)) {
    const c = m[0];
    if (ok.has(c) || ALSO.has(c) || seen.has(c) || src.includes(c)) continue;
    seen.set(c, { letter: c, around: t.slice(Math.max(0, m.index - 6), m.index + 7).replace(/\s+/g, ' ').trim() });
  }
  return [...seen.values()];
}

// Letters outside the everyday set that are nevertheless how the word or the name is
// written — every one read in its sentence on 2026-12-25 (瞭望塔, 神祇, 潟湖, 炒粿条; 荃湾線,
// 紅磡駅, 九份). NOT here on purpose: a traditional or Japanese form that has a plain
// Simplified one (場, 機, 採, 昇, 喫), a Simplified one that has a Japanese one (湾 is fine,
// 滨, 阁, 钱 are not). Those are right only in a quoted name, so they are asked about.
const KNOWN = {
  zh: new Set('氹瞭祇粿潟峇磡蹚鱲埼焗阇咲鳀祐啰窸窣堺槃倻糬墘杋鯱筊俵枡暻鲗鉾襷棊礑舺魟鰤梿砵鹟璄埗炤鲹邨脷滉㹴畑瀞囃嗞姮䴙䴘俶煐燏廌噁鮨湳簕丼潣楯辻叡吔炆栃旻薙醂瘆柾滘碁箇粄潾鹮崁槙垵'),
  ja: new Set('荃磡鱲卡檔圳氹扒份荑埕硐荔楣閩砵丫炻奶跑埗蚵冼哪吒峴鏞崁脷鑊澖湳莒鄧妮滇凼腩邕艋舺蔣擎澍嶗垻滘煲涇婧墩耦泮欞埤墘峒莜糕厝垵枾噹倻﨑'),
};

/** oddLetters without the ones known to be right: worth one question to the translator. */
export const strangeLetters = (text, lang, source = '') => oddLetters(text, lang, source).filter((o) => !KNOWN[lang]?.has(o.letter));
