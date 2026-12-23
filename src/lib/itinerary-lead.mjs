// The paragraph under an itinerary's headline, without its first breath.
//
// Every itinerary summary opens by naming itself — "This is a 3-day Bali
// itinerary: day one covers…", 「이것은 발리 3일 일정입니다. 첫째 날은…」 — because
// it is also read on its own, in structured data and answer engines. On the page
// the headline right above has just said that, so the reader starts at day one
// (2026-12-24). The stored text is untouched.
const NEXT = {
  ko: '(?=첫째 날|첫날|1일차)',
  ja: '(?=1日目|初日)',
};
const OPENERS = {
  en: [/^This is an? \d+-day [^:.]{2,40}? itinerary(?:[:.]\s*| that (?=[a-z]+s ))/],
  ko: [
    new RegExp(`^[^.:]{4,45}(?:일정|코스)입니다[.:]\\s*${NEXT.ko}`),
    new RegExp(`^[^,.]{4,30} 일정으로, ${NEXT.ko}`),
  ],
  ja: [new RegExp(`^[^。：:]{4,45}(?:旅程|コース|ルート|プラン|日程|旅)です[。：:]\\s*${NEXT.ja}`)],
  es: [/^Este es un itinerario de \d+ días (?:por|en) (?:[^:.]{2,40}[:.]\s*|[^:.]{2,24}? que (?=[a-zé]+ ))/],
  zh: [/^这是(?:一份|一个|一趟)?[^:：。]{4,30}(?:行程|路线|之旅|攻略|游)[:：。]\s*/],
};

/** @param {string|undefined} text @param {string} lang */
export function itineraryLead(text, lang) {
  const s = String(text ?? '').trim();
  for (const re of OPENERS[lang] ?? []) {
    const rest = s.replace(re, '');
    // Keep the original if nothing sensible would be left.
    if (rest === s || rest.length <= 40) continue;
    // "…itinerary that opens with" loses its subject with the opener.
    const cut = s.slice(0, s.length - rest.length);
    if (/ that $/.test(cut)) return `The route ${rest}`;
    if (/ que $/.test(cut)) return `El recorrido ${rest}`;
    return rest[0].toUpperCase() + rest.slice(1);
  }
  return s;
}
