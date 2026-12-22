// Islamic-calendar holidays are published before the moon is sighted, so the
// feed marks them "(estimated)", "(tentative)" or "(Tentative Date)". Only the
// last form was carried into the reader's language: Eid in Egypt, Turkey's
// neighbours, the UAE, India, Indonesia and the Philippines read as a settled
// date in ko/ja/es/zh while English said "(estimated)" (found 2026-12-22, when
// Kazakhstan joined).
//
// The translation table cannot be trusted to keep the word: its generator is
// told to drop padding in parentheses, and half of the rows lost it. So the mark
// is added here, from the English name, whatever the row says.

export const PROVISIONAL_LABEL = {
  en: ' (tentative date)',
  ko: '(잠정)',
  ja: '（暫定）',
  zh: '（暂定）',
  es: ' (fecha provisional)',
};

const FEED_MARK = /\((?:[^()]*,\s*)?(?:estimated|tentative(?: date)?)\)\s*$/i;
const ROW_MARK = /잠정|예상|暫定|予定|暂定|预计|待定|estimad[oa]|provisional/i;

/** True when the feed's name says the date is not settled yet. */
export const isProvisional = (name) => FEED_MARK.test(String(name ?? ''));

/** The translated name with the mark on it exactly once. */
export function withProvisional(translated, feedName, lang) {
  if (!isProvisional(feedName) || ROW_MARK.test(translated)) return translated;
  return `${translated}${PROVISIONAL_LABEL[lang] ?? ''}`;
}

/** A local name without the feed's English mark ("Id-ul-Fitr (estimated)"). */
export const stripFeedMark = (localName) =>
  String(localName ?? '').replace(/\s*\((?:estimated|tentative(?: date)?)\)\s*$/i, '').trim();

// Letters that cannot belong in a name in that language. "predBt生誕祭" and
// "マレーシア independence" sat in seven Japanese rows until 2026-12-22.
const STRAY = {
  ko: /[a-z]{3,}|[\u3040-\u30ff\u4e00-\u9fff]/,
  ja: /[a-z]{3,}|[\uac00-\ud7a3]/,
  zh: /[a-z]{3,}|[\u3040-\u30fa\uac00-\ud7a3]/,
  es: /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/,
};

/** True when a translated name carries letters of another language. */
export const hasForeignLetters = (value, lang) => STRAY[lang]?.test(String(value ?? '')) ?? false;
