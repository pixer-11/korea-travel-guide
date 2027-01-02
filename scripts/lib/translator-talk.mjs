// The translator talking to itself inside the translation. Six live guides carried it
// (found 2026-12-25): 「建于1956年？不，应为…」, a member's name corrected in brackets,
// "이곳(원문은 …)". The page then prints the wrong version, the doubt and the right one.
// audit-translations knew only whole-reply chatter, and only in the first paragraph.
//
// Each pattern is a phrase no guide needs. What it must let through, all live and right:
// a title (《对不起，我爱你》), a place (Altar del Perdón), an editor's own note for the
// reader (（注：水烟…）), "아니, 정말" in a quoted question.
const TALK = {
  zh: [
    /[？?…—][^\S\n]*不[，,][^\S\n]*(?:应为|应该是|是|实际|准确|正确)/u,
    /[（(][^\S\n]*原文(?:为|是|如此|有误|写作|误)/u,
    /此处保留原[名文]/u,
    /[（(][^\S\n]*译(?:者)?注|译者注[：:]/u,
    /[（(][^\S\n]*(?:更正|订正|勘误)[：:]/u,
    // 「裕廊东（应为“友诺士”，Eunos）地铁站」, 「紧邻涯月（应为龙头岩，见下）——译注：…」 (live until 2027-01-02)
    /[（(][^\S\n]*(?:此处)?应(?:为|作)/u,
    /译注[：:]/u,
  ],
  ja: [
    /[(（][^\S\n]*訳(?:者)?注/u,
    /[(（][^\S\n]*原文(?:の|では|は|ママ)/u,
    /いや、(?:正しくは|正確には)/u,
    /[(（][^\S\n]*訂正[：:]/u,
    /訳(?:者)?注[：:]/u,
  ],
  ko: [
    /[(（][^\S\n]*(?:역주|역자[^\S\n]?주|옮긴이[^\S\n]?주)/u,
    /[(（][^\S\n]*원문(?:은|에는|에서는|의|에)(?![가-힣])/u,
    /아니[,，][^\S\n]*(?:정확히는|정정하면|다시[^\S\n]쓰면)/u,
    /[(（][^\S\n]*정정[:：]/u,
    /(?:역주|역자[^\S\n]?주|옮긴이[^\S\n]?주)[:：]/u,
  ],
  es: [
    /\bnota del traductor\b|\bN\.[^\S\n]?del[^\S\n]?T\b/iu,
    /[(][^\S\n]*en el original[^\S\n]*[):,]/iu,
    /[—…][^\S\n]?no, (?:perdón|mejor dicho|en realidad es)\b/iu,
    /\bno, perdón\b/iu,
  ],
};

/** The places where a translation argues with itself, as short snippets. Empty when it does not. */
export function translatorTalk(text, lang) {
  const t = String(text ?? '');
  const out = [];
  for (const re of TALK[lang] ?? []) {
    for (const m of t.matchAll(new RegExp(re.source, `${re.flags}g`))) {
      out.push(t.slice(Math.max(0, m.index - 14), m.index + m[0].length + 18).replace(/\s+/g, ' ').trim());
    }
  }
  return out;
}
