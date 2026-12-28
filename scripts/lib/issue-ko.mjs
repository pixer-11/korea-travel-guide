// Korean rendering for validator output that goes to Telegram.
//
// The validators print English — they are developer tools and their messages
// carry diagnostic detail. The workflows used to pipe that stdout straight into
// a Telegram message under a Korean heading, so the heading was Korean and every
// line under it was English. Patching the individual strings would not hold:
// the next issue code someone adds would leak again, silently, and the leak only
// shows up in the owner's chat.
//
// So this renders from the CODE, not from the prose. Each line is reduced to the
// facts that identify it (file, slug, numbers) and rebuilt in Korean. An
// unrecognised code still produces a Korean line naming the code — the English
// sentence never survives the trip. That is the property worth having: adding a
// validator message can no longer put English in front of the owner.

/** Pull the identifying facts out of a validator line, ignoring its prose. */
function facts(rest) {
  const file = rest.match(/[\w./-]*[\w-]+\.md/)?.[0] ?? null;
  const quoted = [...rest.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const day = rest.match(/day (\d+)/)?.[1] ?? null;
  // A stale-leg line quotes the stored value first and the freshly computed one
  // second. Keep FIRST-seen per key (the stored value, which is the wrong one
  // being reported) and keep the full list so both can be shown.
  const nums = {};
  const numsAll = {};
  for (const m of rest.matchAll(/\b(km|minutes|min|stops|dwell)=(-?[\d.]+)/g)) {
    if (!(m[1] in nums)) nums[m[1]] = m[2];
    (numsAll[m[1]] ??= []).push(m[2]);
  }
  const lang = rest.match(/\b(ko|ja|es|zh|en)\b(?=[/\s\]])/)?.[1] ?? null;
  // Some checks name a live URL rather than a source file — the link-destination
  // audit reports "/tools/whats-closed/ — the 한국어 button …". Without this the
  // owner was told a switcher was broken and not which page it was on.
  const url = file ? null : (rest.match(/(?:^|\s)(\/[\w./-]*\/)/)?.[1] ?? null);
  return { file, url, slug: quoted[0] ?? null, quoted, day, nums, numsAll, lang };
}

/** Short "where" prefix: file, day, stop — whatever the line actually carried. */
function where(f) {
  const parts = [];
  if (f.file) parts.push(f.file.replace(/^.*\//, ''));
  if (f.url) parts.push(f.url);
  if (f.day) parts.push(`${f.day}일차`);
  if (f.slug) parts.push(f.slug);
  return parts.length ? parts.join(' · ') : '대상 미상';
}

/**
 * "• where — body", but a site-wide finding has no where. Whole-site checks
 * (the design-uniformity ones) name no file, and "• 대상 미상 — 혼잡도 그래프
 * 색이 되돌아감" reads as a second, imaginary problem next to the real one.
 */
function koLine(f, body) {
  const w = where(f);
  return w === '대상 미상' ? `• ${body}` : `• ${w} — ${body}`;
}

const T = {
  // 일정(itinerary) 정확성
  'LEG-STALE': (f) => {
    const [stored, fresh] = f.numsAll.km ?? [];
    const gap = stored && fresh ? `저장값 ${stored}km → 실제 ${fresh}km` : '저장값과 실제 거리가 다름';
    return `구간 거리가 실제와 다름 (${gap}) — 일정 재생성 필요`;
  },
  'DWELL-STALE': () => '머무는 시간이 원본 글과 어긋남 — 일정 재생성 필요',
  'WALK-TOO-FAR': (f) => `걸어서 가기엔 너무 먼 구간 (${f.nums.km ?? '?'}km)`,
  'TRANSIT-MINUTES-PRESENT': () => '대중교통 구간인데 도보 시간이 남아 있음',
  'DAY-BUDGET-EXCEEDED': () => '하루 일정이 감당할 수 있는 시간을 넘김',
  'DAY-TOTAL-TOO-SHORT': () => '하루 일정이 지나치게 비어 있음',
  'DAY-STOP-COUNT': () => '하루 방문지 수가 기준을 벗어남',
  'STOP-COUNT-CLAIM': () => '본문에 적힌 방문지 수가 실제 일정과 다름',
  'SLOT-TIME-CONFLICT': () => '시간대가 서로 겹침',
  'DURATION-CONTRADICTION': () => '본문의 소요시간 설명이 일정과 어긋남',
  'LUNCH-NOT-RESTAURANT': () => '점심 자리에 식당이 아닌 곳이 들어감',
  'CLOSED-VENUE': () => '문 닫은(폐업) 장소가 일정에 포함됨',
  // 같은 뜻이지만 자리가 다르다: 위는 일정 안의 한 정거장, 아래는 글 자체.
  // 코드를 겹쳐 쓰면 알림에서 둘을 구별할 수 없다(2026-09-10).
  'NON-OPERATIONAL-VENUE': () => '구글이 영업중이 아니라고 표시한 장소',
  'SLUG-REGION-MISMATCH': () => '주소(URL)가 글의 지역과 다른 도시를 가리킨다',
  'WRITER-UNSAFE': () => '수리 도구가 다시 써내면 본문이 사라지는 모양의 글',
  'MISSING-POST': () => '일정이 가리키는 글이 없음',
  'MISSING-SLUG': () => '방문지 지정이 비어 있음',
  'MISSING-COORDS': () => '좌표가 없어 거리 계산 불가',
  'DRAFT-POST': () => '아직 공개되지 않은 글이 일정에 포함됨',
  'DUPLICATE-SLUG': () => '같은 장소가 일정에 중복으로 들어감',
  'RAIN-SWAP-DUPLICATE': () => '비 올 때 대체 장소가 중복됨',
  'RAIN-SWAP-IS-STOP': () => '비 올 때 대체 장소가 이미 일정에 있는 곳임',
  'STOP-MISPLACED': () => '그 시간대에 문을 닫거나 어울리지 않는 장소가 들어감 — 일정 재생성 필요',
  'WALK-CONTRADICTION': () => '본문에 적힌 걷는 시간이 실제 구간과 다름',
  'AREA-CLAIM-UNSUPPORTED': () => '본문의 동선 설명이 실제 위치와 맞지 않음',
  'UNIVERSAL-AREA-CLAIM': () => '"모두 같은 동네" 같은 단정 표현이 사실과 다름',
  'EMPTY-INTRO': () => '소개 문구가 비어 있음',
  'EMPTY-LABEL': () => '이름표가 비어 있음',
  'EMPTY-WHY': () => '추천 이유가 비어 있음',
  // 번역
  'PROSE-LEAK': (f) => `번역본에 원문 언어가 섞여 있음${f.lang ? ` (${f.lang})` : ''}`,
  'MISSING-COUNTRY': () => '국가 정보가 비어 있음 — 국가별 목록·기후·소셜 카드에서 누락됨',
  'PHOTO-WRONG-VENUE': (f) =>
    `사진이 다른 가게의 것${f.quoted[1] ? ` (글: ${f.quoted[0]} / 사진: ${f.quoted[1]})` : ''}`,
  'SAME-PHOTO-TWICE': () => '같은 사진이 한 글에 두 번 쓰임',
  // 디자인 통일성 (audit-design-uniformity) — 픽서님이 한 번씩 눈으로 잡아낸 이탈들
  'DESIGN-CROWD-PALETTE': () => '혼잡도 그래프 색이 되돌아감 (붐빔=빨강, 보통=베이지여야 함)',
  'DESIGN-NEWSLETTER-CQ': () => '뉴스레터가 좁은 지면에서 다시 글자 단위로 꺾임',
  // 아이콘 클래스는 where()가 이미 앞에 붙인다 — 여기서 또 넣으면 두 번 나온다.
  'DESIGN-ICON-PLATE': () => '카드 아이콘 배경판이 빠져 그 아이콘만 다르게 보임',
  'DESIGN-COLOR-SCHEME': () => '시스템 다크 모드에서 입력창·스크롤바가 흰색으로 뜸',
  'DESIGN-REGION-TILE': () => '사진 없는 도시 타일이 검은 상자로 보임 — backfill-region-covers 실행 필요',
  'DESIGN-DIST-STALE': () => '검사할 빌드 결과가 낡아 디자인 점검을 하지 못함 — 빌드 후 다시 확인 필요',
  'MONEY-CLAIM': () => '출처 없는 금액이 적혀 있음 — 우리는 금액을 받은 적이 없으니 모델이 지어낸 가격',
  'RATING-BELOW-FLOOR': () => '평점이 기준(4.0) 아래인데 공개돼 있음',
  'STALE-RATING': () => '본문에 적힌 평점 숫자가 현재 평점과 다름 (매일 새벽 순찰이 숫자를 맞춤)',
  'LOCAL-PHONE': () => '전화번호가 국내 형식 — 해외 유심에서 전화 연결 안 됨 (+국가번호 필요)',
  'BUSYNESS-OUTSIDE-HOURS': () => '한산/붐빔 시간이 영업시간 밖을 안내함 (repair-busyness-hours 실행 필요)',
  'STALE-RECHECK': () => '장소 정보 재점검이 너무 오래 끊김 — 주간 재점검(refresh) 작동 확인 필요',
  'ROTATION-SLOW': () => '장소 글이 늘어 재점검 한 바퀴가 경고 기준(120일)에 가까워짐 — 하루 재점검 몫을 올릴지 결정 필요',
  'PLACEHOLDER-TEXT': () => '자리표시 문구가 그대로 남아 있음',
  'STALE-TRANSLATION': () => '원문이 바뀐 뒤 번역이 갱신되지 않음',
  'ORPHAN-TRANSLATION': () => '원문 없는 번역 파일',
  // validate-content 가 CODE: 형식으로 내는데 여기 없던 10종(10-29 전수 대조).
  'ENDED-EVENT-FABRICATED-AVAILABILITY': () => '끝난 행사인데 아직 표·자리가 있다고 지어냄',
  'ENDED-EVENT-ADVICE': () => '끝난 행사인데 "예매 전 확인하라" 같은 안내가 남아 있음',
  'STUB-BODY': () => '본문이 너무 짧음 — 글이 잘렸거나 비어 있음',
  'PROMPT-LEAK': () => '본문 첫머리에 AI 작성 지시문이 그대로 남아 있음',
  'EVENT-SINGLE-DAY-RANGE': () => '행사가 하루짜리로 저장됐는데 본문은 여러 날이라고 함 — 달력에 마지막 날만 뜸',
  'EVENT-VENUE-GUESSED': () => '행사장을 확실히 모른다고 쓰고도 특정 역까지 길안내를 함 — 장소 확인 또는 길안내 삭제',
  'WALL-OF-TEXT': () => '한 문단이 너무 김 — reflow-paragraphs 실행 필요',
  'STALE-PRICE-CLAIM': () => '가격 언급이 오래 재확인되지 않음',
  'STALE-NEW-CLAIM': () => '"새로 생긴" 같은 표현이 오래돼 사실과 어긋날 수 있음',
  'DOUBLE-DISCLOSURE': () => 'AI 작성 고지가 본문과 하단 표시에 두 번 나옴',
  'UNQUARANTINED-MISMATCH': () => '사진이 틀렸다고 판정됐는데 글이 아직 공개돼 있음',
  'UNVERIFIED-PHOTO': () => '대표사진이 AI 사진 검증을 한 번도 거치지 않음 — 21:40 사진 감사 확인',
  // 공통
  'PARSE-ERROR': () => '파일을 읽지 못함 (형식 오류)',
};

// Stat labels used by the batch jobs' one-line RESULT summaries. Same reasoning
// as the issue codes: translate by label, and let an unknown label degrade to
// the label itself with its number, so a new counter still reports its count
// instead of vanishing from the message.
const STAT = {
  updated: '채움',
  'backlog-updated': '밀린 글 채움',
  attached: '좌표 붙임',
  'already-complete': '이미 완료',
  'no-new-data': '자료 없음',
  'no-place': '장소 정보 없음',
  'closed-quarantined': '폐업 확인·게시 중단',
  'quota-429': '한도 초과',
  'api-error': '오류',
  processed: '처리',
  'api-calls': '오늘 호출(예산)',
  'remaining-askable': '남은 대상',
  skipped: '건너뜀',
  found: '찾음',
  fixed: '수정',
  replaced: '교체',
  failed: '실패',
  total: '전체',
};

/**
 * A job's English one-line RESULT summary → Korean.
 * e.g. "BACKFILL RESULT: updated 18, already-complete 1, … processed 21 of 22 (APPLIED)."
 */
export function koStatLine(raw) {
  const s = String(raw || '').trim();
  if (!s) return '결과를 읽지 못했어요 — 실행 로그를 확인해 주세요.';

  const dryRun = /dry.?run/i.test(s);
  const applied = /\(APPLIED\)/i.test(s);
  // "processed 21 of 22" / "skipped 2 of 9" — the trailing total belongs to the
  // counter right before "of", not to a counter of its own.
  const ofTotal = s.match(/([a-z][a-z0-9-]*)\s+(\d+)\s+of\s+(\d+)/i);

  const parts = [];
  for (const m of s.matchAll(/([a-z][a-z0-9-]*)\s+(\d+)/gi)) {
    const key = m[1].toLowerCase();
    if (key === 'of' || key === 'result') continue;
    if (ofTotal && key === ofTotal[1].toLowerCase() && m[2] === ofTotal[2]) continue;
    // An unmapped counter keeps its number and is marked 기타 rather than being
    // dropped — a counter nobody translated yet is still information.
    parts.push(STAT[key] ? `${STAT[key]} ${m[2]}` : `기타(${key}) ${m[2]}`);
  }
  if (ofTotal) parts.push(`${STAT[ofTotal[1].toLowerCase()] ?? ofTotal[1]} ${ofTotal[2]}/${ofTotal[3]}`);
  if (!parts.length) return '결과를 읽지 못했어요 — 실행 로그를 확인해 주세요.';

  const tail = dryRun ? ' (시험 실행, 실제 반영 안 함)' : applied ? ' (반영 완료)' : '';
  return parts.join(', ') + tail;
}

/** One raw validator line → one Korean line. Never returns English prose. */
// What each audit-i18n-leaks rule actually means, in plain Korean. A rule id
// added there without an entry here still reports — it just names the rule.
const LEAK_RULE = {
  'klook-en-US': '예약 링크가 영어(en-US) 페이지로 연결됨',
  'tickets-tours': '"Tickets & tours for" 문구가 영어 그대로',
  'price-Free': '요금 표시가 "Free"로 영어',
  'time-unit': '소요시간 단위(h/min)가 영어',
  'am-pm': '시간이 "9–10 AM" 식 영어 표기 (한국어는 "오전 9~10시")',
  'ui-where-to-stay': '"Where to stay in" 제목이 영어',
  'ui-plan-your-trip': '"Plan your trip" 제목이 영어',
  'ui-getting-there': '"Getting there" 항목이 영어',
  'ui-all-destinations': '"All destinations" 링크가 영어',
  'ui-when-to-go': '"When to go" 링크가 영어',
};

// audit-translations.mjs 의 사유 코드 → 한국어. 새 사유를 만들면 여기에도.
const TRANSLATION_FLAG = {
  'broken-bold': '굵게 표시(**)가 깨져 별표가 그대로 보임',
  'broken-bold-frontmatter': '요약·FAQ에 굵게 표시(**)가 별표로 남음',
  'broken-syllable': '한글 글자가 깨져 있음',
  'translator-chatter': '번역기의 잡담("번역입니다" 등)이 본문에 섞임',
  'english-paragraph': '번역문에 영어 문단이 통째로 남음',
  'korean-leak': '다른 언어 번역에 한국어가 섞임',
  'japanese-leak': '다른 언어 번역에 일본어가 섞임',
  'cjk-leak': '스페인어 번역에 한글·한자·가나가 섞임',
  // 11-01: TRUNCATED-DESCRIPTION 이 "번역 점검 필요 (코드)"로 갔다. audit-translations
  // 가 내는 코드 전부를 대조해 빠진 4종을 함께 넣는다.
  'TRUNCATED-DESCRIPTION': '검색 요약문(description)이 문장 중간에서 잘렸거나 끝에 마침표가 없음',
  'FAQ-NOT-IN-ENGLISH': '영어 글에 없는 질문답이 번역에만 있음',
  'MISSING-SRCHASH': '원문 확인 표시(srcHash)가 없어 원문이 바뀌어도 재번역되지 않음',
  'TOOL-SPILL': 'AI 도구 출력이 번역문에 그대로 유출됨',
  'PLACEHOLDER-BODY': '본문이나 답변이 "placeholder" 한 단어뿐임',
};

export function koIssueLine(raw) {
  // ✗/✘/× is the other glyph our audits mark a finding with (✓ is its clean
  // twin, filtered as chrome). Left unstripped, every ✗ line failed the CODE:
  // match below and arrived as "점검 항목 — 대상 미상".
  const line = String(raw).trim().replace(/^[•*\-❌✗✘×]\s*/, '').trim();
  if (!line) return '';

  // audit-i18n-leaks.mjs writes "ko/roundup — am-pm — dist/ko/…/index.html":
  // the rule id sits in the middle and is lower-case, so the CODE: form below
  // never matched and every leak arrived as "점검 항목 — 대상 미상".
  // The same audit's two ⚠️ shapes. "built pages missing" means a whole language
  // was not checked at all, which is the most important line it can print and
  // read as "대상 미상" until this existed.
  const noPages = line.match(/^⚠️?\s*(ko|ja|es|zh)(?:\/(\S+))?:\s*(built pages missing|no pages found)/);
  if (noPages) {
    const [, lang, type, kind] = noPages;
    return kind === 'built pages missing'
      ? `• ${lang} — 빌드된 페이지가 없어 이 언어는 검사조차 못 했습니다`
      : `• ${lang}/${type} — 해당 페이지가 하나도 없어 검사에서 빠졌습니다`;
  }

  const leak = line.match(/^(ko|ja|es|zh)\/(\S+)\s+—\s+([\w-]+)\s+—\s+(.+)$/);
  if (leak) {
    const [, lang, type, rule, path] = leak;
    const what = LEAK_RULE[rule] ?? `영어가 남아 있음 (${rule})`;
    const page = path.replace(/^dist\//, '').replace(/index\.html$/, '');
    return `• ${lang}/${type} · ${page} — ${what}`;
  }

  // audit-translations.mjs 는 "posts/zh/파일.md: broken-bold, korean-leak" 처럼
  // 쓴다. 코드가 소문자라 아래 CODE: 형식에 안 걸려, 09-25 알림이 이유 없이
  // "점검 항목 — 파일"로만 나갔다. 사유 8종 전부를 한국어로 옮긴다.
  const tr = line.match(/^([a-z]+)\/(ko|ja|es|zh)\/(\S+?)(?:\.md)?:\s*([A-Za-z-]+(?:,\s*[A-Za-z-]+)*)\s*$/);
  if (tr) {
    const [, kind, lang, file, codes] = tr;
    const what = codes.split(/,\s*/).map((c) => TRANSLATION_FLAG[c] ?? `번역 점검 필요 (${c})`).join(' · ');
    return `• ${lang} 번역 · ${file}${kind === 'posts' ? '' : ` (${kind})`} — ${what}`;
  }

  // validate-content.mjs writes most findings as an English PHRASE, not a
  // CODE: — "PLACEHOLDER/no image [restaurant]: file.md", "TILDE unescaped in
  // …". None matched below, so a night's warning arrived as five lines of
  // "점검 항목 — 대상 미상": a count with no content, about placeholder heroes
  // that were already live. Every phrase that script can print is mapped here;
  // one it can't maps to the fallback, which at least names the file.
  const PHRASES = [
    [/^PLACEHOLDER\/no image(?:\s*\[([^\]]+)\])?/, (mm) => `대표사진이 없음 — 자리표시 이미지로 발행됨${mm[1] ? ` (${mm[1]})` : ''}`],
    [/^TILDE unescaped/, () => '물결표(~)가 그대로 있어 본문 일부가 취소선으로 보임'],
    // 2026-08-02 저녁 보고가 "실행 로그 확인 필요" 18줄로 온 원인 — 어제 새로
    // 생긴 검사 코드 2종이 여기 미등록이었다. 새 검사를 추가하면 이 표도 함께.
    [/TRUNCATED-DESCRIPTION/, () => '검색 요약문이 문장 중간에서 잘렸거나 끝에 마침표가 없음'],
    [/FAQ-NOT-IN-ENGLISH/, () => '영어 글에 없는 질문답이 번역에만 있음'],
    [/TOOL-SPILL/, () => 'AI 도구 출력이 글에 그대로 유출됨 (페이지 깨짐)'],
    [/ENDED-EVENT-FUTURE-TENSE/, () => '끝난 행사인데 본문이 아직 예정처럼 쓰여 있음'],
    [/ENDED-EVENT-PRESENT-TENSE/, () => '끝난 행사인데 영어 원문이 아직 "열린다"처럼 현재형으로 쓰여 있음'],
    // 2026-09-07에 또 같은 일이 났다 — 새 검사 3종을 만들고 이 표에 등록하지 않아,
    // 알림이 "점검 필요 (코드 …)"로 나갔다. 검사를 새로 만들면 여기부터.
    // 검사가 "입력이 없어 아무것도 못 봤다"고 말한 줄이 코드만 보고 내용 결함으로
    // 번역되던 자리(09-08). "빌드 결과가 0쪽"이 "언어 전환 링크가 잘못됨"으로,
    // "프론트매터를 못 읽음"이 "보류 글이 공개돼 있음"으로 나갔다. 원인이 아예 다르다.
    [/(no frontmatter block|does not parse|Nothing was audited|nothing was audited|nothing was checked|built page\(s\) found|dist not found)/i,
      () => '검사를 하지 못했음 — 입력(빌드 결과·파일)이 없거나 읽히지 않음'],
    [/ENDED-EVENT-I18N-TENSE/, () => '끝난 행사인데 번역문이 아직 예정처럼 쓰여 있음'],
    [/EVENT-HERO-IDENTITY/, () => '행사 대표사진이 다른 행사 사진일 수 있음 — 파일명 확인 필요'],
    [/HELD-BUT-PUBLISHED/, () => '보류 표시가 붙은 글이 아직 공개돼 있음'],
    [/EVENT-WRONG-WEEKDAY/, () => '행사 날짜와 요일이 서로 안 맞음(둘 중 하나가 틀림)'],
    [/UPCOMING-EVENT-PAST-TENSE/, () => '아직 안 열린 행사를 이미 끝난 것처럼 과거형으로 씀'],
    [/LINK-DESTINATION/, () => '언어 전환 링크가 안내와 다른 곳으로 감'],
    [/^IMAGE MISMATCH suspect/, () => '대표사진이 주제와 무관해 보임'],
    [/^EVENT missing eventStartDate/, () => '행사 시작일이 비어 있음 — 정렬·만료·검색 노출 불가'],
    [/^NON-LATIN script in title/, () => '제목에 현지 문자가 섞여 있음'],
    [/^QUERY-LIKE title/, () => '제목이 검색어 덩어리처럼 보임'],
    [/^FILLER .*in title/, () => '제목에 상투 문구가 되살아남'],
    [/^CITY echoed/, () => '제목에 도시명이 두 번 반복됨'],
    [/^BROKEN TITLE/, () => '제목이 접속사에서 끊겨 있음'],
    [/^GARBLED place\.name/, () => '장소 이름이 검색어 덤프처럼 저장됨'],
    [/^DUPLICATE image/, () => '두 글이 같은 대표사진을 씀'],
    [/^DUPLICATE place\.id/, () => '같은 장소가 두 글로 발행됨'],
    [/^RATING BELOW FLOOR/, () => '평점이 기준(4.0) 아래인데 공개돼 있음'],
    [/^DUPLICATE topic/, () => '같은 주제(같은 장소)의 글이 두 편 발행됨'],
    [/^QUARANTINED TWIN/, () => '격리된 글과 공개된 글이 같은 장소 — 해제되면 중복이 된다'],
    [/^DUPLICATE event coverage/, () => '같은 행사를 두 글이 다룸'],
    [/^CONTRADICTORY event dates/, () => '같은 행사인데 글마다 날짜가 다름'],
    [/^SLASH in region/, () => '지역명에 "/"가 있어 주소가 깨짐'],
    [/^ESSENTIALS .*incomplete/, () => '국가 기본정보 페이지에 빠진 항목이 있음'],
    [/^WALL THUMB missing/, () => '카드 썸네일이 없어 빈 카드로 보임 (build-wall 실행 필요)'],
    // 10-29: "Cebu City" 대 "Cebu" 가 "점검 항목 — 파일"로만 갔다. 같은 날 전수
    // 대조로 찾은 문장형 7종을 함께 등록한다.
    [/^REGION SPELLING TWIN "[^"]+" vs "([^"]+)"/, (mm) => `같은 도시가 지역 이름 두 개로 갈라짐 — "${mm[1]}"로 맞춰야 함`],
    [/^REGION NAME COLLISION/, () => '같은 지역 이름이 두 나라에 쓰임 — 새 글의 지역명에 도시를 붙여 구분해야 함'],
    [/^PLACEHOLDER region/, () => '지역이 임시값으로 들어감 — 행사의 실제 도시로 고정해야 함'],
    [/^EDITOR-NOTE in/, () => '수리 도구의 메모가 고친 문장 대신 글에 남음'],
    [/^FILLER "A Visitor'?s Guide" in title/, () => '제목에 상투 문구가 되살아남'],
    [/^IMAGE TRACKING-QUERY/, () => '대표사진 주소에 추적 꼬리표(utm)가 붙어 광고차단기에 사진이 가려짐'],
    [/^LLM-NOTE leaked/, () => 'AI가 혼잣말한 메모가 글에 남음'],
    [/^FIELD-NAME in/, () => '우리 자료의 영문 칸 이름이 문장에 그대로 보임'],
    [/^VISIBLE-BACKSLASH in/, () => '요약이나 질문답에 역슬래시가 그대로 보임'],
    [/^BODY-H1 in/, () => '본문 소제목 하나가 큰 제목으로 되어 있어 한 페이지에 큰 제목이 둘임'],
  ];
  for (const [re, render] of PHRASES) {
    const mm = line.match(re);
    if (mm) {
      const f = facts(line);
      return koLine(f, render(mm));
    }
  }

  const m = line.match(/^([A-Z][A-Z0-9-]{2,}):\s*([\s\S]*)$/);
  if (!m) {
    // A line with no code carries only prose we cannot trust to be Korean.
    const f = facts(line);
    return `• 점검 항목 — ${where(f)}`;
  }
  const [, code, rest] = m;
  const f = facts(rest);
  const body = T[code] ? T[code](f) : `점검 필요 (코드 ${code})`;
  return koLine(f, body);
}

/**
 * Full validator stdout → a Korean digest safe to send.
 *
 * Nothing is ever dropped. A filter that only forwards lines it recognises
 * would silence a real problem the day someone adds a new message format — the
 * warning simply would not arrive, and nobody would know it was missing. So
 * every non-empty line is accounted for: recognised ones are translated,
 * unrecognised ones still produce a Korean line carrying whatever identifying
 * facts they held, and the total count is always stated so a capped list can
 * never hide the rest.
 *
 * `max` only caps how many are SHOWN (Telegram's message limit); the count of
 * the remainder is always reported.
 */
export function koDigest(stdout, { max = 20 } = {}) {
  const all = String(stdout)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // The validators' own tally, e.g. "❌ 7 itinerary issue(s) across …" — trusted
  // over our line count, so a format we parse badly still reports the true total.
  const declared = Number(all.find((l) => /^❌\s*\d+/.test(l))?.match(/\d+/)?.[0]) || null;

  // Skip only the validator's own headline/OK lines — never an issue line.
  // ✅ and 📋 were missing here, so audit-i18n-leaks.mjs — which ends a CLEAN run
  // with "📋 checked 224 page(s)…" and "✅ no English leaks" — produced "문제 2건"
  // out of its own success message. A false alarm teaches the owner to ignore
  // the alarms, which is worse than no alarm at all.
  // ❌ is used for BOTH the closing tally ("❌ 7 leak(s)") and for each individual
  // finding ("❌ ko/roundup — am-pm — path.html"). Treating every ❌ line as
  // chrome silenced the findings themselves: the owner got a count with no
  // content, for the exact audit — English leaking into Korean pages — he has
  // complained about most. Only the tally is chrome.
  // A validator's closing tally is chrome even without a ❌ on it. audit-region-
  // outliers ends with "1 post(s) whose region does not match their address or
  // coordinates." and that line was counted as a second finding, so one bad post
  // reached the owner as "문제 2건" with a blank second line. An alarm that
  // overstates gets ignored, and then the one that matters is ignored with it.
  // A count line, not a finding. The second shape covers headers that put a
  // word between the number and the (s) — "64 finished, published event(s); 1
  // translation(s) still read as upcoming" was being read as a problem of its
  // own and reported to the owner as "점검 항목 — 대상 미상".
  // A count line, not a finding. The second shape covers headers that put a word
  // between the number and the (s) — "64 finished, published event(s); 1
  // translation(s) still read as upcoming" was being read as a problem of its own
  // and reported as "점검 항목 — 대상 미상".
  //
  // But a header summarises; it never names the thing. "1 translation(s):
  // broken.md" matched the broader shape and a real finding was thrown away as
  // chrome, after which a ✓ line made the whole run look clean. So a line that
  // names a file or a path is a finding no matter how it starts.
  const namesSomething = (l) => /\.md\b|\/[\w-]/.test(l);
  const isTally = (l) => !namesSomething(l)
    && (/^\d+\s+\w+\(s\)\s/.test(l) || /^\d+\s+[\w,\s]+\(s\)[;:]/.test(l)
      // "132 event hero(es) whose filename…; 61 of them unreviewed"
      || /^\d+\s+[\w\s]+\(es\)\s/.test(l));
  // A parenthesised aside is context, not a finding: "(13 finished event(s) are
  // quarantined drafts — not published, not counted)" and "(4 more say "before
  // the show", which is not a tense error — not counted)" reached the owner on
  // 2026-09-08 as two "점검 항목 — 실행 로그 확인 필요" lines above two real ones.
  // Same rule as the tally: if it names a file, it is a finding whatever its shape.
  const isAside = (l) => /^\(.*\)$/.test(l) && !namesSomething(l);
  // ↳ marks a detail line under the finding above it, and ⭐ an audit's own
  // headline (audit-rating-floor's clean run read as "문제 1건", 2026-10-05).
  const isChrome = (l) =>
    /^❌\s*\d/.test(l) || /^[✓✔️🌐✅📋↳⭐]/.test(l) || /^-{3,}$/.test(l) ||
    /^\d+\s*type\(s\) had no pages/.test(l) || isTally(l) || isAside(l);
  const issues = all.filter((l) => !isChrome(l));

  if (!issues.length) {
    if (declared) {
      // The validator counted problems but printed them in a shape we did not
      // parse. Say so — never report "clean" on the strength of a parse miss.
      return `문제 ${declared}건이 보고됐지만 내용을 읽지 못했어요 — 실행 로그를 확인해 주세요.`;
    }
    // A clean run: a ✓ line and no ❌ tally. Distinct from "we read nothing".
    if (all.some((l) => /^[✓✔️✅]/.test(l))) return '';
    return '내용을 읽지 못했어요 — 실행 로그를 확인해 주세요.';
  }

  const total = declared ?? issues.length;
  const shown = issues.slice(0, max).map(koIssueLine).filter(Boolean);
  const hidden = total - shown.length;
  return (
    `문제 ${total}건\n` +
    shown.join('\n') +
    (hidden > 0 ? `\n… 외 ${hidden}건 (전체는 실행 로그에서 확인)` : '')
  );
}
