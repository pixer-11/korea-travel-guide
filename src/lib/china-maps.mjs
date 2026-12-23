// Maps for guides about mainland China (2026-12-22).
//
// 1. Coordinates. China publishes positions in its own shifted datum (GCJ-02),
//    and Google's listings for mainland places come that way. Our mini map is
//    drawn on ordinary WGS-84 tiles, so the pin sat 400-600 m from the place:
//    of 24 parks, temples and museums compared with OpenStreetMap, 22 agreed
//    only after the shift was undone (Leifeng Pagoda 0.52 km -> 0.00).
//    Hong Kong, Macau and Taiwan do not use the shifted datum.
// 2. Links. Google Maps does not open in mainland China, where a third of the
//    zh readers are. The zh page of a mainland guide links to Amap (a pin; it
//    reads GCJ-02, so the stored point goes in as it is) or Baidu (a search).
const A = 6378245;
const EE = 0.00669342162296594323;
const { PI, sin, cos, sqrt, abs } = Math;

const wave = (v) => ((20 * sin(6 * v * PI) + 20 * sin(2 * v * PI)) * 2) / 3;
const dLat = (x, y) =>
  -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * sqrt(abs(x)) + wave(x) +
  ((20 * sin(y * PI) + 40 * sin((y / 3) * PI)) * 2) / 3 +
  ((160 * sin((y / 12) * PI) + 320 * sin((y * PI) / 30)) * 2) / 3;
const dLng = (x, y) =>
  300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * sqrt(abs(x)) + wave(x) +
  ((20 * sin(x * PI) + 40 * sin((x / 3) * PI)) * 2) / 3 +
  ((150 * sin((x / 12) * PI) + 300 * sin((x / 30) * PI)) * 2) / 3;

export function wgsToGcj(lat, lng) {
  const rad = (lat / 180) * PI;
  const m = 1 - EE * sin(rad) ** 2;
  return {
    lat: lat + (dLat(lng - 105, lat - 35) * 180) / (((A * (1 - EE)) / (m * sqrt(m))) * PI),
    lng: lng + (dLng(lng - 105, lat - 35) * 180) / ((A / sqrt(m)) * cos(rad) * PI),
  };
}

/** Undo the shift. Two passes bring it well under a metre. */
export function gcjToWgs(lat, lng) {
  let p = { lat, lng };
  for (let i = 0; i < 3; i++) {
    const g = wgsToGcj(p.lat, p.lng);
    p = { lat: p.lat + lat - g.lat, lng: p.lng + lng - g.lng };
  }
  return p;
}

/** The point to draw on a WGS-84 map. */
export const mapPoint = (country, lat, lng) => (country === 'China' ? gcjToWgs(lat, lng) : { lat, lng });

// Event venues are stored in English and Chinese maps search Chinese. The names
// are the ones our own zh guides use. A venue that is not here gets no button.
const VENUES_ZH = [
  [/^National Tennis Center/i, '国家网球中心'],
  [/^Beijing National Aquatics Cent/i, '国家游泳中心'],
  [/^National Indoor Stadium/i, '国家体育馆'],
  [/^Capital Indoor Stadium/i, '首都体育馆'],
  [/^Changzhou Olympic Sports Center/i, '常州奥林匹克体育中心'],
  [/^Century Lotus Stadium/i, '世纪莲体育中心'],
  [/^Haixinsha/i, '海心沙亚运公园'],
  [/^Guangzhou Gymnasium/i, '广州体育馆'],
  [/^Tianhe Sports Center/i, '天河体育中心'],
  [/Huanglong Sports Cent/i, '黄龙体育中心'],
  [/^Hangzhou Esports Center/i, '杭州电竞中心'],
  [/^Harbin Ice and Snow World/i, '哈尔滨冰雪大世界'],
  [/^Guangxi Sports Center/i, '广西体育中心'],
  [/^Ningbo Olympic Sports Center/i, '宁波奥体中心'],
  [/^Qingdao Guoxin Gymnasium/i, '青岛国信体育馆'],
  [/^Sanya Sports Center/i, '三亚体育中心'],
  [/Oriental Sports Center/i, '东方体育中心'],
  [/^National Exhibition and Convention Center/i, '国家会展中心'],
  [/^Mercedes-Benz (Arena|Cultural Center)/i, '梅赛德斯-奔驰文化中心'],
  [/^Qi ?Zhong/i, '旗忠森林体育城网球中心'],
  [/Binhe Sports Center/i, '滨河体育中心'],
  [/^Yushan Sport/i, '玉山体育中心'],
];

/** The venue's Chinese name, or '' when we do not know it. */
export function venueNameZh(venue) {
  const v = String(venue ?? '').trim();
  // "National Indoor Stadium (北京国家体育馆)": the name is already there.
  const part = v.split(/[()（）]/).map((s) => s.trim()).find((s) => /[\u4e00-\u9fff]{3,}/.test(s));
  return part ?? VENUES_ZH.find(([re]) => re.test(v))?.[1] ?? '';
}

/**
 * The map button of a zh guide to mainland China: { href, label }, or null.
 * Opened on a desktop and a phone on 2026-12-22: Amap shows a pin on both, but
 * its text search asks for a slider on the desktop and sends a phone to the app
 * store; Baidu's search lists the venue on both. A city alone opened an empty
 * sea, so an event whose venue we cannot name in Chinese gets no button.
 */
export function chinaMap({ lat, lng, name, venue, city }) {
  const src = 'src=wanderatlas';
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { href: `https://uri.amap.com/marker?position=${lng},${lat}&name=${encodeURIComponent(name || city || '')}&${src}`, label: '在高德地图中查看' };
  }
  const keyword = venueNameZh(venue);
  if (!keyword) return null;
  return { href: `https://api.map.baidu.com/place/search?query=${encodeURIComponent(keyword)}&region=${encodeURIComponent(city)}&output=html&${src}`, label: '在百度地图中查找' };
}
