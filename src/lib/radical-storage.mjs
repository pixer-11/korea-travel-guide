// ─────────────────────────────────────────────────────────────
//  Luggage storage — Radical Storage through Travelpayouts (8% in this
//  account, connected; 2026-10-04 픽서님 "순서대로 다 처리해").
//
//  Link: Travelpayouts deep link p=5867 (the program's own example link on
//  travelpayouts.com/en/offers/radical-storage-affiliate-program/). curl
//  10-04: 302 → radicalstorage.com/<path>?track_id=<token>-754088&
//  utm_term=travelpayouts — our marker arrives with the click.
//
//  The city table is NOT a guess. It is Radical Storage's own sitemap
//  (15,367 store pages, 10-04) matched to our cities in data/countries.json,
//  kept only where the city has 3+ stores, and each city page opened: 200,
//  and its currency / addressCountry is the right country (Hong Kong's
//  "Aberdeen" is Aberdeen, Scotland — £ — and is left out; "okinawa" has no
//  page). English city pages only: the localized ones use other slugs
//  (ja tokyo → dong-jing) and 404 when guessed. n = stores in the sitemap.
//  No prices on our pages (the site rule) — Radical Storage shows its own.
//  New country or city: re-run the same match, one line each.
//
//  Matched again 2026-12-26 (15,817 store pages, every city page opened):
//  Da Nang's page had been taken down and Portland was left with one store, so
//  both are out; 68 cities came in, seven countries among them. A city that
//  drops to two stores stays, one is no choice. The city pages are watched by
//  scripts/check-affiliate-status.mjs from now on.
// ─────────────────────────────────────────────────────────────

export const RS_CITIES = {
  "Argentina": [
    { city: "Buenos Aires", slug: "buenos-aires", n: 92 },
    { city: "Mendoza", slug: "mendoza", n: 23 },
    { city: "Salta", slug: "salta", n: 4 },
    { city: "Neuquén", slug: "neuquen", n: 3 },
  ],
  "Australia": [
    { city: "Sydney", slug: "sydney", n: 72 },
    { city: "Melbourne", slug: "melbourne", n: 47 },
    { city: "Brisbane", slug: "brisbane", n: 38 },
    { city: "Perth", slug: "perth", n: 13 },
    { city: "Gold Coast", slug: "gold-coast", n: 12 },
    { city: "Adelaide", slug: "adelaide", n: 9 },
    { city: "Canberra", slug: "canberra", n: 4 },
  ],
  "Cambodia": [
    { city: "Phnom Penh", slug: "phnom-penh", n: 7 },
  ],
  "Canada": [
    { city: "Toronto", slug: "toronto", n: 47 },
    { city: "Montreal", slug: "montreal", n: 43 },
    { city: "Vancouver", slug: "vancouver", n: 39 },
    { city: "Calgary", slug: "calgary", n: 10 },
    { city: "Quebec City", slug: "quebec-city", n: 8 },
    { city: "Ottawa", slug: "ottawa", n: 5 },
  ],
  "Egypt": [
    { city: "Cairo", slug: "cairo", n: 6 },
    { city: "Giza", slug: "giza", n: 2 },
  ],
  "France": [
    { city: "Paris", slug: "paris", n: 416 },
    { city: "Nice", slug: "nice", n: 49 },
    { city: "Marseille", slug: "marseille", n: 46 },
    { city: "Strasbourg", slug: "strasbourg", n: 41 },
    { city: "Bordeaux", slug: "bordeaux", n: 40 },
    { city: "Lyon", slug: "lyon", n: 30 },
    { city: "Toulouse", slug: "toulouse", n: 26 },
    { city: "Rennes", slug: "rennes", n: 20 },
    { city: "Avignon", slug: "avignon", n: 16 },
    { city: "Lille", slug: "lille", n: 16 },
    { city: "Colmar", slug: "colmar", n: 12 },
    { city: "Annecy", slug: "annecy", n: 11 },
    { city: "Clermont-Ferrand", slug: "clermont-ferrand", n: 11 },
    { city: "Nantes", slug: "nantes", n: 10 },
    { city: "Orléans", slug: "orleans", n: 9 },
    { city: "Montpellier", slug: "montpellier", n: 8 },
    { city: "Cannes", slug: "cannes", n: 7 },
  ],
  "Georgia": [
    { city: "Tbilisi", slug: "tbilisi", n: 6 },
  ],
  "Germany": [
    { city: "Berlin", slug: "berlin", n: 231 },
    { city: "Hamburg", slug: "hamburg", n: 72 },
    { city: "Munich", slug: "munich", n: 40 },
    { city: "Cologne", slug: "cologne", n: 36 },
    { city: "Leipzig", slug: "leipzig", n: 32 },
    { city: "Düsseldorf", slug: "dusseldorf", n: 27 },
    { city: "Frankfurt", slug: "frankfurt-main", n: 24 },
    { city: "Stuttgart", slug: "stuttgart", n: 22 },
    { city: "Dresden", slug: "dresden", n: 12 },
    { city: "Bremen", slug: "bremen", n: 11 },
    { city: "Heidelberg", slug: "heidelberg", n: 8 },
    { city: "Saarbrücken", slug: "saarbrucken", n: 7 },
    { city: "Nuremberg", slug: "nuremberg", n: 6 },
  ],
  "Hong Kong": [
    { city: "Hong Kong", slug: "hong-kong", n: 6 },
  ],
  "India": [
    { city: "Chennai", slug: "chennai", n: 7 },
    { city: "New Delhi", slug: "new-delhi", n: 5 },
    { city: "Hyderabad", slug: "hyderabad", n: 4 },
    { city: "Mumbai", slug: "mumbai", n: 3 },
  ],
  "Indonesia": [
    { city: "Bali", slug: "bali", n: 25 },
    { city: "Jakarta", slug: "jakarta", n: 3 },
  ],
  "Italy": [
    { city: "Rome", slug: "rome", n: 285 },
    { city: "Milan", slug: "milan", n: 166 },
    { city: "Naples", slug: "naples", n: 122 },
    { city: "Florence", slug: "florence", n: 73 },
    { city: "Turin", slug: "turin", n: 49 },
    { city: "Venice", slug: "venice", n: 44 },
    { city: "Palermo", slug: "palermo", n: 36 },
    { city: "Bologna", slug: "bologna", n: 34 },
    { city: "Pisa", slug: "pisa", n: 28 },
    { city: "Verona", slug: "verona", n: 21 },
    { city: "Genoa", slug: "genoa", n: 16 },
    { city: "Siena", slug: "siena", n: 16 },
    { city: "Lucca", slug: "lucca", n: 15 },
    { city: "Bolzano", slug: "bolzano", n: 9 },
    { city: "Reggio Calabria", slug: "reggio-calabria", n: 9 },
    { city: "Ravenna", slug: "ravenna", n: 7 },
    { city: "Monza", slug: "monza", n: 6 },
    { city: "Arezzo", slug: "arezzo", n: 6 },
    { city: "Ragusa", slug: "ragusa", n: 6 },
    { city: "Orvieto", slug: "orvieto", n: 4 },
    { city: "Reggio Emilia", slug: "reggio-emilia", n: 3 },
  ],
  "Japan": [
    { city: "Tokyo", slug: "tokyo", n: 480 },
    { city: "Saitama", slug: "saitama", n: 199 },
    { city: "Yokohama", slug: "yokohama", n: 117 },
    { city: "Osaka", slug: "osaka", n: 89 },
    { city: "Kobe", slug: "kobe", n: 22 },
    { city: "Kyoto", slug: "kyoto", n: 17 },
    { city: "Sapporo", slug: "sapporo", n: 2 },
  ],
  "Malaysia": [
    { city: "Kuala Lumpur", slug: "kuala-lumpur", n: 21 },
    { city: "Malacca", slug: "melaka", n: 6 },
    { city: "Penang", slug: "penang", n: 5 },
    { city: "Kota Kinabalu", slug: "kota-kinabalu", n: 4 },
  ],
  "Mexico": [
    { city: "Mexico City", slug: "mexico-city", n: 63 },
    { city: "Oaxaca", slug: "oaxaca", n: 23 },
    { city: "Guadalajara", slug: "guadalajara", n: 13 },
    { city: "Puerto Vallarta", slug: "puerto-vallarta", n: 12 },
    { city: "Playa del Carmen", slug: "playa-del-carmen", n: 11 },
    { city: "Tulum", slug: "tulum", n: 9 },
    { city: "Monterrey", slug: "monterrey", n: 5 },
    { city: "Cancun", slug: "cancun", n: 3 },
  ],
  "New Zealand": [
    { city: "Christchurch", slug: "christchurch", n: 22 },
    { city: "Auckland", slug: "auckland", n: 17 },
    { city: "Wellington", slug: "wellington", n: 10 },
  ],
  "Peru": [
    { city: "Lima", slug: "lima", n: 11 },
    { city: "Cusco", slug: "cusco", n: 7 },
    { city: "Callao", slug: "callao", n: 4 },
  ],
  "Philippines": [
    { city: "Manila", slug: "manila", n: 19 },
  ],
  "Singapore": [
    { city: "Singapore", slug: "singapore", n: 19 },
  ],
  "South Korea": [
    { city: "Seoul", slug: "seoul", n: 64 },
    { city: "Busan", slug: "busan", n: 19 },
    { city: "Incheon", slug: "incheon", n: 10 },
    { city: "Jeju", slug: "jeju", n: 6 },
    { city: "Daegu", slug: "daegu", n: 4 },
    { city: "Suwon", slug: "suwon", n: 3 },
  ],
  "Spain": [
    { city: "Barcelona", slug: "barcelona", n: 323 },
    { city: "Madrid", slug: "madrid", n: 155 },
    { city: "Valencia", slug: "valencia", n: 98 },
    { city: "Malaga", slug: "malaga", n: 59 },
    { city: "Seville", slug: "seville", n: 54 },
    { city: "Granada", slug: "granada", n: 43 },
    { city: "Bilbao", slug: "bilbao", n: 34 },
    { city: "Alicante", slug: "alicante", n: 30 },
    { city: "Cordoba", slug: "cordoba", n: 22 },
    { city: "Benidorm", slug: "benidorm", n: 16 },
    { city: "Murcia", slug: "murcia", n: 15 },
    { city: "Cádiz", slug: "cadiz", n: 11 },
    { city: "Ibiza", slug: "ibiza", n: 10 },
    { city: "Zaragoza", slug: "zaragoza", n: 10 },
    { city: "Santiago de Compostela", slug: "santiago-de-compostela", n: 9 },
    { city: "San Sebastian", slug: "san-sebastian", n: 9 },
    { city: "Toledo", slug: "toledo", n: 7 },
    { city: "Sitges", slug: "sitges", n: 7 },
    { city: "Castellón de la Plana", slug: "castellon-de-la-plana", n: 7 },
    { city: "Segovia", slug: "segovia", n: 6 },
    { city: "Vitoria-Gasteiz", slug: "vitoria-gasteiz", n: 6 },
    { city: "Santa Pola", slug: "santa-pola", n: 3 },
  ],
  "Thailand": [
    { city: "Bangkok", slug: "bangkok", n: 40 },
    { city: "Phuket", slug: "phuket", n: 5 },
    { city: "Chiang Mai", slug: "chiang-mai", n: 3 },
    { city: "Pattaya", slug: "pattaya", n: 3 },
  ],
  "Turkey": [
    { city: "Istanbul", slug: "istanbul", n: 48 },
    { city: "Antalya", slug: "antalya", n: 11 },
    { city: "Izmir", slug: "izmir", n: 8 },
    { city: "Ankara", slug: "ankara", n: 8 },
    { city: "Cappadocia", slug: "cappadocia", n: 6 },
  ],
  "United Arab Emirates": [
    { city: "Dubai", slug: "dubai", n: 29 },
    { city: "Abu Dhabi", slug: "abu-dhabi", n: 2 },
  ],
  "United Kingdom": [
    { city: "London", slug: "london", n: 772 },
    { city: "Manchester", slug: "manchester", n: 126 },
    { city: "Edinburgh", slug: "edinburgh", n: 90 },
    { city: "Liverpool", slug: "liverpool", n: 73 },
    { city: "Birmingham", slug: "birmingham", n: 72 },
    { city: "Leeds", slug: "leeds", n: 61 },
    { city: "Glasgow", slug: "glasgow", n: 55 },
    { city: "Leicester", slug: "leicester", n: 37 },
    { city: "Brighton", slug: "brighton", n: 29 },
    { city: "Oxford", slug: "oxford", n: 20 },
    { city: "Cardiff", slug: "cardiff", n: 20 },
    { city: "Belfast", slug: "belfast", n: 19 },
    { city: "York", slug: "york", n: 19 },
    { city: "Cambridge", slug: "cambridge", n: 16 },
    { city: "Bath", slug: "bath", n: 5 },
    { city: "Inverness", slug: "inverness", n: 2 },
  ],
  "United States": [
    { city: "New York", slug: "new-york", n: 186 },
    { city: "Los Angeles", slug: "los-angeles", n: 99 },
    { city: "Miami", slug: "miami", n: 88 },
    { city: "San Francisco", slug: "san-francisco", n: 59 },
    { city: "Chicago", slug: "chicago", n: 45 },
    { city: "Boston", slug: "boston", n: 41 },
    { city: "Washington DC", slug: "washington-dc", n: 23 },
    { city: "San Diego", slug: "san-diego", n: 23 },
    { city: "Las Vegas", slug: "las-vegas", n: 14 },
    { city: "Philadelphia", slug: "philadelphia", n: 14 },
    { city: "Seattle", slug: "seattle", n: 13 },
    { city: "New Orleans", slug: "new-orleans", n: 12 },
    { city: "Houston", slug: "houston", n: 7 },
    { city: "San Antonio", slug: "san-antonio", n: 7 },
    { city: "Nashville", slug: "nashville", n: 6 },
    { city: "Honolulu", slug: "honolulu", n: 6 },
    { city: "Austin", slug: "austin", n: 5 },
    { city: "Atlanta", slug: "atlanta", n: 4 },
    { city: "Phoenix", slug: "phoenix", n: 4 },
    { city: "Dallas", slug: "dallas", n: 3 },
  ],
  "Vietnam": [
    { city: "Ho Chi Minh City", slug: "ho-chi-minh", n: 25 },
    { city: "Hanoi", slug: "hanoi", n: 14 },
  ],
};

const BASE = 'https://radicalstorage.com';
/**
 * Our Travelpayouts deep link to Radical Storage: a city page when we have a
 * verified one, else the home page (it searches by location).
 * @param {{ slug?: string | null, subId: string }} o
 */
export function radicalStorageUrl({ slug = null, subId }) {
  const target = slug ? `${BASE}/luggage-storage/${slug}` : `${BASE}/`;
  return `https://tp.media/r?marker=754088&trs=553157&p=5867&u=${encodeURIComponent(target)}&sub_id=${encodeURIComponent(subId)}`;
}

/** The verified cities of one country (by our country name), most stores first. */
export const storageCitiesOf = (country) => RS_CITIES[country] ?? [];

// Many of our regions are a part of the city a storage page covers. Hong Kong
// and Singapore: every one of them. Elsewhere by name, and only where a reader
// standing there would call it the same place.
const ONE_CITY = new Set(['Hong Kong', 'Singapore']);
export const DISTRICT_OF = {
  "Indonesia": { "Ubud": "Bali", "Denpasar": "Bali", "Canggu": "Bali" },
  "Malaysia": { "George Town": "Penang" },
  "Philippines": { "Pasay": "Manila", "Makati": "Manila", "Taguig": "Manila", "Mandaluyong": "Manila", "Pasig": "Manila", "Parañaque": "Manila" },
  "South Korea": { "Seogwipo": "Jeju" },
  "Turkey": { "Göreme": "Cappadocia", "Nevşehir": "Cappadocia" },
  "United Arab Emirates": { "Downtown Dubai": "Dubai", "Jumeirah": "Dubai", "Deira": "Dubai", "Palm Jumeirah": "Dubai", "Dubai Marina": "Dubai", "Yas Island": "Abu Dhabi", "Saadiyat Island": "Abu Dhabi" },
};

/**
 * The verified city page for one of our regions, or null. The country is part
 * of the question: Perth, Scotland is not Perth, Australia.
 * @param {string | undefined} region
 * @param {string | undefined} country
 */
export function storageCityFor(region, country) {
  const list = storageCitiesOf(country);
  if (!region || list.length === 0) return null;
  if (ONE_CITY.has(country)) return list[0];
  const name = DISTRICT_OF[country]?.[region] ?? region;
  return list.find((x) => x.city === name) ?? null;
}
