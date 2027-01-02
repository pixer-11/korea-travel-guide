// audit-hours-claims 회귀 테스트.
//
// 이 검사기는 두 번 무고한 글을 격리했다(08-01 '…and closed entirely on
// Tuesday…', 08-04 '…closed every Monday; open Tuesday through Sunday'). 둘 다
// "closed"와 요일 사이에 부사가 끼어 strip이 실패하고, 근처의 다른 요일이
// 범인으로 지목된 사고다. 그래서 오탐(FP) 케이스가 진짜 검출(TP) 케이스만큼
// 중요하다 — 검사기를 손질할 때마다 이 파일을 돌린다.
//   node scripts/audit-hours-claims.test.mjs
import { hoursFindings, hoursProblems } from './audit-hours-claims.mjs';

const post = (hours, body, name) => `---
title: T
place:
${name ? `  name: '${name}'
` : ''}  openingHours:
${hours.map((h) => `    - '${h}'`).join('\n')}
---
${body}`;

// 점심 휴식이 있는 사원 (닥시네스와르 실데이터 형태).
const SPLIT_DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  .map((d) => `${d}: 5:00 AM – 12:30 PM, 3:30 – 7:30 PM`);
const WEEK_OPEN_MON = [
  'Monday: 9:00 AM – 2:00 PM', 'Tuesday: 9:00 AM – 2:00 PM', 'Wednesday: 9:00 AM – 2:00 PM',
  'Thursday: 9:00 AM – 2:00 PM', 'Friday: 9:00 AM – 2:00 PM', 'Saturday: 9:00 AM – 2:00 PM', 'Sunday: 9:00 AM – 2:00 PM',
];
const VEGAS = [
  'Monday: 9:00 AM – 4:00 PM', 'Tuesday: Closed', 'Wednesday: Closed',
  'Thursday: 9:00 AM – 4:00 PM', 'Friday: 9:00 AM – 4:00 PM', 'Saturday: 9:00 AM – 4:00 PM', 'Sunday: 9:00 AM – 4:00 PM',
];
const FORT = [
  'Monday: 10:00 AM – 5:00 PM', 'Tuesday: Closed', 'Wednesday: Closed',
  'Thursday: 10:00 AM – 5:00 PM', 'Friday: 10:00 AM – 5:00 PM', 'Saturday: 10:00 AM – 5:00 PM', 'Sunday: 10:00 AM – 5:00 PM',
];
// 10-12 격리 4편의 실데이터 형태.
const WEEKDAYS_ONLY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
  .map((d) => `${d}: 8:30 AM – 5:30 PM`).concat(['Saturday: Closed', 'Sunday: Closed']);
const TEMPLE_SUN_MON = ['Monday: Closed', 'Tuesday: 6:30 AM – 7:15 PM', 'Wednesday: 6:30 AM – 7:15 PM',
  'Thursday: 6:30 AM – 7:15 PM', 'Friday: 6:30 AM – 7:15 PM', 'Saturday: 6:30 AM – 7:15 PM', 'Sunday: Closed'];
const PARROQUIA = ['Monday: 9:00 AM – 2:00 PM, 4:00 – 7:00 PM', 'Tuesday: 9:00 AM – 2:00 PM, 4:00 – 7:00 PM',
  'Wednesday: 9:00 AM – 2:00 PM, 4:00 – 7:00 PM', 'Thursday: 9:00 AM – 2:00 PM', 'Friday: 9:00 AM – 2:00 PM, 4:00 – 7:00 PM',
  'Saturday: 9:00 AM – 2:00 PM', 'Sunday: Closed'];
// 10월의 오카야마 고라쿠엔: 구글은 겨울 시간(8am–5pm)만 보여 준다.
const KORAKUEN_OCT = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  .map((d) => `${d}: 8:00 AM – 5:00 PM`);
const MIDDAY_BREAK_FRI = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Saturday', 'Sunday']
  .map((d) => `${d}: 9:00 AM – 9:00 PM`).concat(['Friday: 7:30 AM – 12:00 PM, 3:00 – 9:00 PM']);
const LUNCH_DINNER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  .map((d) => `${d}: 11:30 AM – 2:30 PM, 5:30 – 10:00 PM`);
// 자금성: 월요일만 휴관, 화~일 개관 — 'closed every Monday'가 참인 배치.
const PALACE = [
  'Monday: Closed', 'Tuesday: 8:30 AM – 4:30 PM', 'Wednesday: 8:30 AM – 4:30 PM',
  'Thursday: 8:30 AM – 4:30 PM', 'Friday: 8:30 AM – 4:30 PM', 'Saturday: 8:30 AM – 4:30 PM', 'Sunday: 8:30 AM – 4:30 PM',
];

// 09-24 시장 세 편의 실데이터.
const AGRA = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => `${d}: 10:00 AM – 8:30 PM`)
  .concat(['Saturday: Closed', 'Sunday: 10:00 AM – 8:30 PM']);
const HAGIANG = ['Monday: 5:00 – 11:30 AM']
  .concat(['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `${d}: 5:00 AM – 7:00 PM`));
const MUELLER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => `${d}: Closed`)
  .concat(['Sunday: 10:00 AM – 2:00 PM']);
const PORTLAND = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => `${d}: Closed`)
  .concat(['Saturday: 10:00 AM – 5:00 PM', 'Sunday: Closed']);

// 페레즈미술관 실데이터: 화·수 휴관, 목요일만 9시까지.
const PAMM = [
  'Monday: 11:00 AM - 6:00 PM', 'Tuesday: Closed', 'Wednesday: Closed',
  'Thursday: 11:00 AM - 9:00 PM', 'Friday: 11:00 AM - 6:00 PM',
  'Saturday: 11:00 AM - 6:00 PM', 'Sunday: 11:00 AM - 6:00 PM',
];

const cases = [
  // 2027-01-03 쿠칭: "4.45pm"의 점 뒤를 떼어 "45pm"으로 읽었다.
  ['FP-dotted-minutes (should be CLEAN)', post(WEEK_OPEN_MON, 'It is open daily from 9am to 1.45pm.'), 0],
  ['TP-dotted-minutes (must FLAG)', post(WEEK_OPEN_MON, 'It is open daily from 9am to 4.45pm.'), 1],
  ['FP-vegas (should be CLEAN)', post(VEGAS,
    'open 9am to 4pm Monday, Thursday, Friday, Saturday, and Sunday, and closed entirely on Tuesday and Wednesday. Arrive at opening.'), 0],
  ['FP-fort (should be CLEAN)', post(FORT,
    'The fort is open Thursday through Monday, 10am to 5pm, and closed both Tuesday and Wednesday — plan around that.'), 0],
  // 08-04 자금성: 'closed every Monday' 뒤에 Sunday가 이어지는 정상 문장.
  ['FP-forbidden-city (should be CLEAN)', post(PALACE,
    "Open Tuesday through Sunday, 8:30am to 4:30pm. Yes, it's closed every Monday; it's open Tuesday through Sunday from 8:30am to 4:30pm."), 0],
  // 08-08 MNAC: 'closed on Mondays, and Sunday hours tend to be shorter' — 두
  // 절이지 "월·일 휴관" 목록이 아니다. 'Sunday hours'처럼 요일이 다른 명사를
  // 꾸미면 그 요일은 휴관 주장의 대상이 아니다.
  ['FP-mnac-sunday-hours (should be CLEAN)', post(PALACE,
    'The museum is closed on Mondays, and Sunday hours tend to be shorter than other days, so confirm the schedule.'), 0],
  ['FP-partial-sunday (should be CLEAN)', post(PALACE,
    'It is closed Monday and Sunday mornings, opening at noon on the weekend.'), 0],
  ['TP-museo (must FLAG)', post(WEEK_OPEN_MON,
    'The museum is closed on Mondays, so plan a Tuesday visit.'), 1],
  ['TP-adverb-list (must FLAG)', post(WEEK_OPEN_MON,
    'It is closed both Monday and Tuesday, so aim for the weekend.'), 1],
  ['TP-clock (must FLAG)', post(VEGAS,
    'Stay for the lights at 8pm before heading back to the Strip.'), 1],
  // 08-09 Hollyhock House: 'closed Sunday through Wednesday, so plan your
  // itinerary around that narrow window' is correct prose — the negation sits
  // BEFORE the day, which the after-text-only check missed.
  ['FP-closed-through (should be CLEAN)', post(FORT,
    "It's closed Tuesday and Wednesday, so plan your visit for Thursday through Monday instead."), 0],
  ['FP-closed-range-before-day (should be CLEAN)', post(
    ['Monday: Closed', 'Tuesday: Closed', 'Wednesday: Closed', 'Thursday: 11:00 AM - 4:00 PM', 'Friday: 11:00 AM - 4:00 PM', 'Saturday: 11:00 AM - 4:00 PM', 'Sunday: Closed'],
    "It's closed Sunday through Wednesday, so plan your LA itinerary around that narrow window."), 0],
  ['TP-suggest-closed-day (must FLAG)', post(VEGAS,
    'A Tuesday morning visit is the quietest way to see the gardens.'), 1],
  // 08-10 lyon-temple-du-change: 주말만 여는 곳의 정상 본문 —
  //   "- **Saturday**, 3:00–6:00 PM\n- **Sunday**, 10:00–12:30 PM\n\nClosed
  //   the rest of the week." 목록의 Sunday와 다음 문단의 Closed가 마침표 없이
  //   이어져 "일요일 휴관 주장"으로 오탐 → 발행 당일 격리, 수리기는 고칠 게
  //   없었다. 줄바꿈=주장 경계 + "닫는 대상을 스스로 명시한 closed"는 앞
  //   요일과 짝짓지 않는다.
  ['FP-lyon-rest-of-week (should be CLEAN)', post(
    ['Monday: Closed', 'Tuesday: Closed', 'Wednesday: Closed', 'Thursday: Closed', 'Friday: Closed',
     'Saturday: 3:00 – 6:00 PM', 'Sunday: 10:00 AM – 12:30 PM'],
    "It's open only:\n- **Saturday**, 3:00–6:00 PM\n- **Sunday**, 10:00–12:30 PM\n\nClosed the rest of the week. Because the opening window is so narrow, check the schedule first."), 0],
  // 같은 문장 안에 이어져도(줄바꿈 없이) closed가 대상을 스스로 말하면 무죄.
  ['FP-same-sentence-rest-of-week (should be CLEAN)', post(
    ['Monday: Closed', 'Tuesday: Closed', 'Wednesday: Closed', 'Thursday: Closed', 'Friday: Closed',
     'Saturday: 3:00 – 6:00 PM', 'Sunday: 10:00 AM – 12:30 PM'],
    'It is open Saturday afternoons and Sunday mornings and closed the rest of the week, so plan around the weekend.'), 0],
  // 진짜 모순은 여전히 잡혀야 한다: 사실상자엔 일요일이 열려 있는데 본문이
  // "closed Sunday"라고 주장하는 경우.
  ['TP-closed-sunday-still-flags (must FLAG)', post(VEGAS,
    'Note that the gardens are closed Sunday, so weekend visitors should aim for Saturday.'), 1],
  // 08-14 브로모: "…(4:30pm Fridays) and is closed weekends…" — 'weekends'는
  // 토·일 휴관 주장인데 요일 규칙들 눈에는 안 보여서, strip이 남긴 closed가
  // 앞의 Friday와 짝지어져 "금요일 휴관 주장" 오탐 → 발행 당일 격리, 수리기는
  // 고칠 게 없었다. weekends를 두 요일로 풀어 쓰면 기존 규칙이 그대로 처리한다.
  ['FP-bromo-closed-weekends (should be CLEAN)', post(
    ['Monday: 7:30 AM – 4:00 PM', 'Tuesday: 7:30 AM – 4:00 PM', 'Wednesday: 7:30 AM – 4:00 PM',
     'Thursday: 7:30 AM – 4:00 PM', 'Friday: 7:30 AM – 4:30 PM', 'Saturday: Closed', 'Sunday: Closed'],
    'The park itself runs 7:30am to 4pm (4:30pm Fridays) and is closed weekends for entry, so plan a weekday date.'), 0],
  // 역방향: 사실상자엔 토요일이 열려 있는데 본문이 "closed weekends"라고
  // 주장하면 이제는 토·일 각각의 휴관 주장으로 읽혀 잡혀야 한다.
  ['TP-closed-weekends-but-open (must FLAG)', post(WEEK_OPEN_MON,
    'The market is closed weekends, so come on a weekday morning instead.'), 1],
  // 08-14 저녁, 위 브로모 수리의 역풍(고아 해군항공박물관). 'weekends'를 무조건
  // 두 요일로 풀어 쓰면, 휴관과 아무 상관 없이 **다른 동사의 주어**로 쓰인
  // weekends까지 요일이 되어 앞의 휴관 목록에 흡수된다:
  //   "closed Mondays, and weekends fill up between 11am and 5pm"
  //   → "closed Mondays, and Saturday and Sunday fill up…" → 목록 규칙이 토·일도 휴관으로.
  // SCOPE_SHIFT는 요일 뒤 **명사**(hours·crowds…)만 보므로 동사(fill up·get busy)는 못 막는다.
  // 그래서 치환은 closed 바로 뒤(부사만 사이에 둔) weekends에만 적용한다.
  ['FP-goa-weekends-fill-up (should be CLEAN)', post(PALACE,
    "It's closed Mondays, and weekends fill up between 11am and 5pm, so aim for a weekday morning right after the 9:30am opening."), 0],
  // 같은 모양의 다른 동사. 요일이 자기 술어를 가지면 휴관 주장이 아니다.
  ['FP-weekends-get-busy (should be CLEAN)', post(PALACE,
    'The museum is closed Mondays, and weekends get busy between 11am and 5pm.'), 0],
  // 'closed on weekends' — 부사 on이 끼어도 진짜 휴관 주장은 계속 잡혀야 한다.
  ['TP-closed-on-weekends (must FLAG)', post(WEEK_OPEN_MON,
    'The office is closed on weekends, so plan a weekday visit.'), 1],
  // 08-17 닥시네스와르: 점심 휴식(12:30~15:30)이 있는 사원. "arriving at 1pm
  // means a locked gate"는 부정어가 시각 뒤에 오는 정확한 경고 — 발행 당일
  // 격리됐고 수리기는 고칠 게 없었다. 앞 80자만 보던 규칙에 뒤 90자를 추가.
  ['FP-time-then-consequence (should be CLEAN)', post(SPLIT_DAY,
    'The temple keeps a split schedule: 5:00 AM to 12:30 PM, then 3:30 to 7:30 PM. Plan around that gap — arriving at 1pm means a locked gate and a two-hour wait.'), 0],
  // 역방향: 같은 시간표에 "1pm에 오라"는 진짜 잘못된 권유는 여전히 잡혀야.
  ['TP-recommends-closed-hour (must FLAG)', post(SPLIT_DAY,
    'The quietest time to wander the courtyard is around 1pm, when the tour groups have left.'), 1],
  // 부정된 휴무는 안심 문장 — "no awkward closed-Monday surprise" (부하라 타워, 08-20).
  ['FP-negated-closure (should be CLEAN)', post(['Monday: 8:00 AM – 10:00 PM', 'Tuesday: 8:00 AM – 10:00 PM'],
    "The tower is open every day, 8am to 10pm, so there's no awkward closed-Monday surprise to plan around."), 0],
  // 역방향: 진짜 closed-Monday 주장은 여전히 잡는다.
  ['TP-real-closed-claim (must FLAG)', post(['Monday: 8:00 AM – 10:00 PM'],
    'Note that it is closed Monday, so plan your visit for another day.'), 1],
  // 09-10 량이미술관: 'open Monday to Friday, 10am to 6pm, and closed all weekend' —
  // 부사 목록에 맨 all 이 없어 closed all weekend 의 weekend 가 두 요일로 풀리지 않았고,
  // strip 이 남긴 closed 가 바로 앞의 Friday 와 짝지어져 '금요일 휴관' 오탐이 됐다.
  // 게이트가 격리했고 수리기는 고칠 게 없어 매일 밤 같은 줄을 다시 찍었다 —
  // 08-14 브로모와 완전히 같은 모양이고, 빠진 것은 부사 하나뿐이었다.
  ['FP-closed-all-weekend (should be CLEAN)', post(['Monday: 10:00 AM – 6:00 PM', 'Tuesday: 10:00 AM – 6:00 PM', 'Wednesday: 10:00 AM – 6:00 PM',
     'Thursday: 10:00 AM – 6:00 PM', 'Friday: 10:00 AM – 6:00 PM', 'Saturday: Closed', 'Sunday: Closed'],
    'It is open Monday to Friday, 10am to 6pm, and closed all weekend, so plan a weekday visit.'), 0],
  ['FP-closed-the-whole-weekend (should be CLEAN)', post(['Monday: 10:00 AM – 6:00 PM', 'Tuesday: 10:00 AM – 6:00 PM', 'Wednesday: 10:00 AM – 6:00 PM',
     'Thursday: 10:00 AM – 6:00 PM', 'Friday: 10:00 AM – 6:00 PM', 'Saturday: Closed', 'Sunday: Closed'],
    'It runs Monday to Friday, 10am to 6pm, and is closed the whole weekend.'), 0],
  // 09-14 칸 라 말메종: "1:15pm 에 바로 들어갈 거라 기대하고 가면 거리에 서 있게 된다" —
  // 점심 휴관을 경고하는 정확한 문장. 기대 + 반전이 한 문장에 있을 때만 통과시킨다.
  ['FP-frustrated-expectation (should be CLEAN)', post(SPLIT_DAY,
    "The midday closure catches people off guard. If you arrive at 1pm expecting to walk straight in, you'll be standing outside instead."), 0],
  // 역방향: 반전 없는 "expecting" 은 여전히 권유다.
  ['TP-expecting-without-reversal (must FLAG)', post(SPLIT_DAY,
    'Arrive at 1pm expecting a short queue and an easy wander through the courtyard.'), 1],
  // 역방향: 사실상자가 주말에 열려 있는데 본문이 closed all weekend 라면 계속 잡아야 한다.
  ['TP-closed-all-weekend-but-open (must FLAG)', post(WEEK_OPEN_MON,
    'The market is closed all weekend, so come on a weekday morning instead.'), 1],
  // 09-20 페레즈미술관: 불릿 "- Tuesday and Wednesday: closed entirely" 바로 다음
  // 문단이 "Weekends draw the heaviest crowds…" 로 시작한다. 부사 구간이 줄바꿈을
  // 넘어가는 바람에 주말 치환이 붙어 "closed … Saturday and Sunday" 가 됐고,
  // 사실상자와 완벽히 일치하는 글이 격리됐다. 주장은 줄을 넘지 않는다.
  ['FP-closed-bullet-then-new-paragraph-weekends (should be CLEAN)', post(PAMM,
    ['- Monday, Friday, Saturday, Sunday: 11am-6pm',
     '- Tuesday and Wednesday: closed entirely',
     '',
     'Weekends draw the heaviest crowds, with 11am to 6pm on Saturday and Sunday consistently busy.'].join(String.fromCharCode(10))), 0],
  // 역방향: 같은 줄에 붙어 있으면 그건 진짜 주말 휴무 주장이다.
  ['TP-closed-weekends-same-line (must FLAG)', post(WEEK_OPEN_MON,
    'The hall is closed entirely weekends, so plan a weekday visit.'), 1],
  // 09-20 프놈펜 리버사이드: "closed to cars" 는 차량 통제이지 영업시간이 아니다.
  // 토·일에 열려 있다고 말하는 문장이 토·일 휴무 주장으로 읽혔다.
  ['FP-closed-to-cars (should be CLEAN)', post(WEEK_OPEN_MON,
    "On a Saturday or Sunday you'll find the section that's closed to cars."), 0],
  // 역방향: "closed to the public" 은 진짜 휴무 주장이다.
  ['TP-closed-to-the-public (must FLAG)', post(WEEK_OPEN_MON,
    'The garden is closed to the public on Sunday, so come another day.'), 1],

  // ── 2026-09-24: 한 번의 발행에서 맞게 쓴 시장 글 세 편이 격리됐다 ──
  // (i) 다른 장소가 주어인 휴무 — 아그라 바자르: "타지마할이 금요일에 닫는다".
  ['FP-other-place-subject-taj (should be CLEAN)', post(AGRA,
    'It opens Sunday through Friday. It is closed on Saturday. The Taj Mahal itself is closed on Fridays, so Friday is a natural day for shopping here, and on Fridays, when the Taj is closed, the lanes are quieter.', 'Agra Bazaar'), 0],
  // 역방향: 주어가 이 가게 이름이면 진짜 주장이다.
  ['TP-venue-name-subject (must FLAG)', post(AGRA,
    'Agra Bazaar is closed on Fridays, so plan around it.', 'Agra Bazaar'), 1],
  // 역방향: 대명사 주어는 이 가게다 — 걸러내면 안 된다.
  ['TP-pronoun-subject (must FLAG)', post(AGRA,
    'It is closed on Fridays, so plan around it.', 'Agra Bazaar'), 1],
  // (ii) 반나절 영업일 — 하장 시장: 월요일은 오전만.
  ['FP-short-day-afternoon (should be CLEAN)', post(HAGIANG,
    'Monday is the one that catches people out. If you arrive on the afternoon bus from Hanoi on a Monday, the market will already be closed.'), 0],
  // 역방향: 짧은 날이라도 "closed on Mondays" 라고 못박으면 틀린 주장이다.
  ['TP-short-day-direct (must FLAG)', post(HAGIANG,
    'The market is closed on Mondays, so come another day.'), 1],
  // (iii) 확인 권유 — 포틀랜드 토요시장: "일요일에 가려면 먼저 공식 사이트를 확인하라".
  ['FP-check-before-sunday-visit (should be CLEAN)', post(PORTLAND,
    'It used to run Sundays as well and some listings still say so, so check the official site before planning a Sunday visit.'), 0],
  // 역방향: 닫힌 날을 권하면 여전히 잡는다.
  ['TP-recommend-closed-sunday (must FLAG)', post(PORTLAND,
    'Sunday is the best day to visit, when the stalls are fullest.'), 1],
  // 코덱스 검토(09-24)가 찾은 구멍 셋 — 예외가 진짜 모순까지 숨기면 안 된다.
  // 다른 장소 절을 지울 때 뒤따르는 이 가게의 절까지 지우면 안 된다.
  ['TP-venue-clause-after-other-place (must FLAG)', post(AGRA,
    'The Taj Mahal is closed on Fridays, and the bazaar is closed on Sundays.', 'Agra Bazaar'), 1],
  // "They" 는 이 가게다.
  ['TP-they-subject (must FLAG)', post(AGRA,
    'They are closed on Fridays.', 'Agra Bazaar'), 1],
  // 문장 첫 단어라 대문자일 뿐인 일반명사도 이 가게다.
  ['TP-sentence-start-common-noun (must FLAG)', post(AGRA,
    'Stalls are closed on Fridays.', 'Agra Bazaar'), 1],
  // 다른 장소의 요일 나열은 통째로 그 장소 몫이다.
  ['FP-other-place-day-list (should be CLEAN)', post(AGRA,
    'The Taj Mahal is closed on Fridays and Sundays, which makes those good bazaar days.', 'Agra Bazaar'), 0],
  // 짧은 날이라도 "하루 종일 닫는다" 는 하루 주장이다.
  ['TP-short-day-all-day (must FLAG)', post(HAGIANG,
    'On Monday the market is closed all day.'), 1],
  // 코덱스 2차: 시간 단어가 다른 절(조언)에 있으면 여전히 하루 주장이다.
  ['TP-short-day-time-in-other-clause (must FLAG)', post(HAGIANG,
    'On Monday the market is closed; come back tomorrow morning.'), 1],
  // 코덱스 2차: 느낌표도 문장 끝이다 — 다른 장소 문장을 지우다 다음 문장까지 먹으면 안 된다.
  ['TP-exclamation-ends-other-place (must FLAG)', post(AGRA,
    'The Taj Mahal is closed on Fridays! On Sunday the bazaar is closed.', 'Agra Bazaar'), 1],
  // 09-25 오스틴 뮬러 파머스 마켓(일요일만 영업): "나머지 엿새는 닫는다" 를 일요일 휴무로 읽었다.
  ['FP-closed-the-other-six-days (should be CLEAN)', post(MUELLER,
    'The market opens only on Sundays, from 10am to 2pm, and it\'s closed the other six days.'), 0],
  ['FP-closed-the-remaining-days (should be CLEAN)', post(MUELLER,
    'It runs on Sundays and stays closed on the remaining days of the week.'), 0],
  // 역방향: 이 가게가 일요일에 닫는다고 못박으면 여전히 잡는다.
  ['TP-sunday-only-market-said-closed-sunday (must FLAG)', post(MUELLER,
    'It is closed on Sundays, and the other six days it opens at 9am.'), 1],
  // 역방향(코덱스): "나머지 엿새, 월요일 포함" 은 다시 요일을 짚는다 — 월요일이 열려 있으면 잡는다.
  ['TP-other-days-including-open-day (must FLAG)', post(AGRA,
    'The bazaar opens Sundays and is closed the other six days, including Monday.', 'Agra Bazaar'), 1],
  // 10-12 몽골·호주·멕시코·UAE 4편이 맞는 문장으로 격리돼 한 번도 공개되지 못했다.
  // (1) "closed at weekends" — at 이 끼면 주말이 두 요일로 안 풀려 앞의 금요일과 짝지어졌다.
  ['FP-weekdays-then-closed-at-weekends (should be CLEAN)', post(WEEKDAYS_ONLY,
    'Its visitor centre currently opens Monday to Friday, 8:30am–5:30pm, and is closed at weekends, so plan a weekday trip.'), 0],
  ['TP-closed-at-weekends-but-open (must FLAG)', post(FORT, 'The fort is closed at weekends.'), 1],
  // (2) 휴무 요일 목록 뒤에 ", and 토요일 from/between …" 이 오면 토요일은 새 절의 주어다.
  ['FP-closed-list-then-day-from-hours (should be CLEAN)', post(TEMPLE_SUN_MON,
    'It is closed Sundays and Mondays, and Saturdays from 8am to 7pm are the busiest stretch, so a weekday visit works better.'), 0],
  ['FP-closed-sunday-then-saturday-between (should be CLEAN)', post(PARROQUIA,
    'It is listed as closed on Sunday, and Saturday between 10am and 2pm is the busiest stretch to avoid.'), 0],
  ['TP-closed-list-really-includes-open-day (must FLAG)', post(TEMPLE_SUN_MON,
    'It is closed Sundays, Mondays and Saturdays.'), 1],
  // (3) 낮 휴식이 있는 날의 "오후 1시에 가면 닫혀 있다" 는 시간 이야기다.
  ['FP-midday-break-clock-time (should be CLEAN)', post(MIDDAY_BREAK_FRI,
    'Turn up at 1pm on a Friday and the gates will be closed.'), 0],
  // 검증 에이전트(10-12): 위 세 수정이 진짜 휴무를 놓치거나 새 오탐을 만들지 않는가.
  ['TP-closed-sundays-until-further-notice (must FLAG)', post(FORT, 'The fort is closed Sundays until further notice.'), 1],
  ['TP-closed-mondays-and-tuesdays-from-a-date (must FLAG)', post(FORT, 'It is closed Mondays and Tuesdays from 1 November.'), 1],
  ['FP-closed-for-weekend-markets (should be CLEAN)', post(FORT, 'The road is closed for weekend markets.'), 0],
  ['FP-closed-during-the-weekend-festival (should be CLEAN)', post(FORT, 'The square is closed during the weekend festival, so plan around it.'), 0],
  ['TP-closed-over-the-weekend-open (must FLAG)', post(FORT, 'The fort is closed over the weekend.'), 1],
  ['TP-split-day-restaurant-closed-monday-with-time-word (must FLAG)', post(LUNCH_DINNER,
    'Don\'t come on a Monday: the restaurant is closed and doesn\'t reopen until Tuesday at 11:30am.'), 1],
  ['TP-split-day-closed-monday-evenings-elsewhere (must FLAG)', post(LUNCH_DINNER,
    'Mondays the place is closed — evenings the rest of the week are busy.'), 1],
  // (4) 목록 끝 '**Sunday:** closed' 와 다음 문단 첫머리 'Saturday is…' 는 한 주장이 아니다.
  ['FP-closed-list-end-then-next-paragraph-day (should be CLEAN)', post(PARROQUIA,
    '- **Saturday:** 9am to 2pm only\n- **Sunday:** closed\n\nSaturday is the day to be careful.'), 0],
  ['TP-midday-break-day-said-closed (must FLAG)', post(MIDDAY_BREAK_FRI,
    'The village is closed on Fridays.'), 1],
  // (5) 10-12 고라쿠엔·데시마: 구글 영업시간은 '지금 계절' 하나뿐. 월 범위로 못박은
  //     문장의 시각은 다른 계절의 사실이다 — 오탐이면 refresh 수리기가 거짓으로 고친다.
  ['FP-seasonal-hours-month-day-range (should be CLEAN)', post(KORAKUEN_OCT,
    'The garden opens 7:30am–6pm from March 20 to September 30 and 8am–5pm from October 1 to March 19.'), 0],
  ['FP-seasonal-hours-month-range (should be CLEAN)', post(KORAKUEN_OCT,
    'It opens 10am–6pm from March to September and 8am–5pm from October to February.'), 0],
  ['TP-out-of-hours-time-no-season (must FLAG)', post(KORAKUEN_OCT,
    'Arrive at 7am for the quietest paths.'), 1],
  ['TP-single-month-is-not-a-season (must FLAG)', post(KORAKUEN_OCT,
    'In March, arrive at 7am for the plum blossoms.'), 1],
  ['TP-season-in-other-sentence-does-not-excuse (must FLAG)', post(KORAKUEN_OCT,
    'Hours change from March to September. Arrive at 7am for the quietest paths.'), 1],
  // The range pins only its own clause (Codex review, 10-15).
  ['TP-season-in-other-clause-does-not-excuse (must FLAG)', post(KORAKUEN_OCT,
    'From March 20 to September 30, gates open at 7:30am; arrive at 7am for photos.'), 1],
  ['FP-between-two-months (must PASS)', post(KORAKUEN_OCT,
    'Open seven days a week, from 7:30am to 6pm between 20 March and 30 September. Gates open at 7am between mid-April and the end of August.'), 0],
  ['TP-between-two-times-in-a-month (must FLAG)', post(KORAKUEN_OCT,
    'Come between 7am and 9am in March.'), 1],
  ['FP-season-clause-time (must PASS)', post(KORAKUEN_OCT,
    'From March 20 to September 30, gates open at 7:30am; it is quieter then.'), 0],
];

// A person's reading outranks this audit until the table moves (2026-12-24: the
// repair "corrected" the closing day of the museum next door).
const READ = post(FORT, 'The museum next door is closed Sundays.');
const day = new Date().toISOString().slice(0, 10);
const read = [
  ['nobody read it (must FLAG)', { checked: {}, moved: {} }, 1],
  ['read by a person, hours as they were (should be CLEAN)', { checked: { fort: day }, moved: {} }, 0],
  ['read by a person, table moved since (must FLAG)', { checked: { fort: day }, moved: { 'fort.md': { was: SPLIT_DAY } } }, 1],
  ['read by a person, first hours came since (should be CLEAN)', { checked: { fort: day }, moved: { 'fort.md': { was: [] } } }, 0],
  ['read by a person, first hours came and moved (should be CLEAN)', { checked: { fort: day }, moved: { 'fort.md': { was: [], also: [SPLIT_DAY] } } }, 0],
  ['nobody read it, first hours came (must FLAG)', { checked: {}, moved: { 'fort.md': { was: [] } } }, 1],
  ['read two years ago (must FLAG)', { checked: { fort: '2024-01-01' }, moved: {} }, 1],
  ['another guide was read (must FLAG)', { checked: { castle: day }, moved: {} }, 1],
  // 2027-01-03: the hours came from the venue's page, one other sentence could not be proved (data/hours-checked.json)
  ['only its hours were read (should be CLEAN)', { checked: {}, hours: { fort: day }, moved: {} }, 0],
  ['only its hours were read, table moved since (must FLAG)', { checked: {}, hours: { fort: day }, moved: { 'fort.md': { was: SPLIT_DAY } } }, 1],
  ['only the hours of another guide were read (must FLAG)', { checked: {}, hours: { castle: day }, moved: {} }, 1],
];

let fail = 0;
for (const [name, known, want] of read) {
  const got = hoursFindings('fort', READ, known);
  const ok = want ? got.length >= want : got.length === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) fail++;
}
for (const [name, raw, wantMin] of cases) {
  const got = hoursProblems(raw);
  const ok = wantMin === 0 ? got.length === 0 : got.length >= wantMin;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${got.length ? ' — ' + got.join(' | ') : ''}`);
  if (!ok) fail++;
}
process.exit(fail ? 1 : 0);

