// The line that opens every page of a place under a whole-country travel warning.
//
// 2027-01-02: strikes on Iran resumed overnight, Iran hit back at the Gulf, UAE
// airspace was partly closed, and the UK advised against all but essential travel to
// the whole of the UAE. 138 of our guides, a three-day Dubai itinerary and the home
// page's "good in January" list went on sending people there as if nothing had
// happened. The list lives in data/travel-alerts.json and is rewritten every night
// (scripts/refresh-travel-alerts.mjs), so the line comes and goes with the warning.

/** The two levels that cover a whole place; gov.uk's "to parts" levels are not ours to print here. */
export const ALERT_LEVELS = ['all', 'all-but-essential'];

/** @param {{alerts?: Record<string, {level: string, asOf: string, source: string}>}} data */
export function travelAlertFor(data, country) {
  const a = country ? data?.alerts?.[country] : null;
  return a && ALERT_LEVELS.includes(a.level) ? a : null;
}

/** Country names under a whole-country warning. */
export const warnedCountries = (data) => new Set(Object.keys(data?.alerts ?? {}).filter((c) => travelAlertFor(data, c)));

// The place is named once, in the label, and never called a country: the same line has
// to work for Hong Kong, Macau and Taiwan.
const TEXT = {
  en: {
    label: 'Travel warning: {place}',
    'all-but-essential': 'As of {date}, the UK government advises against all but essential travel there.',
    all: 'As of {date}, the UK government advises against all travel there.',
    then: "Check your own government's advice before you go.",
    link: 'Read the UK advice',
  },
  ko: {
    label: '여행 경보: {place}',
    'all-but-essential': '{date} 기준 영국 정부는 이곳 전역에 꼭 필요한 경우가 아니면 여행하지 말라고 권고합니다.',
    all: '{date} 기준 영국 정부는 이곳 전역으로 여행하지 말라고 권고합니다.',
    then: '떠나기 전에 자국 정부의 여행 경보를 확인하세요.',
    link: '영국 정부 안내 보기(영어)',
  },
  ja: {
    label: '渡航に関する警告：{place}',
    'all-but-essential': '{date}時点で、英国政府は全土について不要不急の渡航を控えるよう勧告しています。',
    all: '{date}時点で、英国政府は全土への渡航を控えるよう勧告しています。',
    then: '出発の前に、自国政府の渡航情報を確認してください。',
    link: '英国政府の案内を見る（英語）',
  },
  es: {
    label: 'Aviso de viaje: {place}',
    'all-but-essential': 'A {date}, el Gobierno británico desaconseja todos los viajes no esenciales a la zona.',
    all: 'A {date}, el Gobierno británico desaconseja cualquier viaje a la zona.',
    then: 'Consulta las recomendaciones de tu propio Gobierno antes de ir.',
    link: 'Ver el aviso británico (en inglés)',
  },
  zh: {
    label: '旅行警告：{place}',
    'all-but-essential': '截至{date}，英国政府建议如非必要，不要前往当地。',
    all: '截至{date}，英国政府建议不要前往当地。',
    then: '出发前请查看本国政府的旅行建议。',
    link: '查看英国政府的建议（英文）',
  },
};

/** The label on its own, for a list that already names the place. */
export const travelAlertTag = (lang) => (TEXT[lang] ?? TEXT.en).label.split(/[:：]/)[0];

/** @returns {{label: string, body: string, link: string}} */
export function travelAlertText({ level, place, date, lang }) {
  const s = TEXT[lang] ?? TEXT.en;
  const gap = lang === 'ja' || lang === 'zh' ? '' : ' ';
  return {
    label: s.label.replace('{place}', () => place),
    body: s[level].replace('{date}', () => date) + gap + s.then,
    link: s.link,
  };
}
