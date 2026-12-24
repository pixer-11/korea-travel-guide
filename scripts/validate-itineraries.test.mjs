// Tests for scripts/validate-itineraries.mjs — spawns the script as a real
// subprocess (execFileSync) against fixture directories and asserts exit codes,
// same pattern as this repo's other CLI-gate tests.
//
//   node --test scripts/validate-itineraries.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateI18nEntry, validateItineraryData } from './validate-itineraries.mjs';
import { itineraryTextHash } from './lib/itinerary-file.mjs';

const SCRIPT = fileURLToPath(new URL('./validate-itineraries.mjs', import.meta.url));
const fixture = (name) => fileURLToPath(new URL(`./lib/itinerary-fixtures/${name}`, import.meta.url));
const GOOD_FIXTURE = fixture('good');
const BAD_FIXTURE = fixture('bad');

function runFixture(dir) {
  try {
    const out = execFileSync('node', [SCRIPT, `--fixture=${dir}`], { encoding: 'utf8', stdio: 'pipe' });
    return { status: 0, out };
  } catch (err) {
    return { status: err.status, out: err.stdout };
  }
}

test('GOOD fixture exits 0 (clean itinerary + matching translation)', () => {
  const { status, out } = runFixture(GOOD_FIXTURE);
  assert.equal(status, 0, out);
  assert.match(out, /clean/);
});

test('GOOD fixture does not flag a venue name containing a digit as a prose leak', () => {
  // "Cafe 3 Stripes" appears in the lunch stop's `why` field in the fixture —
  // it must not trip the price/clock-time prose-leak scan.
  const { out } = runFixture(GOOD_FIXTURE);
  assert.doesNotMatch(out, /PROSE-LEAK/);
});

test('GOOD fixture does not false-positive on checks 3/4 (area claim attested by a stop\'s address)', () => {
  // The fixture's day intro names "Jongno-gu" and the palace stop's
  // place.address literally contains "Jongno-gu" — this is the "legitimate
  // prose that names an area a stop IS actually in" case round 2 explicitly
  // asked to guard against false-positiving on.
  const { status, out } = runFixture(GOOD_FIXTURE);
  assert.equal(status, 0, out);
  assert.doesNotMatch(out, /AREA-CLAIM-UNSUPPORTED/);
  assert.doesNotMatch(out, /UNIVERSAL-AREA-CLAIM/);
});

test('BAD fixture (duplicate slug + over-budget day) exits 1', () => {
  const { status, out } = runFixture(BAD_FIXTURE);
  assert.equal(status, 1);
  assert.match(out, /DUPLICATE-SLUG/);
  assert.match(out, /DAY-BUDGET-EXCEEDED/);
});

test('real content dirs run to completion and produce a well-formed report', () => {
  // NOT asserting exit 0 here: round 2 added checks the real launch-city
  // files (tokyo/seoul/bangkok) are still catching up to as they get
  // regenerated (see task-4 report, "Round 2", for the exact issue list this
  // run produced at the time these checks were added) — a failing exit code
  // is an expected, valid outcome right now, not a test bug. What this test
  // actually guarantees is that the script runs to completion against real
  // content and prints a well-formed report either way, rather than crashing.
  let out;
  try {
    out = execFileSync('node', [SCRIPT], { encoding: 'utf8', stdio: 'pipe' });
  } catch (err) {
    out = err.stdout;
  }
  assert.match(out, /^(✓|❌)/);
});

// ── round 2 (2026-07-28): one BAD fixture per new check ─────────────────────
// Each fixture below isolates its one target defect — a minimal 1-day, 3-stop
// itinerary that's otherwise clean, so the assertion is unambiguous.

test('bad-stop-count fixture: STOP-COUNT-CLAIM fires when FAQ claims a stop count the day doesn\'t have', () => {
  const { status, out } = runFixture(fixture('bad-stop-count'));
  assert.equal(status, 1);
  assert.match(out, /STOP-COUNT-CLAIM/);
  assert.match(out, /claims "four stops" but per-day stop counts are \[3\]/);
});

test('bad-duration fixture: DURATION-CONTRADICTION fires when why-text duration disagrees with dwellMin by >50%', () => {
  const { status, out } = runFixture(fixture('bad-duration'));
  assert.equal(status, 1);
  assert.match(out, /DURATION-CONTRADICTION/);
  assert.match(out, /"hour-long" \(~60 min\) but dwellMin is 150/);
});

test('bad-area-claim fixture: AREA-CLAIM-UNSUPPORTED fires when no stop attests a named area', () => {
  const { status, out } = runFixture(fixture('bad-area-claim'));
  assert.equal(status, 1);
  assert.match(out, /AREA-CLAIM-UNSUPPORTED/);
  assert.match(out, /"Fictional Quarter"/);
});

test('bad-universal-area fixture: UNIVERSAL-AREA-CLAIM fires when one stop of an "entirely in X" day isn\'t attested there', () => {
  const { status, out } = runFixture(fixture('bad-universal-area'));
  assert.equal(status, 1);
  assert.match(out, /UNIVERSAL-AREA-CLAIM/);
  assert.match(out, /Harborview/);
  assert.match(out, /"w-c"/);
  // The area IS attested by the OTHER two stops, so the weaker "at least one
  // stop attests it" check (3) must stay silent — only the universal check
  // (4), which requires EVERY stop to attest it, should fire.
  assert.doesNotMatch(out, /AREA-CLAIM-UNSUPPORTED/);
});

test('bad-slot-conflict fixture: SLOT-TIME-CONFLICT fires when an evening-only venue is slotted lunch', () => {
  const { status, out } = runFixture(fixture('bad-slot-conflict'));
  assert.equal(status, 1);
  assert.match(out, /SLOT-TIME-CONFLICT/);
  assert.match(out, /"v-b" reads as evening-only but is slotted "lunch"/);
});

test('bad-transit-minutes fixture: TRANSIT-MINUTES-PRESENT fires when a transit leg still carries a minutes value', () => {
  const { status, out } = runFixture(fixture('bad-transit-minutes'));
  assert.equal(status, 1);
  assert.match(out, /TRANSIT-MINUTES-PRESENT/);
  assert.match(out, /"u-b" walkToNext is transit but minutes=45/);
  // A non-null minutes on a transit leg is ALSO, legitimately, a LEG-STALE
  // mismatch (the solver always computes null there) — both checks firing on
  // the same underlying defect is expected overlap, not a bug.
  assert.match(out, /LEG-STALE/);
});

// ── round 3 (2026-07-28): staleness + implausible-day + rain-swap checks ────
// Real defect that motivated these: a src/lib/itinerary.mjs dwellMinutes()
// fix corrected Gyeongbokgung from a wrongly-parsed 30 min to a real 150 min,
// but seoul-3-days.md had already been generated with the old numbers — every
// stop's cached dwellMin was still the pre-fix under-count, day 3 totalled 90
// minutes for a full day, and validate-itineraries.mjs (pre-round-3) reported
// "clean" because nothing compared the file's numbers against what the solver
// computes from the source posts TODAY.

test('bad-dwell-stale fixture: DWELL-STALE fires when a stop\'s cached dwellMin disagrees with dwellMinutes(post) today', () => {
  const { status, out } = runFixture(fixture('bad-dwell-stale'));
  assert.equal(status, 1);
  assert.match(out, /DWELL-STALE/);
  assert.match(out, /"d-a" dwellMin is 30 but the source post computes 120 today/);
});

test('bad-leg-stale fixture: LEG-STALE fires when a cached walkToNext.km disagrees with walkLeg\(a,b\) today', () => {
  const { status, out } = runFixture(fixture('bad-leg-stale'));
  assert.equal(status, 1);
  assert.match(out, /LEG-STALE/);
  assert.match(out, /"l-a" walkToNext is km=1\.5\/minutes=20\/transit=false but the source posts compute km=2/);
});

test('bad-day-too-short fixture: DAY-TOTAL-TOO-SHORT fires when a day totals under the 4-hour floor', () => {
  const { status, out } = runFixture(fixture('bad-day-too-short'));
  assert.equal(status, 1);
  assert.match(out, /DAY-TOTAL-TOO-SHORT/);
  assert.match(out, /day 1 totals 230 min \(floor 240\)/);
});

test('bad-rain-swap fixture: RAIN-SWAP-IS-STOP fires when rainSwapSlug equals one of the day\'s own stop slugs', () => {
  const { status, out } = runFixture(fixture('bad-rain-swap'));
  assert.equal(status, 1);
  assert.match(out, /RAIN-SWAP-IS-STOP/);
  assert.match(out, /"e-a" is also a stop slug/);
});

test('RAIN-SWAP-DUPLICATE fires when the same rainSwapSlug is reused across two days', () => {
  // Unit-level (not a fixture dir) since it only needs validateItineraryData
  // directly — the postsById/postsList aren't relevant to this rule.
  const data = {
    city: 'Testcity', country: 'Testland', days: 2,
    title: 't', description: 'd', quickAnswer: 'q', faq: [],
    itinerary: [
      {
        label: 'Day 1', intro: 'Intro 1.',
        stops: [
          { slug: 'a', slot: 'morning', why: 'w', dwellMin: 120, walkToNext: null },
          { slug: 'b', slot: 'lunch', why: 'w', dwellMin: 60, walkToNext: null },
          { slug: 'c', slot: 'evening', why: 'w', dwellMin: 120, walkToNext: null },
        ],
        rainSwapSlug: 'z', // not a stop slug anywhere in the file
      },
      {
        label: 'Day 2', intro: 'Intro 2.',
        stops: [
          { slug: 'd', slot: 'morning', why: 'w', dwellMin: 120, walkToNext: null },
          { slug: 'e', slot: 'lunch', why: 'w', dwellMin: 60, walkToNext: null },
          { slug: 'f', slot: 'evening', why: 'w', dwellMin: 120, walkToNext: null },
        ],
        rainSwapSlug: 'z', // reuses day 1's rain swap
      },
    ],
    aiGenerated: true, draft: false,
  };
  const issues = validateItineraryData('test.md', data, new Map(), []);
  assert.ok(issues.some((i) => i.startsWith('RAIN-SWAP-DUPLICATE:')), `expected RAIN-SWAP-DUPLICATE, got: ${issues.join(' | ')}`);
  assert.ok(!issues.some((i) => i.startsWith('RAIN-SWAP-IS-STOP:')), `did not expect RAIN-SWAP-IS-STOP, got: ${issues.join(' | ')}`);
});

// ── validateI18nEntry: empty-string checks (fix round 1, minor) ────────────

test('validateI18nEntry: flags empty day label/intro and empty why', () => {
  const itById = new Map([['seoul-1-days', { stopsHash: 'h1' }]]);
  const data = {
    slug: 'seoul-1-days',
    sourceHash: 'h1',
    title: 't', description: 'd', quickAnswer: 'q', faq: [],
    days: [{ label: '', intro: '   ' }],
    whys: { 'seoul-x': '  ' },
    rainWhys: {},
  };
  const issues = validateI18nEntry('itineraries-i18n/ko/seoul-1-days.md', data, itById);
  assert.ok(issues.some((i) => i.startsWith('EMPTY-LABEL:')), `expected EMPTY-LABEL, got: ${issues.join(' | ')}`);
  assert.ok(issues.some((i) => i.startsWith('EMPTY-INTRO:')), `expected EMPTY-INTRO, got: ${issues.join(' | ')}`);
  assert.ok(issues.some((i) => i.startsWith('EMPTY-WHY:')), `expected EMPTY-WHY, got: ${issues.join(' | ')}`);
});

test('validateI18nEntry: non-empty label/intro/why produce no empty-string issues', () => {
  const itById = new Map([['seoul-1-days', { stopsHash: 'h1' }]]);
  const data = {
    slug: 'seoul-1-days',
    sourceHash: 'h1',
    title: 't', description: 'd', quickAnswer: 'q', faq: [],
    days: [{ label: 'A day', intro: 'Some intro.' }],
    whys: { 'seoul-x': 'A reason.' },
    rainWhys: {},
  };
  const issues = validateI18nEntry('itineraries-i18n/ko/seoul-1-days.md', data, itById);
  assert.deepEqual(issues.filter((i) => i.startsWith('EMPTY-')), []);
});

// ── 파킹된 일정의 번역 신선도 ────────────────────────────────
// 번역기는 draft 를 건너뛰므로, 파킹된 일정의 번역 해시는 파킹 시점에 멈춘다.
// 그것을 결함으로 보면 독자가 볼 수 없는 페이지 때문에 매일 밤 같은 경고가
// 네 건씩 쌓인다(2026-08-05 실제 발생). 재공개는 build → translate 순서라
// 같은 실행에서 갱신되므로 방치가 아니다.
test('parked (draft) itinerary: stale translation is not a defect', () => {
  const source = { slug: 'seoul-3-days', stopsHash: 'NEW', draft: true };
  const issues = validateI18nEntry('ko/seoul-3-days.md',
    { slug: 'seoul-3-days', sourceHash: 'OLD' }, new Map([['seoul-3-days', source]]));
  assert.equal(issues.filter((i) => i.startsWith('STALE-TRANSLATION')).length, 0);
});

test('live itinerary: stale translation IS a defect', () => {
  const source = { slug: 'tokyo-3-days', stopsHash: 'NEW', draft: false };
  const issues = validateI18nEntry('ko/tokyo-3-days.md',
    { slug: 'tokyo-3-days', sourceHash: 'OLD' }, new Map([['tokyo-3-days', source]]));
  assert.equal(issues.filter((i) => i.startsWith('STALE-TRANSLATION')).length, 1);
});

test('live itinerary with matching hash stays silent', () => {
  const source = { slug: 'tokyo-3-days', stopsHash: 'SAME', draft: false };
  const issues = validateI18nEntry('ko/tokyo-3-days.md',
    { slug: 'tokyo-3-days', sourceHash: 'SAME' }, new Map([['tokyo-3-days', source]]));
  assert.equal(issues.filter((i) => i.startsWith('STALE-TRANSLATION')).length, 0);
});

test('the English written again on the same plan makes its translations stale', () => {
  const source = { slug: 'tokyo-3-days', stopsHash: 'SAME', draft: false, title: 'New title' };
  const stale = (sourceText) => validateI18nEntry('ko/tokyo-3-days.md', { slug: 'tokyo-3-days', sourceHash: 'SAME', sourceText }, new Map([['tokyo-3-days', source]])).filter((i) => i.startsWith('STALE-TRANSLATION')).length;
  assert.equal(stale(itineraryTextHash({ ...source, title: 'Old title' })), 1);
  assert.equal(stale(itineraryTextHash(source)), 0);
  assert.equal(stale(undefined), 0); // made before 2026-12-25
});

// ── 왜 하루 제목은 문장형(sentence case)이어야 하는가 ─────────────────
// AREA-CLAIM-UNSUPPORTED 는 "대문자로 시작하는 단어 2개 이상이 연달아 나오면
// 그건 지역 이름 주장"이라는 휴리스틱이다. 그 전제는 산문이 문장형일 때만
// 성립한다 — 제목형(Title Case)으로 쓰면 "Riverside Museums" 같은 평범한
// 묘사구가 전부 지어낸 지역명으로 읽힌다. 서울 5일 일정표가 2026-09-21
// 하루에 두 번 이 이유로 거절됐고("Han-side Museums", "Riverside Museums",
// "Industrial Alleyways"), 살아남아 배포된 51개 라벨은 전부 문장형이었다.
// 즉 생존편향이었지 규칙이 아니었다 — 이 테스트가 그 결합을 고정한다.
const caseFixture = (label) => ({
  city: 'Seoul', country: 'South Korea', days: 1,
  title: 't', description: 'd', quickAnswer: 'q', faq: [],
  itinerary: [{
    label, intro: 'A day among the city\'s collections.',
    stops: [
      { slug: 'a', slot: 'morning', why: 'w', dwellMin: 120, walkToNext: null },
      { slug: 'b', slot: 'lunch', why: 'w', dwellMin: 60, walkToNext: null },
      { slug: 'c', slot: 'evening', why: 'w', dwellMin: 120, walkToNext: null },
    ],
    rainSwapSlug: null,
  }],
  aiGenerated: true, draft: false,
});
const museumPosts = new Map(['a', 'b', 'c'].map((slug) => [slug, {
  data: { title: `Stop ${slug}`, description: 'One of the riverside museums along the Han.', place: { address: 'Yongsan-gu, Seoul' } },
  body: 'A museum by the river.',
}]));

test('AREA-CLAIM: a Title-Cased descriptive day label reads as an invented area name', () => {
  const issues = validateItineraryData('seoul-5-days.md', caseFixture('Namsan Heights to Riverside Museums'), museumPosts, []);
  const area = issues.filter((i) => i.startsWith('AREA-CLAIM-UNSUPPORTED'));
  assert.equal(area.length, 1, issues.join('\n'));
  assert.match(area[0], /Riverside Museums/);
});

test('AREA-CLAIM: the same label in sentence case is clean (the house style, now prompted for)', () => {
  const issues = validateItineraryData('seoul-5-days.md', caseFixture('Namsan heights to riverside museums'), museumPosts, []);
  assert.deepEqual(issues.filter((i) => i.startsWith('AREA-CLAIM-UNSUPPORTED')), []);
});

// ── STOP-MISPLACED: the plan arrives when the door is shut (2026-12-25) ────
// 43 of 412 stops were labelled with a part of the day in which they are shut, and every
// check above passed them. The rules are the solver's own (src/lib/itinerary.mjs).
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayPosts = [
  ['museum', 'attraction', '10:00 AM – 5:00 PM'], ['kitchen', 'restaurant', '11:00 AM – 9:00 PM'],
  ['tower', 'attraction', '10:00 AM – 10:00 PM'], ['bar', 'hidden-gem', '6:00 PM – 2:00 AM'],
].map(([id, category, hours]) => ({ id, body: '', data: { title: id, category, draft: false, place: { lat: 1, lng: 1, businessStatus: 'OPERATIONAL', openingHours: WEEK.map((d) => `${d}: ${hours}`) } } }));
const dayIssues = (stops, { draft = false, why = 'Go up for the view over the harbour.' } = {}) => validateItineraryData('test.md', {
  city: 'Testcity', country: 'Testland', days: 1, title: 't', description: 'd', quickAnswer: 'q', faq: [],
  itinerary: [{ label: 'A day', intro: 'Intro.', rainSwapSlug: null, stops: stops.map(([slug, slot]) => ({ slug, slot, why, dwellMin: 90, walkToNext: null })) }],
  aiGenerated: true, draft,
}, new Map(dayPosts.map((p) => [p.id, p])), dayPosts);
const misplaced = (issues) => issues.filter((i) => i.startsWith('STOP-MISPLACED')).map((i) => /stop "([\w-]+)"/.exec(i)[1]);

test('STOP-MISPLACED: a museum in the evening and a bar in the morning', () => {
  assert.deepEqual(misplaced(dayIssues([['tower', 'morning'], ['kitchen', 'lunch'], ['museum', 'evening']])), ['museum']);
  assert.deepEqual(misplaced(dayIssues([['bar', 'morning'], ['kitchen', 'lunch'], ['museum', 'afternoon']])), ['bar']);
});

test('STOP-MISPLACED: a day that works is left alone', () => {
  assert.deepEqual(misplaced(dayIssues([['museum', 'morning'], ['kitchen', 'lunch'], ['tower', 'afternoon'], ['bar', 'evening']])), []);
});

test('STOP-MISPLACED: silent where another check speaks, a stop without a guide or a parked page', () => {
  assert.deepEqual(misplaced(dayIssues([['gone', 'morning'], ['kitchen', 'lunch'], ['museum', 'evening']])), []);
  assert.deepEqual(misplaced(dayIssues([['tower', 'morning'], ['kitchen', 'lunch'], ['museum', 'evening']], { draft: true })), []);
});

test('EMPTY-WHY: "included as a stop on this route" is no reason', () => {
  const empty = (why) => dayIssues([['museum', 'morning'], ['kitchen', 'lunch'], ['tower', 'afternoon']], { why }).filter((i) => i.startsWith('EMPTY-WHY')).length;
  assert.equal(empty('An attraction rated 4.7 by visitors, included as a stop on this route.'), 3);
  assert.equal(empty('A recommended hidden-gem stop on this route.'), 3);
  assert.equal(empty('An attraction rated 4.7 by visitors.'), 3);
  assert.equal(empty('An attraction on the way.'), 3);
  assert.equal(empty('Go up for the view over the harbour.'), 0);
});

// ── WALK-CONTRADICTION: minutes of a walk are not minutes of a visit (2026-12-25) ──
// "Walk 14 minutes to Yoyogi Park" was refused as a 14-minute visit to a park the plan
// gives 90 minutes, while a walk of the wrong length would have passed unread.
const walkDay = (over = {}) => validateItineraryData('test.md', {
  city: 'Testcity', country: 'Testland', days: 3, title: 't', description: 'd', quickAnswer: 'q', faq: [],
  itinerary: [{ label: 'A day', intro: over.intro ?? 'Intro.', rainSwapSlug: null, stops: [
    { slug: 'museum', slot: 'morning', why: over.first ?? 'Go in for the prints.', dwellMin: 90, walkToNext: { km: 1, minutes: 14, transit: false } },
    { slug: 'kitchen', slot: 'lunch', why: over.lunch ?? 'Order the soup.', dwellMin: 60, walkToNext: { km: 0.7, minutes: 9, transit: false } },
    { slug: 'tower', slot: 'afternoon', why: over.last ?? 'Go up for the view.', dwellMin: 90, walkToNext: { km: 5, minutes: null, transit: true } },
    { slug: 'bar', slot: 'evening', why: over.bar ?? 'Have a drink.', dwellMin: 90, walkToNext: null },
  ] }],
  aiGenerated: true, draft: false, ...over.top,
}, new Map(dayPosts.map((p) => [p.id, p])), dayPosts).filter((i) => /^(?:WALK|DURATION)-CONTRADICTION|^STOP-COUNT-CLAIM/.test(i)).map((i) => i.split(':')[0]);

test('WALK-CONTRADICTION: the walk the plan has, before or after the stop, is right', () => {
  for (const lunch of ['Walk 14 minutes from the museum and order the soup.', 'A 14-minute walk from the museum brings you here.', 'Order the soup, then walk nine minutes to the tower.', 'The museum is fourteen minutes away on foot.', 'It is about a 15-minute walk from the museum.']) assert.deepEqual(walkDay({ lunch }), [], lunch);
});

test('WALK-CONTRADICTION: a walk of another length, or of another pair of stops, is not', () => {
  assert.deepEqual(walkDay({ lunch: 'Walk 25 minutes from the museum and order the soup.' }), ['WALK-CONTRADICTION']);
  assert.deepEqual(walkDay({ first: 'From here it is a nine-minute walk to lunch.' }), ['WALK-CONTRADICTION']);
  assert.deepEqual(walkDay({ bar: 'A 20-minute walk from the tower brings you to the bar.' }), ['WALK-CONTRADICTION']);
});

test('WALK-CONTRADICTION: answers and intros may name any walk of the plan, or a day\'s walks together', () => {
  const faq = (a) => walkDay({ top: { faq: [{ q: 'How much walking is there?', a }] } });
  assert.deepEqual(faq('It is a 14-minute walk to lunch and nine minutes on foot to the tower.'), []);
  assert.deepEqual(faq('You walk for 23 minutes in all.'), []);
  assert.deepEqual(faq('It is a 40-minute walk to lunch.'), ['WALK-CONTRADICTION']);
  assert.deepEqual(walkDay({ intro: 'Lunch is a 30-minute walk away.' }), ['WALK-CONTRADICTION']);
});

test('WALK-CONTRADICTION: a sentence that names two stops is held to the way between them', () => {
  // Nine minutes is a leg of this day, but not this one.
  assert.deepEqual(walkDay({ lunch: 'Walk nine minutes from the museum and order the soup.' }), ['WALK-CONTRADICTION']);
  assert.deepEqual(walkDay({ last: 'It is a 14-minute walk from the kitchen.' }), ['WALK-CONTRADICTION']);
  const faq = (a) => walkDay({ top: { faq: [{ q: 'How far is it?', a }] } });
  assert.deepEqual(faq('It is nine minutes on foot from the museum to the kitchen.'), ['WALK-CONTRADICTION']);
  assert.deepEqual(faq('It is 14 minutes on foot from the museum to the kitchen, and nine minutes on foot from there to the tower.'), []);
  assert.deepEqual(faq('It is 23 minutes on foot from the museum to the tower.'), []);
  // Two legs together, said as if they were one.
  assert.deepEqual(faq('Lunch is a 23-minute walk away.'), ['WALK-CONTRADICTION']);
});

test('WALK-CONTRADICTION: two stops of one day are not judged by the walks of another', () => {
  // Another day has a five-minute leg; the way from the museum to the kitchen takes fourteen.
  const other = { label: 'B day', intro: 'Intro.', rainSwapSlug: null, stops: [
    { slug: 'house', slot: 'morning', why: 'Look at the tiles.', dwellMin: 120, walkToNext: { km: 0.4, minutes: 5, transit: false } },
    { slug: 'park', slot: 'afternoon', why: 'Sit by the pond.', dwellMin: 120, walkToNext: null },
  ] };
  const first = { label: 'A day', intro: 'Intro.', rainSwapSlug: null, stops: [
    { slug: 'museum', slot: 'morning', why: 'Go in for the prints.', dwellMin: 90, walkToNext: { km: 1, minutes: 14, transit: false } },
    { slug: 'kitchen', slot: 'lunch', why: 'Order the soup.', dwellMin: 60, walkToNext: null },
  ] };
  const quick = (quickAnswer) => walkDay({ top: { quickAnswer, itinerary: [first, other] } });
  assert.deepEqual(quick('The museum to the kitchen is a 5-minute walk.'), ['WALK-CONTRADICTION']);
  assert.deepEqual(quick('The museum to the kitchen is a 14-minute walk.'), []);
  assert.deepEqual(quick('One of the walks is a 5-minute walk.'), []);
  // "The tiled rooms" is the house, by a name its guide does not use.
  assert.deepEqual(quick('It is 14 minutes on foot from the museum to the kitchen and five minutes on foot from the tiled rooms to the pond.'), []);
});

test('a page the nightly run took down is not reported for the place it was taken down for', () => {
  const closed = dayPosts.map((p) => (p.id === 'tower' ? { ...p, data: { ...p.data, place: { ...p.data.place, businessStatus: 'CLOSED_PERMANENTLY' } } } : p)).filter((p) => p.id !== 'bar');
  const codes = (top) => validateItineraryData('test.md', { city: 'Testcity', country: 'Testland', days: 3, title: 't', description: 'd', quickAnswer: 'q', faq: [], itinerary: [{ label: 'A day', intro: 'Intro.', stops: ['museum', 'kitchen', 'tower', 'bar'].map((slug) => ({ slug, slot: 'afternoon', why: 'Go.', dwellMin: 90, walkToNext: null })) }], ...top }, new Map(closed.map((p) => [p.id, p])))
    .map((i) => i.split(':')[0]).filter((c) => /^(?:MISSING-POST|CLOSED-VENUE)$/.test(c));
  assert.deepEqual(codes({ draft: true, parked: true }), []);
  assert.deepEqual(codes({ draft: true }), ['CLOSED-VENUE', 'MISSING-POST']); // an editor's draft: worth knowing
  assert.deepEqual(codes({ draft: false }), ['CLOSED-VENUE', 'MISSING-POST']);
});

test('WALK-CONTRADICTION: a ride is neither a walk nor the length of the visit', () => {
  for (const last of ['The tower is 20 minutes away by train.', 'Take the 25-minute cable car ride up.', 'It is ten minutes by taxi.']) assert.deepEqual(walkDay({ last }), [], last);
  assert.deepEqual(walkDay({ last: 'It is 20 minutes away by foot.' }), ['WALK-CONTRADICTION']);
});

test('DURATION-CONTRADICTION: still reads the length of the visit beside a walk', () => {
  assert.deepEqual(walkDay({ last: 'Walk nine minutes from lunch and spend 20 minutes at the top.' }), ['DURATION-CONTRADICTION']);
  assert.deepEqual(walkDay({ last: 'Walk nine minutes from lunch and spend 90 minutes at the top.' }), []);
  for (const last of ['Spend 20 minutes in the tower.', 'Twenty minutes on the deck: 20 minutes by the window is enough.']) assert.deepEqual(walkDay({ last }), ['DURATION-CONTRADICTION'], last);
  for (const last of ['It is 20 minutes on the metro.', 'The tower is 20 minutes away by a local bus.']) assert.deepEqual(walkDay({ last }), [], last);
});

test('STOP-COUNT-CLAIM: part of the trip is not its length', () => {
  const quick = (quickAnswer) => walkDay({ top: { quickAnswer } });
  const faq = (a) => walkDay({ top: { faq: [{ q: 'How many days?', a }] } });
  assert.deepEqual(quick('Save the last two days for the coast.'), []);
  assert.deepEqual(faq('Give the temples two days.'), []);
  assert.deepEqual(faq('Over the next two days, take the train.'), []);
  assert.deepEqual(quick('This two-day itinerary starts at the museum.'), ['STOP-COUNT-CLAIM']);
  assert.deepEqual(faq('Two days in Testcity are enough.'), ['STOP-COUNT-CLAIM']);
  assert.deepEqual(faq('Give the temples four days.'), ['STOP-COUNT-CLAIM']);
});
