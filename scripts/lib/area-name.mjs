// The neighbourhood a Google address names, or null where it names none.
//
// The itinerary writer is told that these are the only area names it may use, so a wrong
// one goes straight into the text, in five languages: Ulaanbaatar's first plan sent people
// from "CHD - 3 khoroo" to "SBD - 6 khoroo" (2026-12-25). Until then the segment before the
// city was taken as it stood, and in half of the cities that was a house number, a postcode,
// a floor, the country or the city again ("Japan" nine times for Tokyo). Null is always
// safe: the writer then names no area for that stop.

// Ulaanbaatar's addresses give the district by its initials and a ward number.
const UB_DISTRICTS = {
  BGD: 'Bayangol', БГД: 'Bayangol',
  BND: 'Baganuur', БНД: 'Baganuur',
  BHD: 'Bagakhangai', БХД: 'Bagakhangai',
  BZD: 'Bayanzürkh', БЗД: 'Bayanzürkh',
  CHD: 'Chingeltei', ЧД: 'Chingeltei',
  HUD: 'Khan-Uul', ХУД: 'Khan-Uul',
  ND: 'Nalaikh', НД: 'Nalaikh',
  SBD: 'Sükhbaatar', СБД: 'Sükhbaatar',
  SHD: 'Songinokhairkhan', СХД: 'Songinokhairkhan',
};
const UB_CODE = /(?<![\p{L}\d])(\p{Lu}{2,3})\s*-\s*\d{1,2}\s*(?:khoroo|хороо)(?!\p{L})/giu;

// The address as people read it: what the writer is shown.
export function plainAddress(address) {
  return String(address || '').trim().replace(UB_CODE, (whole, code) => {
    const name = UB_DISTRICTS[code.toUpperCase()];
    return name ? `${name} District` : whole;
  });
}

const bare = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ı/g, 'i').replace(/[^\p{L}\d]/gu, '');

// A street is not a neighbourhood: "Argyle St", "Rue de Brest", "Kennedy Cad.", "Friedrichstraße".
const STREET_LAST = /(?:^|\s)(?:st|street|rd|road|ave|avenue|dr|drive|blvd|boulevard|ln|lane|hwy|highway|pkwy|parkway|way|crescent|cres|terrace|towpath|trail|path|brg|whrf|building|lu|jie|cad|cd|sok|sk)\.?$|(?:stra(?:ß|ss)e|gasse|allee|chaussee)$/iu;
const STREET_FIRST = /^(?:rue|av|avda|avenida|avenue|bd|boulevard|quai|pl|place|calle|ca|carrer|passeig|paseo|via|viale|corso|rua|travessa|estrada|jl|jalan|soi|thanon|street|str|kornish)\.?\s/iu;
// Words that only announce a name, and the ones that say no more than "somewhere here".
const NO_NAME = /^(?:phường|chung cư|street|new|corner(?: off)?|ferry dock|s\/n|g\/f|[a-z]{1,3})$/iu;
const OF_THE_CITY = /^(?:metropolitan city of|city of|ville de|muang)\s+/iu;
// Districts that really are numbers: District 1, Quận 3.
const NUMBERED = /^(?:district|quận|ward|phường)\s+\d{1,2}$/iu;

function readable(segment, city) {
  let s = segment.trim();
  // The suburb in an Australian town line: "Battery Point TAS 7004".
  s = s.replace(/\s+(?:ACT|NSW|VIC|QLD|SA|WA|TAS|NT)\s+\d{4}$/u, '');
  // "景山 Xi Cheng Qu": the same district again in letters the reader knows.
  s = s.replace(/^[\p{Script=Han}\p{Script=Thai}]+\s+(?=\p{Script=Latin})/u, '');
  if (!/\p{L}{2}/u.test(s) || /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(s)) return null;
  if (NUMBERED.test(s)) return s;
  if (/[\d#+/]/.test(s) || NO_NAME.test(s) || STREET_LAST.test(s) || STREET_FIRST.test(s)) return null;
  // The city once more, in its own spelling or with a word around it: "Montréal", "Bei Jing Shi".
  const [a, b] = [bare(s.replace(OF_THE_CITY, '')), bare(city)];
  if (a && b && (a.startsWith(b) || b.startsWith(a))) return null;
  return s;
}

export function areaFromAddress(address, city, country = '') {
  const parts = plainAddress(address).split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  // Turkey writes district and province in one: "34116 Fatih/İstanbul".
  const town = parts.map((p) => /^(?:\d{5}\s+)?([^\d/]+)\/([^\d/]+)$/u.exec(p)).find((m) => m && city && bare(m[2]) === bare(city));
  if (town) return readable(town[1], city);
  // Some addresses run from the country down to the house: "Japan, 〒111-0032 Tokyo, Taito City, …".
  const fromTheTop = country && bare(parts[0]) === bare(country);
  const at = city ? parts.findIndex((p) => bare(p).includes(bare(city))) : -1;
  const i = at < 0 ? 1 : fromTheTop ? at + 1 : at - 1;
  // The country is no neighbourhood, neither at the end nor before a postcode.
  if (i < 0 || i >= parts.length || (!fromTheTop && i === parts.length - 1) || (country && bare(parts[i]) === bare(country))) return null;
  return readable(parts[i], city);
}
