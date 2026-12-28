// The venue as one short line for the top of an event guide (2026-12-24).
//
// eventVenue is a data field, not copy: 121 characters listing five halls, a race
// with its start and finish, "Citywide (…)". Those belong in the article. What is
// left is one place a reader can walk to, in the reader's script when the field
// carries both: "Pacific Construction Second Parking Lot (太平洋建設第二停車場)".
import { venueNameZh } from './china-maps.mjs';

const MANY = /\b(?:multiple|various|several)\b|\bcity-?wide\b|\bnationwide\b|\bstart\b.*\bfinish\b|\((?:start|finish)|^start\b| \/ /i;
const LATIN = /^[^\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]+$/;
const OWN = { zh: /[\u4e00-\u9fff]{2,}/, ko: /[\uac00-\ud7a3]{2,}/, ja: /[\u3040-\u30ff]{2,}/ };
const MAX = 60;

// Venues the calendar keeps coming back to, by the name our own guides use in that
// language. The field is English, and "Hong Kong Coliseum" at the top of a Chinese
// page reads like a page nobody in China would open.
const LOCAL = {
  zh: {
    'Hong Kong': [
      [/^AsiaWorld-(?:Arena|Expo)/i, '亚洲国际博览馆'], [/^Hong Kong Coliseum/i, '红磡香港体育馆'], [/^Kai Tak Stadium/i, '启德主场馆'], [/^Kai Tak Arena/i, '启德体艺馆'],
      [/^Victoria Park/i, '铜锣湾维多利亚公园'], [/^Victoria Harbour$/i, '维多利亚港'], [/^Wan Chai$/i, '湾仔'],
    ],
    Macau: [
      [/^Galaxy Arena/i, '银河综艺馆'], [/^The Venetian Arena/i, '威尼斯人综艺馆'], [/^The Londoner Arena/i, '伦敦人综艺馆'], [/^The Londoner Theatre/i, '伦敦人剧院'], [/^Studio City Event Cent/i, '新濠影汇综艺馆'],
    ],
    Taiwan: [
      [/^Taipei Arena/i, '台北小巨蛋'], [/^Taipei Dome/i, '台北大巨蛋'], [/^Kaohsiung Arena/i, '高雄巨蛋'], [/^Kaohsiung National Stadium/i, '高雄国家体育场'], [/^Taipei City Hall Square/i, '台北市政府市民广场'],
    ],
    Singapore: [
      [/^Singapore Indoor Stadium/i, '新加坡室内体育馆'], [/^National Stadium/i, '新加坡国家体育场'], [/^Suntec Singapore/i, '新达新加坡国际会议与展览中心'], [/^Marina Bay Sands Expo/i, '滨海湾金沙会展中心'],
      [/^Resorts World Convention/i, '圣淘沙名胜世界会议中心'], [/^OCBC Arena/i, '华侨银行体育馆'], [/^The Theatre at Mediacorp/i, '新传媒剧院'], [/^The Star Theatre/i, '星宇剧场'],
    ],
  },
  ja: {
    Japan: [
      [/^Tokyo Dome/i, '東京ドーム'], [/^Kyocera Dome/i, '京セラドーム大阪'], [/^Vantelin Dome/i, 'バンテリンドーム ナゴヤ'], [/^Daiwa House PREMIST/i, '大和ハウス プレミストドーム'], [/^Makuhari Messe/i, '幕張メッセ'],
      [/^GMO Arena Saitama/i, 'GMOアリーナさいたま'], [/^Kei[oō] Arena/i, '京王アリーナTOKYO'], [/^Ryogoku Kokugikan/i, '両国国技館'], [/^Kobe Bunka Hall/i, '神戸文化ホール'], [/Nihon Engineering College Arena/i, '日本工学院アリーナ'],
      [/^Osaka Castle Park/i, '大阪城公園'], [/^Nakanoshima Park/i, '中之島公園'], [/^Midosuji/i, '御堂筋'], [/^Odori Park$/i, '大通公園'], [/^Ishigaki Central Sports Park/i, '石垣市中央運動公園陸上競技場'], [/^Tokyo National Museum/i, '東京国立博物館 平成館'],
    ],
  },
  ko: {
    'South Korea': [
      [/^Gocheok Sky Dome/i, '고척스카이돔'], [/^KSPO Dome/i, 'KSPO 돔'], [/^KINTEX/i, '킨텍스'], [/^Olympic Hall/i, '올림픽공원 올림픽홀'], [/^Naver Arena/i, '네이버 아레나(옛 인스파이어 아레나)'], [/^INSPIRE Arena/i, '인스파이어 아레나'],
      [/^(?:DDP$|Dongdaemun Design Plaza)/i, '동대문디자인플라자(DDP)'], [/Hwajeong Tiger Dome/i, '고려대학교 화정체육관'], [/^Mokdong Ice Rink/i, '목동아이스링크'], [/^Gwanghwamun Square/i, '광화문광장'],
      [/^Haeundae Beach/i, '해운대해수욕장'], [/^Garden of Morning Calm/i, '아침고요수목원'],
    ],
  },
};

// "AsiaWorld-Expo, Hall 10" is a quarter of an hour's walk from Hall 3.
const HALL = { zh: (n) => ` ${n}号馆`, ja: (n) => ` ${n}ホール`, ko: (n) => ` ${n}홀` };
const withHall = (name, v, lang) => { const n = /\bHall (\d{1,2})\b/i.exec(v)?.[1]; return n && !/\d/.test(name) ? name + HALL[lang](n) : name; };

/** '' when the field does not name one place. */
export function venueLine(venue, lang = 'en', country = '') {
  const v = String(venue ?? '').replace(/\s+/g, ' ').trim();
  if (!v || MANY.test(v)) return '';
  if (lang === 'zh' && country === 'China') { const zh = venueNameZh(v); if (zh) return withHall(zh, v, lang); }
  const known = LOCAL[lang]?.[country]?.find(([re]) => re.test(v));
  if (known) return withHall(known[1], v, lang);
  const parts = v.split(/[()（）]/).map((s) => s.trim()).filter(Boolean);
  // Kanji alone could be a Chinese name, so it is Japanese only in Japan.
  const own = parts.find((s) => OWN[lang]?.test(s) || (lang === 'ja' && country === 'Japan' && OWN.zh.test(s)));
  const name = own ?? parts.find((s) => LATIN.test(s)) ?? '';
  return name.length <= MAX ? name : '';
}
