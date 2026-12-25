// Is the listing Google answered with the kind of place the topic asked for?
//
// "Traditional market worth visiting in Hoi An" came back with a souvenir shop called
// "Central Market", the same search in Fethiye with a grocery, and a park search in Borjomi
// with an inn called "borjomi-park". Each was open, well rated and in the right town, so
// each passed. The writer then had a name to go on and wrote about a market and a park, and
// the photo search found pictures of the real ones (read 2026-12-26). A viewpoint pinned
// as plain "City View" went the same way: the guide described another square, under a photo
// of the seafront.
//
// Google says what each listing is on the same answer, for no extra money. The type names
// are from its published table (Place Types (New), read 2026-12-26).

const LODGING = /^(?:lodging|hotel|resort_hotel|extended_stay_hotel|motel|hostel|inn|japanese_inn|budget_japanese_inn|guest_house|private_guest_room|bed_and_breakfast|farmstay|cottage|camping_cabin|mobile_home_park|rv_park)$/;
const OFFICE = /^(?:travel_agency|tour_agency|real_estate_agency|corporate_office|car_rental|taxi_service|parking|parking_lot|parking_garage)$/;
// Only what sells goods. The "…_shop" types serve food, apart from gift shops.
const SHOP = /^(?:store|[a-z_]+_store|gift_shop|supermarket|discount_supermarket|hypermarket|wholesaler)$/;
const MARKET = /^(?:market|farmers_market|flea_market|food_court|shopping_mall)$/;
// A hotel in a palace, or a shop in a listed building, is still something to go and see.
const SIGHT = /^(?:tourist_attraction|cultural_landmark|historical_landmark|historical_place|monument|sculpture|castle|fountain|museum|art_museum|history_museum|art_gallery|observation_deck|scenic_spot|park|city_park|national_park|state_park|nature_preserve|garden|botanical_garden|plaza|bridge|beach|island|lake|river|woods|mountain_peak|hiking_area|marina|church|mosque|synagogue|hindu_temple|buddhist_temple|shinto_shrine)$/;

// What each topic of TOPIC_TEMPLATES (scripts/generate.mjs) can be answered with.
//   sight   a thing to look at: not a place to sleep, an agency, or a shop
//   market  the same, and a shop is only right if it is also a market
//   any     whatever is worth a visit, but still not a room or an agency
//   food    left alone: what the listing sells is what the guide is about
//   shop    likewise
export const TOPIC_KIND = {
  'top attraction': 'sight', museum: 'sight', 'historic site': 'sight', park: 'sight', viewpoint: 'sight',
  'art gallery': 'sight', 'night view': 'sight', waterfront: 'sight', 'old quarter': 'sight',
  'local market': 'market',
  'hidden gem': 'any',
  'local restaurant': 'food', 'street food': 'food', 'trendy cafe': 'food', bakery: 'food', bar: 'food', seafood: 'food',
  noodles: 'food', breakfast: 'food', vegetarian: 'food', grill: 'food', 'concept cafe': 'food',
  'design shop': 'shop', bookshop: 'shop',
};

// "City View", "Sunset viewpoint": a pin somebody dropped, named for what you do there.
const VIEW_ONLY = /^(?:the )?(?:(?:city|town|night|sunset|sunrise|panoramic|panorama|scenic|sea|ocean|river|mountain|best|nice|beautiful|great) )*(?:view|views|viewpoint|view point|viewing point|viewing deck|observation deck|observation point|lookout|lookout point|mirador)$/i;

/**
 * Why this listing is not what the topic asked for, or null.
 * A topic that is not in the table (a hand-picked target) and a listing Google gives no
 * type are both let through: there is nothing to hold them against.
 * @param {string | undefined} topic
 * @param {{ name?: string, primaryType?: string, types?: string[] } | null | undefined} place
 * @returns {string | null}
 */
export function topicMismatch(topic, place) {
  const kind = TOPIC_KIND[topic ?? ''];
  if (!kind || kind === 'food' || kind === 'shop' || !place) return null;
  if (VIEW_ONLY.test(String(place.name ?? '').trim())) return 'the pin has no name of its own';
  const main = place.primaryType;
  if (!main) return null;
  const all = [main, ...(place.types ?? [])];
  const has = (re) => all.some((t) => re.test(t));
  const no = `Google calls it a ${main.replace(/_/g, ' ')}, not a ${topic}`;
  if ((LODGING.test(main) || OFFICE.test(main)) && !has(SIGHT)) return no;
  if (kind === 'market' && SHOP.test(main) && !has(MARKET)) return no;
  if (kind === 'sight' && SHOP.test(main) && !has(SIGHT) && !has(MARKET)) return no;
  return null;
}
