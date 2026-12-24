// How long does a visit take? Read from OUR OWN guide, in English.
//
// A guide mentions minutes many times before it ever says how long to stay: the walk from
// Exit 5, the queue at noon, "arrive twenty minutes early", "a half-day with the temple next
// door". The first reader took the first number that stood near a verb like "allow", so the
// Louvre was a 30-minute stop ("spend twenty minutes in the Egyptian antiquities first"), a
// breakfast counter four hours ("an easy anchor for a half-day loop") and a bar that never
// closes five ("a 24-hour kitchen"). 407 places in the itineraries were read again by hand
// and by Codex on 2026-12-25; 89 were wrong, nearly all of them of these kinds.
//
// So every duration in the text is found first, whatever its shape, and then judged by the
// sentence it stands in: does it say how long to stay HERE, or how long to get here, to wait,
// to see one corner, to do this place and two others?

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, 'twenty-five': 25, thirty: 30, 'thirty-five': 35, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90 };
const N = `(?:\\d+(?:\\.\\d+)?|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})`;
const num = (s) => (Number.isFinite(Number(s)) ? Number(s) : WORDS[s]);
const TO = '\\s*(?:-|–|—|to|or|and|and up to|up to)\\s*(?:about\\s+|around\\s+|roughly\\s+|over\\s+|a\\s+(?=half))?';
const MIN = '(?:\\s*-?\\s*min(?:ute)?s?\\b)';
const HOUR = '(?:\\s*-?\\s*h(?:ou)?rs?\\b)';
// One amount of time, in minutes. Order matters: the longer shapes first.
const ONE = [
  [new RegExp(`^(${N})\\s+and\\s+a\\s+half${HOUR}`), (m) => (num(m[1]) + 0.5) * 60],
  [new RegExp(`^(${N})${HOUR}\\s+and\\s+a\\s+(half|quarter)\\b`), (m) => num(m[1]) * 60 + (m[2] === 'half' ? 30 : 15)],
  [/^half\s+an\s+hour\b/, () => 30],
  [/^a\s+(?:full|good|solid)\s+hour\b/, () => 60],
  [/^three-quarters\s+of\s+an\s+hour\b/, () => 45],
  [new RegExp(`^(${N})${HOUR}`), (m) => num(m[1]) * 60],
  [new RegExp(`^(${N})${MIN}`), (m) => num(m[1])],
];
const RANGE = [
  [/^a\s+couple\s+of\s+hours\b/, () => [120, 120]],
  [/^a\s+few\s+hours\b/, () => [120, 180]],
  [/^several\s+hours\b/, () => [180, 180]],
  [/^an\s+hour\s+or\s+so\b/, () => [60, 60]],
  [/^(?:a\s+(?:full|solid|whole|good|comfortable|long|slow|relaxed)\s+|a\s+)?half(?:\s+a)?[\s-]day\b/, () => [240, 240]],
  [/^(?:an?\s+|the\s+)?(?:full|whole|entire)[\s-]day\b/, () => [360, 480]],
];
const BARE = new RegExp(`^(${N})(?:\\s+and\\s+a\\s+(half))?(?=${TO}(?:${N}|half))`);

/** Every amount of time in the text: { min, max, at, end }. */
export function durations(text) {
  const t = text.toLowerCase();
  const out = [];
  const start = new RegExp(`(?<![\\w.,:/-])(?:${N}|half|several|full|whole|entire|the\\s+(?:full|whole)|three-quarters)(?![\\w])`, 'g');
  let skip = 0;
  const amount = (s) => { for (const [re, f] of ONE) { const m = re.exec(s); if (m) return { v: f(m), len: m[0].length }; } return null; };
  for (const m of t.matchAll(start)) {
    if (m.index < skip) continue;
    const s = t.slice(m.index);
    let hit = null;
    for (const [re, f] of RANGE) { const r = re.exec(s); if (r) { const [a, b] = f(r); hit = { min: a, max: b, len: r[0].length, idiom: true }; break; } }
    if (!hit) {
      const one = amount(s);
      if (one) {
        hit = { min: one.v, max: one.v, len: one.len };
        const j = new RegExp(`^${TO}`).exec(s.slice(one.len));
        if (j && !/^\s*and\s*$/.test(j[0])) {
          const rest = s.slice(one.len + j[0].length);
          const two = amount(rest);
          const n = two ? null : new RegExp(`^(${N})\\b(?!\\s*(?:%|people|stops?|visits?))`).exec(rest);
          if (two && two.v >= one.v) hit = { min: one.v, max: two.v, len: one.len + j[0].length + two.len };
          else if (n && /hour/.test(s.slice(0, one.len)) && num(n[1]) * 60 > one.v) hit = { min: one.v, max: num(n[1]) * 60, len: one.len + j[0].length + n[0].length };
        }
      } else {
        const b = BARE.exec(s); // "2-3 hours", "one and a half to two hours", "30 to 45 minutes"
        if (b) {
          const j = new RegExp(`^${TO}`).exec(s.slice(b[0].length));
          const two = j && amount(s.slice(b[0].length + j[0].length));
          if (two) {
            const unit = two.v >= 60 && /h(?:ou)?r/.test(s.slice(b[0].length + j[0].length, b[0].length + j[0].length + two.len)) ? 60 : 1;
            const lo = (num(b[1]) + (b[2] ? 0.5 : 0)) * unit;
            if (lo <= two.v) hit = { min: lo, max: two.v, len: b[0].length + j[0].length + two.len };
          }
        }
      }
    }
    // "half a day (3-4 hours)": the figure in the brackets says what the phrase means here
    const said = hit?.idiom && /^\s*\((?:about|around|roughly)?\s*([^()]{3,30})\)/.exec(s.slice(hit.len));
    const inner = said && durations(said[1])[0];
    if (inner) hit = { min: inner.min, max: inner.max, len: hit.len + said[0].length };
    if (hit) { out.push({ min: hit.min, max: hit.max, at: m.index, end: m.index + hit.len }); skip = m.index + hit.len; }
  }
  return out;
}

// ── what the sentence says about it ─────────────────────────────────────────
// Getting here, waiting, timing: never the length of a visit.
const TRAVEL_AFTER = /^\s*(?:-\s*)?(?:[\w-]+\s+){0,2}?(?:walk\b(?!\s+(?:the|along|around|through|its|every|all|both|each))|walking\s+(?:from|to|north|south|east|west)|stroll\s+(?:from|to)|drive|ride|bus|train|taxi|cab|metro|subway|tram|ferry|boat|flight|transfer|hop|trip\s+(?:from|to|back|out)|uphill|downhill|on\s+foot|by\s+(?:bus|car|taxi|train|metro|subway|tram|bike|boat|ferry|cab|grab|road|rail|mrt|bts|mtr)|each\s+way|one\s+way|either\s+way|round\s+trip|away|out\s+of|heading|north\b|south\b|east\b|west\b|from\b(?!\s+(?:end|start|gate|door|entry)\s)|to\s+(?:reach|get\s+(?:to|there|here|in|up)|arrive))/;
const TIMING_AFTER = /^\s*(?:or\s+(?:more|less|so)\s+)?(?:before|early|earlier|ahead|in\s+advance|beforehand|later|late\b|ago|after\s+(?:opening|dark|sunset|sunrise|the\s+(?:doors|gates))|of\s+(?:sunset|sunrise|opening|closing)|either\s+side|notice|wait|queue|line\b|delay|apart|per\s|a\s+(?:day|week)|daily)/;
const WAIT_NEAR = /\b(?:queues?|queu(?:e|ing)|waits?|waiting|in\s+line|lines\s+(?:of|can|run|stretch)|security\s+(?:line|check|queue)|arriv(?:e|ing)|show\s+up|turn\s+up|opens?|clos(?:es|ing|ed)|last\s+(?:entry|admission|orders?)|every|traffic|commute|delay(?:s|ed)?|refund|cancel(?:s|led|lation)?|valid|pass(?:es)?\b|ticket\s+(?:lasts|covers)|slot|time\s+limit|(?:is|are|was|were|goes|go)\s+dark)\b/;
const TRAVEL_BEFORE = /\b(?:walk(?:ing|s)?|driv(?:e|es|ing)|rid(?:e|es|ing)|climb(?:ing|s)?|hik(?:e|es|ing)|bus(?:es)?|trains?|taxis?|cabs?|metro|subway|tram|ferry|boat|flight|transfer|journey|trip|commute|route|from\s+[\w' ]{2,40}|reach(?:es|ing)?|get(?:s|ting)?\s+(?:there|here|to|in|up)|depart|run\s+every|runs?\s+every|for\s+the\s+(?:approach|climb|walk|journey|ride|trip|bus|train|transfer))\s*(?:is|are|takes?|takes?\s+(?:about|around|roughly|only|just)|in|for|about|around|roughly|only|just|under|over|of|at|:|,|\(|well|another|a\s+good|a\s+further|\s)*$/;
// One part of the visit, or this visit and something else besides.
const PART_AFTER = /^[^.;]{0,24}?\b(?:just\s+for|for\s+(?:the\s+)?(?:approach|climb|walk\s+(?:up|there|back|in)|stairs|queue|ride)|alone\b|each\b|per\s+(?:floor|room|stop)|inside\s+the\s+\w+\s+first|first\b)/;
const PLUS = /\b(?:combin\w*|pair(?:ed|s|ing)?\s+(?:it|with|well)|together\s+with|along\s+with|alongside|as\s+part\s+of|add(?:-|\s)on|anchor|around\s+the\s+meal|(?:day|half-day)\s+(?:out|trip|loop|itinerary)|includ(?:es|ing)\s+(?:the\s+)?(?:travel|transport|transit|journey|drive|bus|ferry|cable\s+car|ride|walk\s+(?:there|from|up)|round)|round\s+trip|both|and\s+(?:the\s+)?neighbou?ring|lets?\s+you\s+add|if\s+you\s+add|nearby|neighbou?rhood|surrounding|the\s+(?:rest\s+of\s+the\s+)?area|with\s+(?:lunch|dinner|the\s+(?:restaurant|cable\s+car)))\b/;
// Half a day for this place and the four beside it says nothing about this place.
const COMBINED = /^add\b|^combin\w+|\bif\s+you(?:'re|\s+are)?\s+(?:combin\w+|using?\s+the\s+[\w ,-]*pass)\b|\bso\s+you\s+can\s+add\b|\b(?:whole|entire)\s+(?:cluster|area|neighbou?rhood|district|village)\b|\bevery(?:one|body)\s+combines\b|\bif\s+you\s+eat\s+in\b/;
const IF_MORE = /\bif\s+you(?:'re|'d|'ll|\s+(?:are|also|want|plan|add|include|continue|combine|carry|go|walk|pair|extend|stay|read|like|love|would|intend|linger|climb|take|join|book))\b/;
const NOT_SO = /\b(?:mistake|don'?t|doesn'?t|do\s+not|not\s+(?:a|an|just|enough)|isn'?t|rather\s+than|instead\s+of|treat(?:ing|s)?\s+(?:it|this)\s+(?:as|like)|people\s+budget|miss(?:es)?\s+half|less\s+than|under-?estimat\w+|too\s+(?:short|little|long)|(?:walking|if\s+you\s+walk)\s+the\s+(?:full|whole|entire))\b/;

// "an hour-long stroll", "a three-hour experience", "a couple of hours exploring"
const OUTING = /^[\s-]*(?:(?:long|easy|slow|relaxed|gentle|self-guided|guided)[\s-]+)?(?:walk|hike|stroll|wander|visit|tour|loop|experience|adventure|outing|stop|browse|exploring|wandering|browsing)\b(?!\s+(?:from|to|away|north|south|east|west|up\s+from|down\s+from|between))/;
const ASK = /\b(?:plan(?:\s+(?:on|for|at\s+least))?|allow|budget|set\s+aside|block\s+out|reserve|schedule|count\s+on|expect(?:\s+to\s+(?:spend|stay|need))?|give\s+(?:it|this\s+one|yourself|yourselves|the\s+[\w' -]{2,40}?|[\p{L}' -]{2,30}?)|leave(?:\s+yourself)?|build\s+in|stay(?:\s+for)?|set\s+(?:out\s+)?for|deserves?|needs?|wants?|merits?|earns?|gives?\s+you|is\s+worth|worth)\s+(?:(?:yourself|at\s+least|about|around|roughly|approximately|up\s+to|a\s+good|a\s+solid|a\s+full|a\s+minimum\s+of|a\s+maximum\s+of|no\s+more\s+than|somewhere\s+between|between|anywhere\s+from|from|closer\s+to|the\s+better\s+part\s+of|something\s+like|maybe|perhaps|only|just)\s+)*$/u;
const PEOPLE = /\b(?:visitors|people|guests|diners|travell?ers|families|first-timers|locals|drinkers|tours|visits?|meals?|dinners?|lunch(?:es)?)\b[^.;:]{0,40}?\b(?:need|needs|take|takes|spend|spends|stay|stays|allow|run|runs|last|lasts|linger|treat\s+it\s+as|are\s+done\s+in|finish\s+in|done\s+in|through\s+in)\s+(?:(?:for|a|at\s+least|about|around|roughly|between|anywhere\s+from|from|only|just|up\s+to|typically|usually)\s+)*$/;
const TAKES = /\b(?:visit|tour|loop|circuit|stop|exhibition|crossing|rotation|ride|arcade|museum|palace|market|park|garden|temple|street|it|itself|whole\s+(?:site|place|thing)|interior|collection)\b[^.;:]{0,30}?\b(?:takes?|lasts?|runs?|needs?|is\s+(?:a|an)|makes?\s+(?:for\s+)?(?:a|an)?)\s+(?:(?:about|around|roughly|approximately|at\s+least|only|just|up\s+to|easily|you)\s+)*$/;
const ENOUGH = /^[^.;:]{0,28}?\b(?:(?:is|are|should\s+be|will\s+be|feels?|gives?\s+you|lets?\s+you|buys?\s+you)\b(?!\s+(?:the|a)\s+(?:walk|drive|ride))|covers?|will\s+(?:do|cover)|does\s+it|does\s+the\s+job|suffices?)/;
const WHOLE = /\b(?:total|altogether|itself|in\s+all|(?:proper|full|first|relaxed|good|unhurried|thorough|comfortable|decent|normal|typical|basic)\s+(?:visit|look|loop|wander|circuit)|see\s+(?:the\s+)?(?:main|whole|everything|it\s+all|highlights|key)|the\s+(?:main|key|highlights)|properly|inside|at\s+the\s+table|on\s+site|at\s+an\s+easy\s+pace)\b/;
// "The ferry crossing takes 45 minutes", "the day tour takes eight hours": a ride and an outing,
// not this place, unless the guide is about the ride itself. "Budget an hour there", "the same
// ticket includes a stop at Ellis Island, home to ...": another place (the Statue of Liberty
// came out at 53 minutes, the time its guide gives for the museum on the next island, 12-25).
const A_RIDE = /\b(?:ferry|boat|bus|shuttle|train|tram|cable\s+car|gondola|crossing|drive|transfer|flight)\b(?!\s+(?:tours?|trips?|cruises?|rides?)\b)[^.;:]{0,30}?\b(?:takes?|lasts?|runs?|is)\s+(?:(?:about|around|roughly|approximately|at\s+least|only|just|up\s+to|you)\s+)*$/;
// "Most group tours allot twenty minutes here" is this place again.
const A_TOUR = /\b(?:(?:full-|half-)?day|group|combo|island(?:-hopping)?)\s+(?:tours?|trips?|excursions?)\b(?![^.;:]*\b(?:allot|allow|stop|pause|spend|stay|give)(?:s|ped)?\b)/;
// "From the airport, budget closer to an hour."
const FROM_AFAR = /^(?:\w+\s+)?from\s+(?:the\s+)?(?:[\p{L}'’-]+\s+){0,4}(?:airport|station|terminal|pier|downtown|cent(?:re|er)|hotels?|old\s+town)\b[^,]{0,30},/u;
const RIDES = /\b(?:ferry|cruise|boats?|abra|floating|bridge|tram|train|railway|cable\s+car|gondola|monorail|bus)\b/i;
const ELSEWHERE = /\b(?:stops?\s+at|home\s+to)\s+(?:the\s+)?\p{L}/u;
const HOW_LONG = /\bhow\s+(?:long|much\s+time)\b/i;
const HOW_LONG_ELSE = /\b(?:get\s+(?:there|here|to|from)|reach|queues?|wait|lines?|drive|walk\s+(?:from|to)|journey|flight|stay\s+open|open\b|advance|book|before|early|arrive|does\s+the\s+(?:show|performance|bus|train|ride|ferry|cable)|valid|season|event|festival|last\b)\b/i;

const score = (sentence, d, asked, ride) => {
  const s = sentence.toLowerCase();
  // the clause the amount stands in; what follows it, and what leads up to it
  let from = 0, to = s.length;
  for (const m of s.matchAll(/[;:()]|,\s|\s[–—]\s|\s-\s/g)) { if (m.index < d.at) from = m.index + m[0].length; else if (m.index >= d.end) { to = m.index; break; } }
  const before = s.slice(from, d.at), after = s.slice(d.end, to), clause = s.slice(from, to);
  const tail = s.slice(d.end, d.end + 110).split(/[.;]|,?\s(?:or|and\s+(?:another|more|longer|up\s+to|half|an?\s+hour))\s|,\s(?:but|and|though|while)\s/)[0];
  if (d.max > 600 || /\bat\s+$/.test(s.slice(0, d.at))) return null; // a 24-hour kitchen, a 72-hour pass, "at an hour when"
  const outing = OUTING.test(after) && (d.min >= 60 || !/^[\s-]*(?:walk|hike)/.test(after));
  if (!outing && (TRAVEL_AFTER.test(after) || TIMING_AFTER.test(after))) return null;
  let n = 0;
  if (ASK.test(s.slice(Math.max(0, from - 1), d.at)) || ASK.test(s.slice(0, d.at))) n += 3;
  else if (PEOPLE.test(s.slice(0, d.at))) n += 3;
  else if (ENOUGH.test(after)) n += 3;
  else if (TAKES.test(s.slice(0, d.at))) n += 2;
  else if (/\b(?:spend(?:ing)?|lose|linger(?:ing)?\s+(?:for|over)|browse\s+for)\s+(?:(?:about|around|at\s+least|up\s+to|roughly|a\s+good|easily)\s+)*$/.test(s.slice(0, d.at))) n += 2;
  else if (outing || /^\s*takes?\s[^.]{0,20}$/.test(s.slice(0, d.at)) || /^\s*[.!]?\s*$/.test(s.slice(0, d.at) + s.slice(d.end))) n += 2;
  const plain = n >= 3 || asked > 0;
  if (asked) n += asked;
  if (TRAVEL_BEFORE.test(before) && !WHOLE.test(after)) return null;
  if (!ride && A_RIDE.test(before)) return null;
  if (A_TOUR.test(s.slice(0, d.at)) || FROM_AFAR.test(s)) return null;
  if (/^\s*there\b(?!\s+and\s+back)/.test(after) || ELSEWHERE.test(s.slice(0, d.at))) n -= 5;
  if (!asked && WAIT_NEAR.test(clause)) n -= n >= 3 ? 1 : 3;
  if (/\b(?:from\s+(?:the\s+)?\w+\s+(?:station|airport|stop|pier|centre|center)|station|exit\s+\w?\d|depending\s+on\s+traffic|on\s+foot|taxi|by\s+bus|each\s+way)\b/.test(clause)) n -= 4;
  if (PART_AFTER.test(after) && !WHOLE.test(after)) n -= 2;
  if (PLUS.test(clause) || PLUS.test(tail)) n -= 2;
  if (IF_MORE.test(tail)) n -= 3;
  if (COMBINED.test(s)) n -= 5;
  if (/^(?:so\s+)?if\s+you\b/.test(s) || /\bif\s+you\b[^.;]*$/.test(before)) n -= 2;
  if (/\b(?:up|down)hill\b/.test(s)) n -= 3;
  if (NOT_SO.test(s.slice(from, d.at)) || NOT_SO.test(s.slice(Math.max(0, d.at - 60), d.at))) n -= 4;
  if (WHOLE.test(clause)) n += 1;
  if (/\bitself\b|\bon\s+its\s+own\b/.test(clause)) n += 1;
  if (/\bquick\b/.test(after)) n -= 1;
  return { n, plain };
};

// Questions, headings and sentences about the way there.
const ON_THE_WAY = /\b(?:get(?:ting)?\s+(?:there|here|to|from|around)|how\s+(?:far|do\s+i\s+get)|reach|arriv\w+|walk(?:ing)?\s+(?:from|to|up\s+from|down\s+from)|from\s+the\s+[\w' ]{0,24}(?:station|airport|pier|stop)|station|airport|downhill|uphill|queues?|wait)\b/i;
const sentencesOf = (text) => String(text ?? '').replace(/\*\*|__/g, '').split(/(?<=[.!?])["'”’)]?\s+(?=[\p{Lu}\d"'“‘(\[])|\n+/u).map((s) => s.replace(/^\s*[-*]\s+/, '').trim()).filter((s) => s && !/^#/.test(s));

/** Every amount of time in the guide with the score of its sentence, best first. For the tests and the curious. */
export function visitStatements(post) {
  const d = post.data || {};
  const ride = RIDES.test(`${String(d.title ?? '').split(':')[0]} ${d.place?.name ?? ''}`);
  const out = [];
  // An answer to "How long should I spend here?" is the plainest statement there is, and a
  // section on getting there the poorest place to look for one.
  const add = (text, asked, place, off = 0) => {
    let first = true, was = '';
    for (const s of sentencesOf(text)) {
      for (const x of durations(s)) {
        const r = score(s, x, asked ? (first ? 4 : 3) : 0, ride);
        const follows = /^(?:it|that|this)\s+(?:takes?|is)\b/i.test(s) && ON_THE_WAY.test(was);
        if (r && !follows) { out.push({ ...x, n: r.n - off, plain: r.plain, asked, s, place }); if (asked) first = false; }
      }
      was = s;
    }
  };
  for (const f of Array.isArray(d.faq) ? d.faq : []) {
    const asked = HOW_LONG.test(f?.q) && !HOW_LONG_ELSE.test(f?.q);
    if (asked || !ON_THE_WAY.test(f?.q)) add(f?.a, asked, 'faq');
  }
  for (const part of String(post.body ?? '').split(/^(?=#{2,4}\s)/m)) add(part, false, 'body', ON_THE_WAY.test(/^#+\s.*/.exec(part)?.[0] ?? '') ? 3 : 0);
  add(d.quickAnswer, false, 'quick');
  add(d.description, false, 'desc');
  return out.sort((a, b) => b.n - a.n || b.asked - a.asked || (b.min + b.max) - (a.min + a.max));
}

const proseOf = (post) => [post.body, post.data?.quickAnswer, ...(Array.isArray(post.data?.faq) ? post.data.faq.map((f) => f?.a) : [])].join('\n').replace(/\*\*|__/g, '').replace(/\s+/g, ' ');

/**
 * How long our guide says to stay, in minutes, or null when it does not say. `quote` names the
 * words to take it from, for a guide that gives several lengths; it counts as long as the guide
 * still has them.
 */
export function visitLength(post, quote) {
  if (quote && proseOf(post).includes(quote)) {
    const d = durations(quote);
    if (d.length) return (d[0].min + d.at(-1).max) / 2;
  }
  const [best] = visitStatements(post);
  return best && best.n >= (best.plain ? 0 : 2) ? (best.min + best.max) / 2 : null;
}
