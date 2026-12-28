// ─────────────────────────────────────────────────────────────
//  THE MODEL TALKING ABOUT ITS OWN ANSWER
//
//  "Here is the repaired markdown body:" stood as the first line of the Asian
//  Civilisations Museum guide from 2026-09-26 to 2026-12-28. The weekly repair
//  asks for a body and writes down what comes back, and validate-content knew
//  only the researcher's opener ("Now I have enough information to write the
//  guide.", 2026-08-01). The weekly audit did report the line, a week later,
//  in a list of 1,268 guides nobody reads to the end.
//
//  One rule for both now. Guides say "Here is how the night usually works:"
//  all the time (98 such lines on the day this was written), so an
//  introduction counts only when it names the editing itself.
// ─────────────────────────────────────────────────────────────

// The opener of a run with web searches: working notes between tool calls.
const RESEARCHER = /^(?:Now I\b|I now\b|I have (?:all|enough|sufficient)\b)|충분한 정보|정보가 모였|정보를 확보|작성할 준비가|十分な情報|ガイドを作成します|información suficiente|Ya contamos con|Ahora cuento con|足够的信息|掌握了足够/;

// An introduction: how it starts, that it speaks of an edit, that it speaks of a text.
const INTRODUCTIONS = [
  [/^(?:(?:sure|certainly|of course|absolutely|okay|ok)\b[,.! ]*)?(?:here(?:['’]s| is| are)|below (?:is|are)|the following is|this is)\b/i,
    /\b(?:markdown|repaired|corrected|revised|rewritten|edited|cleaned|fixed|translated|polished|requested)\b/i,
    /\b(?:markdown|body|article|text|version|draft|post|section|guide|translation|copy)\b/i],
  [/^(?:다음은|아래는|여기)(?=\s)/, /수정|교정|번역|보정|고친|다듬은/, /본문|글|문서|마크다운|번역문|버전|텍스트/],
  [/^(?:以下(?:は|が|に)|こちら(?:は|が))/, /修正|校正|翻訳|訂正/, /本文|記事|文章|マークダウン|翻訳|版/],
  [/^(?:以下(?:是|为)|这是)/, /修改|修正|修复|校对|翻译|润色/, /正文|文本|内容|文章|译文|版本|markdown/i],
  [/^(?:aquí (?:está|tienes?|va)|a continuación|est[ae] es)(?=[\s,:])/i, /markdown|corregid|revisad|reparad|traducid|reescrit|editad/i, /markdown|texto|cuerpo|artículo|versión|traducción/i],
];

// What it adds underneath: a report on the edit, an offer to go on.
const AFTERWORDS = /^(?:let me know (?:if|whether|what)\b|i(?:['’]ve| have) (?:repaired|corrected|revised|rewritten|removed|fixed|kept|translated|changed|left)\b|(?:changes made|what i changed|notes? on (?:the |my )?(?:edits|changes|repairs?))\b)/i;

// A line's words without the marks around them ("**Changes made:**", "> Sure, …").
const words = (line) => String(line).replace(/^[\s>*_#-]+/, '').trim();

/** Is this line the model speaking about its answer rather than part of it? */
export function isModelRemark(line) {
  const s = words(line);
  if (!s || s.length > 200) return false;
  return AFTERWORDS.test(s) || INTRODUCTIONS.some((parts) => parts.every((re) => re.test(s)));
}

/** The first line of a published text that is the model's own remark, or ''. */
export function modelRemark(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const first = lines.find((l) => l.trim() !== '')?.trim() ?? '';
  if (RESEARCHER.test(first)) return first;
  return (lines.find(isModelRemark) ?? '').trim();
}

// The keys of our own data, in a sentence a traveller reads. "With localSignals
// pointing to a quieter spot" stood in the Turtle Rock guide, "(priceLevel 1)" in
// two restaurant guides in four languages, until 2026-12-28: the writer is handed
// its facts as JSON and now and then quotes a key instead of saying what it means.
// Only keys nobody would type by hand; "rating", "phone" and "website" are words.
// The value of one key goes with them: "mid-range (price level 2 of 4)" stood in
// 33 restaurant guides, a rung on a scale the reader has never been shown.
export const FIELD_NAMES = '\\b(?:localSignals?|crowdData|editorialSummary|leadPhoto|priceLevel|openingHours|userRatingsTotal|businessStatus|googleMapsUrl|gettingThere|entryRules|eventOffers|ticketUrl|(?:weekday|weekend)(?:Quiet|Busy)|price[- ](?:level|tier)[- ](?:of )?~?[1-4])\\b';
const FIELD = new RegExp(FIELD_NAMES);

/** The key of ours that a text quotes, or ''. */
export const fieldNameIn = (text) => String(text ?? '').match(FIELD)?.[0] ?? '';

/** The same question for the fields a page prints: title, description, quick answer, FAQ. */
export const fieldNameShown = (d) => fieldNameIn([d?.title, d?.description, d?.quickAnswer, ...(d?.faq ?? []).flatMap((f) => [f?.q, f?.a])].filter(Boolean).join('\n'));

/** The same text without a remark in front of it. Anything else is left as it is. */
export function dropOpeningRemark(text) {
  const s = String(text ?? '');
  const m = /^\s*([^\r\n]+)(?:\r?\n\s*)*/.exec(s);
  return m && isModelRemark(m[1]) ? s.slice(m[0].length) : s;
}
