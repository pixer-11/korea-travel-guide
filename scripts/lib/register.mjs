// How each language speaks to the reader, for every script that translates into it.
//
// This rule lived inside translate-posts.mjs alone. The other seven translators
// asked for "natural, fluent Korean" and got whichever register the model felt like:
// on 2026-12-25 half the Korean city intros (1,106 of 2,193 fields) and a third of the
// Japanese ones (686) were in the plain style of a school report (한다 / である) on a
// page that speaks politely, some switching halfway through a paragraph; so were 28
// Korean and 18 Japanese eSIM fields and two thirds of the Japanese guide to Japan.
//
// A prompt must never show the model a script other than the one it is writing in
// (93 Chinese rewrites came back in Korean, 2026-08-15), so only ever inject the one
// language that is asked for: registerRule(langName).
export const REGISTER = {
  Korean: 'Use the polite 합니다체 throughout (formal-polite endings — never plain 한다체).',
  Japanese: 'Use です・ます体 throughout (never plain form).',
  // The punctuation clause is not a style note — it is the tap for a leak that
  // cost real money. On 2026-08-16, 506 of 1,007 live Chinese pages carried
  // half-width marks between Han characters (中文,然后 instead of 中文，然后),
  // 24,002 of them. A repair script cleaned that up, but a repair script run
  // nightly against a generator that keeps producing the defect is a bill that
  // never ends. This sentence is what makes the repair converge to zero.
  'Simplified Chinese': 'Use natural written Simplified Chinese as a mainland travel magazine would — 简体中文, never Traditional characters, never any other language. Punctuation MUST be full-width: use ，。：；！？（） between Chinese characters, never the half-width , . : ; ! ? ( ). Half-width marks stay only inside Latin text and numbers (2,109 / River Valley Road, Singapore).',
  Spanish: 'Use neutral, polished written Spanish (usted-neutral, no regional slang).',
};

/** The one line a translation prompt carries. */
export const registerRule = (langName) => `Register: ${REGISTER[langName] ?? `natural written ${langName}`}`;

const CLOSE = `["'”’」』）)*]*`;
const outside = (s) => s.replace(/\([^()]*\)|（[^（）]*）/g, '');
const KO_PLAIN = new RegExp(`(?<!니)다${CLOSE}$`, 'u');
const KO_POLITE = new RegExp(`(?:니다|세요|십시오|니까|까요)${CLOSE}[.!?]?${CLOSE}$`, 'u');
// 바다, 의자 are nouns, and a label ends on one: "공항에서 바다".
const KO_NOUN = /(?:^|[\s가-힣])(?:바다|판다|소다|람바다|그라나다|캐나다|르완다|우간다)["'”’]?$/u;
const JA_POLITE = new RegExp(`(?:です|ます|でした|ました|ません|ましょう|でしょう|ください|下さい|ませ|ですか|ますか|ですね|ますね|ですよ|ますよ)${CLOSE}[。！？!?]?${CLOSE}$`, 'u');
// Dictionary, past and negative forms, adjectives, だ・である. A line that ends on a noun
// (もてなし, 到着, おすすめ) is how a caption is written, and stays.
const JA_ADJ = '(?:な|た|し|よ|良|い|高|低|多|近|遠|早|速|遅|長|短|広|狭|安|強|弱|深|浅|やす|にく|づら|ほし|欲し|古|大き|小さ|暑|寒|熱|温か|暖か|明る|暗|若|軽|重|濃|薄|厚|堅|固|面白|無)い';
const JA_PLAIN = new RegExp(`(?:だ|である|だろう|だった|[うくぐすつぬぶむる]|[っいんしきけげえめせてべねれ]た|んだ|${JA_ADJ})${CLOSE}[。！？!?]?${CLOSE}$`, 'u');

/** The sentences of a plain text (no Markdown) that end in the plain style. Korean and Japanese only. */
export function rudeSentences(text, lang) {
  if (lang === 'ko') {
    return outside(String(text)).split(/(?<=[.!?]["'”’]?)\s+/).map((x) => x.trim()).filter(Boolean).filter((x) => {
      const bare = x.replace(/[.!?]["'”’]?$/, '');
      return !KO_POLITE.test(x) && KO_PLAIN.test(bare) && !KO_NOUN.test(bare);
    });
  }
  if (lang === 'ja') {
    return outside(String(text)).split(/(?<=[。！？])(?![」』）)])/).map((x) => x.trim()).filter(Boolean)
      .filter((x) => !JA_POLITE.test(x) && JA_PLAIN.test(x));
  }
  return [];
}

/** A Markdown body's prose, line by line, without headings, tables, labels or link addresses. */
function proseLines(markdown) {
  return String(markdown).replace(/\r\n/g, '\n').split('\n')
    .filter((l) => l.trim() && !/^\s*(?:#|\||>|!\[|```)/.test(l))
    .map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, ''))
    .filter((l) => /[。.!?！？]/.test(l)); // a bullet without a full stop is a label
}

/** The plain-style sentences of a Markdown text themselves, so a retry can name them. */
export function plainSentences(markdown, lang) {
  return proseLines(markdown).flatMap((l) => rudeSentences(l, lang));
}

/** { plain, total, share } of a Markdown body, for Korean and Japanese; zeros for the rest. */
export function plainShare(markdown, lang) {
  let plain = 0, total = 0;
  if (lang === 'ko' || lang === 'ja') {
    for (const l of proseLines(markdown)) {
      total += outside(l).split(lang === 'ko' ? /(?<=[.!?]["'”’]?)\s+/ : /(?<=[。！？])(?![」』）)])/).filter((x) => x.trim()).length;
      plain += rudeSentences(l, lang).length;
    }
  }
  return { plain, total, share: total ? plain / total : 0 };
}

/**
 * Why a finished translation may not be stored for its tone, or null. A stray plain
 * sentence is a quotation or a label; a guide that speaks that way is not.
 */
export function wrongRegister(markdown, lang) {
  const { plain, total, share } = plainShare(markdown, lang);
  return plain >= 3 && share > 0.1 ? `plain style in ${plain} of ${total} sentences` : null;
}
