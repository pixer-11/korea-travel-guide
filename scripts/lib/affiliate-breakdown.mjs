// Which pages earn the clicks — a weekly breakdown of the site's own
// "Affiliate click" events (BaseLayout tags each with placement, partner and
// page; the Plausible plan exposes only the page, so the report uses that —
// placement/partner rows are formatted if a plan change ever provides them). The daily report carried only a total, so "which button, on which
// kind of page" could not be answered from anything the owner reads.
//
// Booking-side numbers (Travelpayouts' statistics API) need a token the owner
// chose not to add (2026-12-13); this is the half we can measure for free, from
// the Plausible dashboard the report already reads.

const PLACEMENT_KO = {
  'sticky-bar': '하단 고정 예약 바',
  'plan-trip': '글 끝 여행 준비 칸',
  'plan-trip-luggage': '여행 준비 칸의 짐 보관',
  'post-sidebar': '글 옆 카드',
  'post-sidebar-stay': '글 옆 숙소 카드(행사)',
  'post-sidebar-ended': '글 옆 카드(끝난 행사)',
  'tours-widget': '투어 위젯',
  'hotels-widget': '숙소 위젯',
  'flights-next': '항공권 다음 단계',
  'besttime-tickets': '방문 시기 도구 입장권',
  'itinerary-city-pass': '일정 시티패스',
  'essentials-luggage-city': '필수정보 짐 보관',
  'essentials-country-luggage': '필수정보 짐 보관(국가)',
  inline: '본문 링크',
};

const PARTNER_KO = {
  klook: 'Klook', 'klook-hotels': 'Klook 숙소', tiqets: 'Tiqets',
  'radical-storage': '짐 보관', hotellook: 'Hotellook', other: '기타',
};

export const placementKo = (p) => PLACEMENT_KO[p] || p || '미상';
export const partnerKo = (p) => PARTNER_KO[p] || p || '미상';

// Page type from the path, so 4,000 post URLs collapse into a few rows the
// owner can act on (events vs places is the split the budget is decided on).
export function pageKind(path, eventSlugs) {
  const p = String(path || '').replace(/^\/(ko|ja|es|zh)(?=\/)/, '');
  if (p === '/' || p === '') return '홈';
  const m = p.match(/^\/posts\/([^/]+)/);
  if (m) return eventSlugs?.has(m[1]) ? '행사 글' : '장소 글';
  if (/^\/(regions|destinations|countries)\//.test(p)) return '지역 허브';
  if (/^\/events/.test(p)) return '행사 목록';
  if (/^\/essentials/.test(p)) return '필수정보';
  if (/^\/itinerary/.test(p)) return '일정';
  if (/^\/(tools|flights|esim)/.test(p)) return '도구·항공·eSIM';
  return '기타';
}

const top = (rows, n) => rows.filter((r) => r.n > 0).sort((a, b) => b.n - a.n).slice(0, n);
const join = (rows) => rows.map((r) => `${r.k} ${r.n}`).join(' · ');

// rows: Plausible query results ({ dimensions: [value], metrics: [events] }).
export function breakdownLines({ placement = [], partner = [], page = [] }, { eventSlugs, days = 7, pageLabel } = {}) {
  const sum = (rows) => rows.reduce((s, r) => s + (Number(r.metrics?.[0]) || 0), 0);
  const total = sum(placement) || sum(partner) || sum(page);
  if (!total) return [`🔗 지난 ${days}일 제휴 클릭 0회`];
  const byKey = (rows, label) => {
    const acc = new Map();
    for (const r of rows) {
      const k = label(r.dimensions?.[0]);
      acc.set(k, (acc.get(k) || 0) + (Number(r.metrics?.[0]) || 0));
    }
    return [...acc].map(([k, n]) => ({ k, n }));
  };
  const L = [`🔗 지난 ${days}일 제휴 클릭 ${total}회`];
  const pl = top(byKey(placement, placementKo), 5);
  const pa = top(byKey(partner, partnerKo), 4);
  const pk = top(byKey(page, (p) => pageKind(p, eventSlugs)), 5);
  if (pl.length) L.push(`   └ 자리: ${join(pl)}`);
  if (pa.length) L.push(`   └ 제휴처: ${join(pa)}`);
  if (pk.length) L.push(`   └ 페이지 종류: ${join(pk)}`);
  // The pages themselves, when a labeller is given (the report's pageLabel).
  if (pageLabel) {
    const pages = top(byKey(page, (p) => pageLabel(String(p || '').replace(/^\/(ko|ja|es|zh)(?=\/)/, ''))), 3);
    for (const r of pages) L.push(`   • ${r.k} — ${r.n}`);
  }
  return L;
}

// Monday's report (UTC) carries the week; ?force for a manual check.
export const isBreakdownDay = (now = new Date(), force = false) => force || now.getUTCDay() === 1;
