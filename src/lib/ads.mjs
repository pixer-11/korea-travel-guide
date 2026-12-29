// Ad-network readiness: one data file, two outputs.
//
// The owner's goal is traffic that can carry ads (2026-10-09). AdSense and the
// ad networks after it all need the loader on the page BEFORE the application
// is reviewed, and an ads.txt at the root that names the publisher. Both are
// derived from data/ads.json so switching ads on is a one-line edit of that
// file plus the network's own dashboard, not a code change. With the file
// empty (today) nothing renders and no ads.txt is written: the site is exactly
// as it was.
//
// A publisher id is public by design (it sits in every page's source and in
// ads.txt), so it belongs in data/, not in a secret.

export const ADSENSE_CLIENT_RE = /^ca-pub-\d{10,20}$/;

/** The validated AdSense client id, or '' when ads are off or the id is malformed. */
export function adsenseClient(ads) {
  const id = String(ads?.adsense?.client ?? '').trim();
  return ADSENSE_CLIENT_RE.test(id) ? id : '';
}

/** True when any network is configured: the page may load an ad script. */
export function adsEnabled(ads) {
  return Boolean(adsenseClient(ads));
}

/**
 * Lines for /ads.txt (IAB spec: domain, publisher id, relationship, certification
 * authority id). AdSense's publisher id in ads.txt drops the "ca-" prefix.
 * Extra lines (another network, a reseller) come verbatim from ads.extraAdsTxt.
 */
export function adsTxtLines(ads) {
  const out = [];
  const client = adsenseClient(ads);
  if (client) out.push(`google.com, ${client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`);
  for (const line of ads?.extraAdsTxt ?? []) {
    const s = String(line).trim();
    if (s) out.push(s);
  }
  return out;
}

// Policies, forms and the visitor's own list carry no article for an ad to sit
// beside; Google counts ads on such screens against a site ("screens without
// publisher content", 2026-12-22).
const NO_AD_PATH = /^\/(?:(?:ko|ja|es|zh)\/)?(?:privacy|terms|contact|about|methodology|newsletter|my-trip|free)(?:\/|$)/;

// Tools are boxes to fill in, and Auto ads looks for room inside them: the
// AdSense preview offered slots in the eSIM chooser, between the date fields and
// their answer, and between two rows of the month table (2026-12-29). The eSIM
// and flight pages also earn by their own links. What is read like a guide keeps
// its ads: a country, or one month of it, under when-to-go. A tool added later
// starts without ads.
const NO_AD_TOOL = /^\/(?:(?:ko|ja|es|zh)\/)?(?:flights(?:\/|$)|tools(?:\/(?!when-to-go\/[^/])|$))/;

// Index pages only lead elsewhere, and the same policy names screens "used for
// navigation". The home page keeps the loader: that is where AdSense looks for it.
const NO_AD_INDEX = /^\/(?:(?:ko|ja|es|zh)\/)?(?:continents(?:\/[^/]+)?|destinations|regions|essentials|itinerary)\/?$/;

/** False on pages that must not load the ad script. */
export function adsAllowedOn(pathname) {
  const p = String(pathname ?? '');
  return ![NO_AD_PATH, NO_AD_TOOL, NO_AD_INDEX].some((re) => re.test(p));
}

/** The AdSense loader URL for the page head, or '' when off. */
export function adsenseLoaderSrc(ads) {
  const client = adsenseClient(ads);
  return client ? `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}` : '';
}
