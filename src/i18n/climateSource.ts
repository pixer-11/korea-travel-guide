import type { Lang } from './utils';

// Who measured the averages and over which years, in the reader's language. Every
// page that prints a temperature prints both; each service asks for exactly that.
const WMO: Record<Lang, string> = { en: 'World Meteorological Organization', ko: '세계기상기구', ja: '世界気象機関', es: 'Organización Meteorológica Mundial', zh: '世界气象组织' };
const SOURCE: Record<string, { url: string; name: Record<Lang, string> }> = {
  wmo: { url: 'https://www.ncei.noaa.gov/archive/accession/0253808', name: WMO },
  wwis: { url: 'https://worldweather.wmo.int/', name: WMO },
  cwa: { url: 'https://www.cwa.gov.tw/', name: { en: 'Taiwan’s Central Weather Administration', ko: '대만 중앙기상서', ja: '台湾中央気象署', es: 'Administración Central de Meteorología de Taiwán', zh: '台湾气象署' } },
  jma: { url: 'https://www.data.jma.go.jp/', name: { en: 'Japan Meteorological Agency', ko: '일본 기상청', ja: '気象庁', es: 'Agencia Meteorológica de Japón', zh: '日本气象厅' } },
  nasa: { url: 'https://power.larc.nasa.gov/', name: { en: 'NASA POWER', ko: 'NASA POWER', ja: 'NASA POWER', es: 'NASA POWER', zh: 'NASA POWER' } },
};
export const climateSource = (src: string | null | undefined, lang: Lang) => SOURCE[src ?? '']?.name[lang] ?? '';
/** Several services in one line, each named once. */
export const climateSources = (srcs: (string | null | undefined)[], lang: Lang) => [...new Set(srcs.map((s) => climateSource(s, lang)).filter(Boolean))].join(lang === 'ja' || lang === 'zh' ? '、' : ', ');
export const climateSourceUrl = (src: string | null | undefined) => SOURCE[src ?? '']?.url ?? null;

const YEARS: Record<Lang, [string, string]> = { en: ['{a}–{b}', 'long-term'], ko: ['{a}~{b}년', '장기'], ja: ['{a}～{b}年', '長期'], es: ['{a}-{b}', 'a largo plazo'], zh: ['{a}—{b}年', '长期'] };
/** "1991–2020", or "long-term" where the service does not say. */
export const climatePeriod = (p: number[] | null | undefined, lang: Lang) => (p ? YEARS[lang][0].replace('{a}', String(p[0])).replace('{b}', String(p[1])) : YEARS[lang][1]);

// The line under a city's own figures. A station in the city needs no distance; one
// at the airport 18 km out does. The WMO's city service (wwis) places the city it
// speaks for, not the station, so there we name that city instead.
const FAR_KM = 10;
const CREDIT: Record<Lang, [string, string, string]> = {
  en: ['{p} averages, {s}', '{p} averages from a station {km} km away, {s}', '{p} averages for {city}, {s}'],
  ko: ['{p} 평균, {s} 자료', '{km}km 떨어진 관측소의 {p} 평균, {s} 자료', '{city}의 {p} 평균, {s} 자료'],
  ja: ['{p}平均（{s}）', '{km}km離れた観測所の{p}平均（{s}）', '{city}の{p}平均（{s}）'],
  es: ['Medias {p}, {s}', 'Medias {p} de una estación a {km} km, {s}', 'Medias {p} de {city}, {s}'],
  zh: ['{p}平均值（{s}）', '{km}公里外气象站的{p}平均值（{s}）', '{city}的{p}平均值（{s}）'],
};
export function climateCredit(c: { source: string; period: number[] | null; km: number | null; station: { n: string } }, lang: Lang, nameOf: (city: string) => string = (x) => x) {
  const far = c.km !== null && c.km >= FAR_KM;
  const line = CREDIT[lang][!far ? 0 : c.source === 'wwis' ? 2 : 1]
    .replace('{p}', climatePeriod(c.period, lang)).replace('{km}', String(Math.round(c.km ?? 0))).replace('{city}', nameOf(c.station.n.split(',')[0])).replace('{s}', climateSource(c.source, lang));
  return line[0].toUpperCase() + line.slice(1);
}

const UNDATED: Record<Lang, string> = { en: 'years not stated', ko: '연도 표시 없음', ja: '年の記載なし', es: 'sin años indicados', zh: '未注明年份' };
/** The years behind a table of cities: the usual ones, then whoever differs, by name. */
export function climatePeriods(rows: { name: string; period: number[] | null }[], lang: Lang) {
  const by = new Map<string, string[]>();
  for (const r of rows) { const p = r.period ? climatePeriod(r.period, lang) : UNDATED[lang]; by.set(p, [...(by.get(p) ?? []), r.name]); }
  const [usual, ...rest] = [...by].sort((a, b) => b[1].length - a[1].length);
  const cjk = lang === 'ja' || lang === 'zh';
  return [usual?.[0] ?? '', ...rest.map(([p, names]) => `${names.join(cjk ? '、' : ', ')} ${p}`)].join(cjk ? '；' : '; ');
}
