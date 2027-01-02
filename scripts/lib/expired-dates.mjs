// 때가 지나 틀려진 문장을 찾는다 (2026-12-31, 픽서님: "검수 할때마다 계속 오류가 생긴다").
//
// "1월 11일부터 17일까지 휴관"처럼 맞게 쓴 문장도 그날이 지나면 틀린 문장이 된다. 다른 검사는 글의 모양과 앞뒤
// 모순만 보므로 이런 문장을 아무도 다시 읽지 않았다. 여기서는 돈이 드는 모델 없이 날짜와 때매김(시제)만 본다.
//
// 잡는 것  : 현재·미래로 말하면서 끝나는 날이나 예정일이 해까지 적혀 있고, 그날이 지난 문장.
// 안 잡는 것: 지난 일로 쓴 문장("reopened on 22 December 2026", "In May 2026, El País put it at …"), 시작한 날만 적어
//             지금도 맞는 문장("From 1 January 2027 a guided tour includes entry", "closed since May 2026"),
//             해가 없는 날짜("closes from 29 December to 3 January": 해마다 되풀이되는 말일 수 있다).
const NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const M = 'January|February|March|April|May|June|July|August|September|October|November|December';
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const lastOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const no = (name) => NAMES.indexOf(name.toLowerCase()) + 1;
// "늦봄 2027" 같은 말은 넉넉히 잡는다: 그 철이 다 지난 뒤에야 지났다고 본다.
const PART = { early: 4, spring: 6, mid: 8, middle: 8, summer: 9, autumn: 12, fall: 12, late: 12, end: 12, winter: 12 };

/** 문장에 해까지 적힌 때: [{ at, end, day: 'YYYY-MM-DD' }]. 달만 있으면 그 달 끝날, 철이나 해만 있으면 그 끝으로 본다. */
export function datesIn(text) {
  const out = [];
  const free = (m) => !out.some((o) => m.index < o.end && m.index + m[0].length > o.at);
  const add = (m, y, mo, d, vague = false) => { if (free(m) && mo) out.push({ at: m.index, end: m.index + m[0].length, day: iso(y, mo, d || lastOf(y, mo)), vague }); };
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (${M}),? (20\\d\\d)\\b`, 'gi'))) add(m, +m[3], no(m[2]), +m[1]);
  for (const m of text.matchAll(new RegExp(`\\b(${M}) (\\d{1,2})(?:st|nd|rd|th)?(?: ?(?:[–-]|to|through|and) ?(?:(${M}) )?(\\d{1,2}))?,? (20\\d\\d)\\b`, 'gi'))) add(m, +m[5], no(m[3] || m[1]), +(m[4] || m[2]));
  for (const m of text.matchAll(new RegExp(`\\b(${M}),? (20\\d\\d)\\b`, 'gi'))) add(m, +m[2], no(m[1]), 0);
  for (const m of text.matchAll(/\b(early|spring|mid|middle|summer|autumn|fall|late|end|winter)(?:[- ](?:of |in )?)(20\d\d)\b/gi)) add(m, +m[2], PART[m[1].toLowerCase()], 0);
  for (const m of text.matchAll(/\b(first|second|third|fourth|last) (quarter|half) of (20\d\d)\b/gi)) add(m, +m[3], m[2].toLowerCase() === 'half' ? (/first/i.test(m[1]) ? 6 : 12) : { first: 3, second: 6, third: 9 }[m[1].toLowerCase()] || 12, 0);
  for (const m of text.matchAll(/(?<=\b(?:in|by|for|until|till|through|before) )(20\d\d)\b(?: (?:and|or) (20\d\d)\b)?(?![–-])/gi)) add(m, +(m[2] || m[1]), 12, 0, true);
  return out.sort((a, b) => a.at - b.at);
}

// 움직임말. 낱말 목록이 모자라면 마디를 넓히다 엉뚱한 때매김을 읽으므로, 글에 자주 나오는 것은 다 적어 둔다.
const NOW = "is|are|isn't|aren't|will|won't|has|have|can|can't|may|must|do|does|don't|doesn't|closes?|opens?|reopens?|runs?|stays?|remains?|starts?|begins?|ends|shuts|costs?|needs?|takes?|leaves?|goes|comes|holds?|sells?|plans to|expects?|sits|stands|lies|shows?|hangs?|requires?|includes?|lets?|offers?|connects?|works|hosts?|gets?|uses?|serves?|displays?|keeps?|falls?|turns?|(?:it|that|there|here|he|she)['’]s|(?:they|you|we)['’]re";
const THEN = "shut|was|were|wasn't|weren't|had|did|didn't|could|couldn't|would|wouldn't|might|said|told|saw|found|got|ran|began|took|went|came|held|sold|grew|won|built|became|gave|made|wrote|sat|stood|fell|rose|drew|led|met|paid|sent|spent|kept|left|lost|brought|bought|cut|knew|broke|chose|drove|(?!(?:red|need|guided|limited|timed|covered|authori[sz]ed|dedicated|heated|hundred|reduced|detailed|indeed|speed|seed|feed|shed|bed)\\b)\\w{3,}ed";
// "ranger-led", "self-guided": 이음줄 뒤의 말은 움직임말이 아니다.
const VERB = new RegExp(`\\b(?:${NOW})\\b|(?<!-)\\b(?:${THEN})\\b`, 'i');
// 앞으로의 일을 말하는 말
const AHEAD = /\b(?:will|won't|planned|plans? to|due|scheduled|expected|expects?|set to|reopens?|reopening|closes?|shuts|opens|(?:is|are|stays?|remains?|['’]s|['’]re) (?:also |still |both |all )?(?:closed|shut|open)|returns? on|falls on)\b/i;
// 해만 적힌 말에는 "연다·닫혀 있다"만으로는 모자라고, 앞일을 말하는 낱말이 있어야 한다.
const PLAN = /\b(?:will|won't|planned|plans? to|due|scheduled|expected|expects?|set to|reopens?|reopening)\b/i;
// "with reopening planned for …", "(closed until …)": 도움말 없이 지금 상태를 말하는 꼴
const STATE = /\b(?:planned|due|scheduled|expected) (?:for|to|from|between|back|in|on|by)\b|^\W*(?:and |but )?(?:partly |temporarily )?(?:closed|shut|open|on loan|on show|on view|on display)\b/i;
const CUT = /[;:()]\s*|,\s+|\s+(?=(?:and|but|while|so|when|which|where|who|although|though|because|as)\s|that (?:was|were|is|are|has|had|will|closes|opens)\b)/g;

/** 날짜가 든 마디. 움직임말이 없으면 앞 마디(없으면 뒤 마디)를 붙여 "누가 어쨌다"가 보일 때까지 넓힌다. */
function scopeOf(s, d) {
  const cuts = [0]; for (const m of s.matchAll(CUT)) if (!(m.index < d.end && m.index + m[0].length > d.at)) cuts.push(m.index + m[0].length); cuts.push(s.length);
  let a = 0; while (a + 2 < cuts.length && cuts[a + 1] <= d.at) a++;
  let b = a + 1; const text = () => s.slice(cuts[a], cuts[b]);
  while (!VERB.test(text()) && a > 0) a--;
  while (!VERB.test(text()) && b < cuts.length - 1) b++;
  return { text: text(), from: cuts[a] };
}

/** 이 문장에서 `today`(YYYY-MM-DD)에 이미 지난 약속의 날. 없으면 null. */
export function expiredOn(sentence, today) {
  for (const d of datesIn(sentence)) {
    if (d.day >= today) continue;
    const before = sentence.slice(0, d.at);
    // "the January 2026 opening", "its August 2026 list": 날짜가 이름을 꾸밀 뿐이다.
    if (/\b(?:the|an?|its|his|her|their|our)\s+$|['’]s\s+$/i.test(before) && new RegExp(`^(?:\\d|${M})`, 'i').test(sentence.slice(d.at))) continue;
    const after = sentence.slice(d.end);
    if (/^\s*(?:to|until|through|till|[–-])\s*(?=\d|(?:early|mid|late|the|about|at)\b|[A-Z])/i.test(after) && datesIn(after).length) continue; // 기간의 시작
    if (/\(\s*$/.test(before) && /^\s*\)/.test(after)) continue; // "(December 2026)": 언제 본 것인지 적은 표
    const { text: whole, from } = scopeOf(sentence, d); const upto = sentence.slice(from, d.at);
    // 날짜(달 이름 May)와 "to take"·"would not reopen"·"was shut" 같은 꼴은 때매김을 말해 주지 않으므로 뺀다.
    const text = whole.replace(sentence.slice(d.at, d.end), ' ');
    // "The park announced a closure … through 19 January 2027": 알린 때가 아니라 닫힌 기간이 중요하다.
    const tense = text.replace(/\bannounced (?=an?\b)/gi, ' ').replace(/\bto(?: not)?(?: be)? \w+/gi, ' ').replace(/\b(could|couldn't|did|didn't|would|wouldn't|might|was|were|been)(?: not)?(?: be)? \w+/gi, '$1');
    const near = '(?:(?:at least|about|around|the|early|late|mid)[- ]?|(?:end|start|middle) of )*$';
    // "since May 2026", "as of December 2026": 언제부터·언제 본 것인지 적은 날은 끝나지 않는다.
    // 다만 "closes after 31 March 2027"는 그날 뒤로 닫혀 있다는 뜻이라, 그날이 지나면 사람이 글을 다시 봐야 한다.
    if (new RegExp(`\\b(?:since|as of|after)\\s+${near}`, 'i').test(upto) && !new RegExp(`\\b(?:closes?|shuts)\\b[^.;]*\\bafter\\s+${near}`, 'i').test(upto)) continue;
    const span = /\b(?:to|through|and)\b|[–-]/i.test(sentence.slice(d.at, d.end));
    const bounded = new RegExp(`\\b(?:until|till|through|up to|before|by)\\s+${near}|\\bfrom\\b[^.;]*\\b(?:to|until|through|till)\\s+${near}|\\bbetween\\b[^.;]*\\band\\s+${near}`, 'i').test(upto)
      || /\d(?:st|nd|rd|th)?\s*(?:[–-]|to|through|until)\s*$/.test(upto) || (span && /\b(?:from|between)\s+$/i.test(upto)) || /\bfrom\b[^.;]*\band on\s+$/i.test(upto);
    // "From 1 January 2027 a guided tour includes entry": 시작만 적힌 날도 끝나지 않는다.
    if (!bounded && new RegExp(`\\bfrom\\s+${near}`, 'i').test(upto)) continue;
    // "(12 June to 30 August in 2026)": 그해의 보기를 들었을 뿐이다. "have swung through 2026": 지나온 일이다.
    if (d.vague && ((/\([^)]*$/.test(before) && /^\s*\)/.test(after)) || /\b(?:has|have)\s+(?:\w+ )?\w+(?:ed|en|wn|un|ung)\b[^.;]*\bthrough\s+$/i.test(upto))) continue;
    // "On 20 September 2026 the EU confirmed that it will not launch in 2026": 누가 언제 한 말인지 적은 기록이다.
    if (d.vague && new RegExp(`^\\W*(?:On|In)\\b[^,.;]*20\\d\\d,?[^.;]*\\b(?:confirmed|said|announced|reported|told|stated)\\b`, 'i').test(before)) continue;
    // 그 마디에서 처음 나오는 움직임말이 지금을 말하는가. 없으면("on loan until …") 지금 상태로 본다.
    const verb = VERB.exec(tense)?.[0];
    // "closed in 2019 for a renovation expected to …": 날짜가 지난 일에 바로 붙어 있다.
    if (new RegExp(`\\b(?:${THEN})\\s+(?:in|on|at|by)\\s+(?:(?:the|early|late|mid|end of|start of)[- ]?)*$`, 'i').test(upto) && !/\b(?:is|are|be) (?:both |all |also |still )?\w+ (?:in|on|at|by)\s+\S*\s*$/i.test(upto)) continue;
    const present = !verb || new RegExp(`^(?:${NOW})$`, 'i').test(verb) || (STATE.test(text) && !/\b(?:was|were|had)\b/i.test(text));
    // 해만 적힌 말("in 2026", "by 2025")은 "until 2026"이거나 예정을 말할 때만 약속으로 본다.
    const firm = d.vague ? /\b(?:until|till|through)\s+(?:(?:early|late|mid)[- ])?$/i.test(upto) : bounded;
    if (present && (firm || (d.vague ? PLAN : AHEAD).test(text))) return d.day;
  }
  return null;
}

/** 읽는 사람이 보는 글 전부. 일정표는 본문이 없고 날마다의 소개와 들르는 곳의 설명에 글이 있다. */
export function readerText(d, body = '') {
  const days = (d.itinerary ?? []).flatMap((x) => [x.intro, ...(x.stops ?? []).map((s) => s.why)]);
  return [d.description, d.quickAnswer, ...(d.faq ?? []).map((q) => q.a), ...days, body].filter(Boolean).join('\n');
}

/** 글에서 때가 지난 문장: [{ day, text }]. */
export function expiredSentences(text, today) {
  return String(text || '').split(/(?<=[.!?][*"”’)]*)\s+(?=[A-Z*"“(\[-])|\n+/).map((s) => s.trim()).filter(Boolean)
    .map((s) => ({ day: expiredOn(s, today), text: s })).filter((x) => x.day);
}
