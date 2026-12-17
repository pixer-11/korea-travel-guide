// Google-only noindex for the translated pages (owner trial, 2026-12-17).
//
// data/google-noindex-translations.json holds the switch, the reason, the
// review date and the baseline it is judged against. While it is on, every
// ko/ja/es/zh page carries <meta name="googlebot" content="noindex, follow">
// on top of the usual robots meta.
//
// Why "googlebot" and not "robots": Bing is the engine that sends the visits
// and the affiliate clicks (mostly to ja/zh pages), and Bing, Naver and the
// rest read only the robots meta (and their own bot name). The googlebot meta
// reaches Google alone, so the trial cannot cost the traffic that earns.
//
// Deliberately NOT the layout's `noindex` prop: that one also switches off the
// ad loader (ads only on indexable pages). These pages stay indexable for
// every engine but Google, so ads, analytics, sitemaps and hreflang stay
// exactly as they were.

/**
 * @param {{ lang: string, noindex?: boolean, isNotFound?: boolean, config?: { enabled?: boolean } | null }} p
 * @returns {boolean} true when the page should carry the googlebot noindex meta
 */
export function googleOnlyNoindex({ lang, noindex = false, isNotFound = false, config }) {
  if (!config || config.enabled !== true) return false;
  if (noindex || isNotFound) return false; // the robots meta already says noindex
  return lang !== 'en';
}
