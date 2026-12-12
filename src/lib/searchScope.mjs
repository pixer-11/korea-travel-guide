// Where a search result sits relative to the page the reader is on
// (owner, 2026-12-12): on a place's page, that place's results come first.
//
//   0  this region (a guide or event in it, the city itself, its itinerary)
//   1  elsewhere in this country (or the country itself)
//   2  anywhere else
//
// `region` and `country` are the LOCALIZED names, the same strings the index
// carries: a guide's `s` is "Region, Country", a city's `s` its country, an
// itinerary's `s` "City, Country" (or just the city when city and country share
// a name, e.g. Singapore). Matching on those strings means the index needs no
// new field and stays the size it is.
export function scopeOf(item, region = '', country = '') {
  if (region) {
    if (item.s === `${region}, ${country}`) return 0;
    if (item.k === 'City' && item.t === region && item.s === country) return 0;
    if (item.k === 'Itinerary' && item.s === region) return 0;
  }
  if (country) {
    if (item.k === 'Country' && item.t === country) return 1;
    if (item.s === country || item.s.endsWith(`, ${country}`)) return 1;
  }
  return 2;
}
