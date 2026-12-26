// What a photo's FILE NAME says against using it as "a view of this city".
//
// Free, and asked before vision: vision sees a pleasant bridge and cannot know it
// stands in the other Columbus. All 1,147 event heroes were looked at by eye on
// 2026-12-26; the city tier had placed, with the reason in the name each time:
//   Columbus_Bridge-Columbus_MS            on a show in Columbus, Ohio
//   Old_Frisco_Depot,…_AR_HABS_ARK         a survey photo from Arkansas, for Frisco, Texas
//   Dresden-1997-…_Brück_&_Sohn_Kunstverlag  a postcard
//   Coliseum_exterior_photo_ca_1922        for a fair held next autumn
//   Ulaanbaatar,_Mongolia_(ASTER)          a satellite image
//   Ulaanbaatar_Pollution, TRIAL_MART,…_Gimhae, Boutique_Lancel
// A refusal here costs nothing: the search goes on to the next file.

// Photographs of a place as it was. Narrow on purpose: "Giza Governorate",
// "colonial era buildings" and "Oblast Museum" are modern photos of old things
// (review, 11-12). The Prokudin-Gorsky plates are titled "<Region> Oblast. <Place>.".
const OLD = /\b(prokudin|gorsky|gorskii|kunstverlag|ansichtskarte|postkarte|postcard|carte postale|habs|haer)\b|\boblast\.\s|\b(c|ca|circa)\b\.?\s?1[89]\d\d\b|\b1[89]\d\d\b|\bsoviet[\s-]era\b/i;
// A city view is taken outdoors. "Al-Furqon mosque interior Denpasar" — an empty
// prayer hall — went on a Balinese arts festival, and vision passed it as a landmark
// (owner photo review, 11-13).
const NOT_OUTDOORS = /\b(interior|interiors|inside|indoor|indoors|ceiling|ceilings|mihrab|altar|nave|lobby|corridor|staircase)\b/i;
const NOT_A_VIEW = /\b(aster|landsat|satellite|sentinel|pollution|smog|supermarket|hypermarket|mart|boutique|headquarters|hq|parking|car ?park)\b/i;

// The other Columbus, London, Paris, Birmingham… State and province names that are
// not also a country, a person's name on half of Commons, or a city of ours.
const STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  ON: 'Ontario', QC: 'Quebec', BC: 'British Columbia', AB: 'Alberta', MB: 'Manitoba', SK: 'Saskatchewan', NS: 'Nova Scotia', NB: 'New Brunswick', NL: 'Newfoundland',
};
// Codes that are words, or the usual capitals of a file name (HDR, DD, SD card…).
const CODE_IS_A_WORD = new Set(['AL', 'CO', 'DE', 'HI', 'ID', 'IN', 'LA', 'ME', 'OK', 'OR', 'ON', 'SD', 'NB', 'AB']);

const plain = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '');
const spaced = (s) => ` ${plain(s).replace(/[^A-Za-z0-9]+/g, ' ')} `;
const says = (hay, words) => spaced(hay).toLowerCase().includes(` ${words.toLowerCase()} `);

/** US states and Canadian provinces a file names: "Columbus_MS", "London,_Ontario". */
export function statesIn(file, { codes = false } = {}) {
  const text = spaced(String(file).replace(/\.[a-z0-9]+$/i, '')).replace(/sierra nevada/gi, ' ');
  const out = Object.values(STATES).filter((name) => says(text, name));
  // "West Virginia" is not Virginia as well.
  if (out.includes('West Virginia')) out.splice(out.indexOf('Virginia'), 1);
  if (codes) for (const [, c] of text.matchAll(/ ([A-Z]{2})(?= )/g)) if (STATES[c] && !CODE_IS_A_WORD.has(c)) out.push(STATES[c]);
  return [...new Set(out)];
}

/**
 * Why this file is not a present-day view of the city, or '' when its name says
 * nothing against it.
 * @param {string} file  the file name, underscores or spaces
 * @param {{ region: string, country: string, venue?: string, about?: string, venuePhoto?: boolean }} post
 *   about: everything the guide itself says (and the addresses of the city's other
 *   guides), where the right state is named when anything names it
 */
export function cityPhotoNameProblem(file, { region, country, venue = '', about = '', venuePhoto = false }) {
  const name = plain(file).replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ');
  const own = `${region} ${country} ${venue}`;
  if (OLD.test(name)) return 'an old photograph';
  if (!venuePhoto && NOT_OUTDOORS.test(name)) return 'taken indoors';
  if (!venuePhoto && NOT_A_VIEW.test(name)) return 'not a view of the city';
  const strange = statesIn(file, { codes: country === 'United States' || country === 'Canada' }).find((s) => {
    const code = Object.keys(STATES).find((k) => STATES[k] === s);
    return !says(own, s) && !says(about, s) && !new RegExp(`,\\s*${code}\\b`).test(about);
  });
  return strange ? `somewhere in ${strange}` : '';
}

// A guide filed under a whole country has no city to show: "a view of Spain" put a
// square in Madrid on a golf tournament in Mallorca.
const CITY_STATES = new Set(['Singapore', 'Hong Kong', 'Macau']);
export const hasCity = (region, country) => region !== country || CITY_STATES.has(region);
