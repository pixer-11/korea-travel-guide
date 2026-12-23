// Shared path builder for the when-to-go tool, imported by the English and the
// localized route. Kept in one place on purpose: duplicating "which pages exist"
// across those two files is what let the roundup rules drift apart, and a
// mismatch here would mean a month that exists in English 404s in Korean.

import { getCollection } from 'astro:content';
import countryFacts from '../../data/country-facts.json';
import eventsData from '../../data/events.json';
import countriesData from '../../data/countries.json';
import { MONTHS, monthSlug, eligibleCountries, whenToGo } from './when-to-go.mjs';
import { buildToday } from './buildDay.mjs';
import { monthOnly } from './eventDates.mjs';

/** [{ countrySlug, month, data }] for every country with a full climate record. */
export async function whenToGoPages() {
  const posts = await getCollection('posts', ({ data }) => !data.draft);
  // Localized titles per post slug, so the month pages can label an event link
  // in the reader's language AND know whether the localized post URL exists —
  // a /ko/ link to an untranslated post would 404 into the weekly link check.
  const i18n = await getCollection('postI18n');
  const titlesBySlug = new Map();
  for (const e of i18n) {
    const m = titlesBySlug.get(e.data.slug) ?? {};
    m[e.data.lang] = e.data.title;
    titlesBySlug.set(e.data.slug, m);
  }
  const slugOf = new Map(countriesData.countries.map((c) => [c.name, c.slug]));
  const eventCount = new Map();
  for (const { data: d } of posts) if (d.category === 'event') eventCount.set(d.country ?? 'South Korea', (eventCount.get(d.country ?? 'South Korea') ?? 0) + 1);
  const out = [];
  for (const country of eligibleCountries(countryFacts)) {
    const countrySlug = slugOf.get(country);
    if (!countrySlug) continue; // not a destination we publish — no page
    for (const month of MONTHS) {
      // One build day everywhere (lib/buildDay): the holiday window and the
      // event grace period move with the build, not with the build's wall clock.
      const data = whenToGo(country, month, { countryFacts, events: eventsData, posts, now: buildToday().getTime() });
      if (!data) continue;
      // Lean DTOs: the full post objects would ship the whole frontmatter into
      // every month page's props five times over.
      data.eventPosts = (data.eventPosts ?? []).map((p) => ({
        id: p.id,
        title: p.data.title,
        region: p.data.region,
        start: p.data.eventStartDate,
        end: p.data.eventEndDate,
        monthOnly: monthOnly(p),
        over: new Date(p.data.eventEndDate ?? p.data.eventStartDate).toISOString().slice(0, 10) < buildToday().toISOString().slice(0, 10),
        titles: titlesBySlug.get(p.id) ?? {},
      }));
      data.hasEventsPage = (eventCount.get(country) ?? 0) >= 2; // where pages/events/[country] builds one
      out.push({ countrySlug, month, monthSlug: monthSlug(month), data });
    }
  }
  return out;
}

/** Country list for the index page, with venue counts. */
export async function whenToGoCountries() {
  const posts = await getCollection('posts', ({ data }) => !data.draft);
  const slugOf = new Map(countriesData.countries.map((c) => [c.name, c.slug]));
  return eligibleCountries(countryFacts)
    .filter((c) => slugOf.has(c))
    .map((country) => {
      const facts = (countryFacts.countries ?? countryFacts)[country] ?? {};
      return {
        country,
        // The filter above guarantees this; the ?? keeps the type honest.
        slug: slugOf.get(country) ?? country,
        venues: posts.filter((p) => (p.data.country ?? 'South Korea') === country).length,
        // The index colours each month from these. The CITY travels with them
        // on purpose: the record for the United States is New York's, so a row showing the colours without naming
        // the city would be a claim about a country this data cannot make.
        climate: facts.climate ?? null,
        climateCity: facts.climateCity ?? null,
        climateSource: facts.climateSource ?? null,
      };
    })
    .sort((a, b) => b.venues - a.venues || a.country.localeCompare(b.country));
}

/**
 * One entry per country, carrying all twelve of its month records.
 *
 * The country page exists because the month pages were 72–86% identical to each
 * other: the twelve-month climate table, the quiet-times list and the venue grid
 * were rendered on every one of them, so 1,020 URLs — 18% of the site — behaved
 * like a doorway set. Those three blocks describe the COUNTRY. They belong on
 * one page that the twelve link to, and the month pages keep what is actually
 * about their month.
 *
 * /tools/when-to-go/<country>/ also 404'd until now, which left 1,020 pages
 * hanging off the single global index with no parent between them.
 */
export async function whenToGoCountryPages() {
  const byCountry = new Map();
  for (const page of await whenToGoPages()) {
    const list = byCountry.get(page.countrySlug) ?? [];
    list.push(page);
    byCountry.set(page.countrySlug, list);
  }
  return [...byCountry].map(([countrySlug, pages]) => ({
    countrySlug,
    // Month order, not whatever the map happened to collect.
    months: pages.sort((a, b) => a.data.month - b.data.month),
  }));
}
