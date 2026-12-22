import { translatedPosts } from '../lib/post-index.mjs';
import { localizePath, type Lang } from './utils';

// Shared helper for localizing post CARDS on hub pages (destinations, events,
// region hubs, roundups…). Loads the translated title/description for the current
// language and lets a hub show localized card copy + link to the localized post
// URL — falling back to the English post when a translation is missing (so a
// brand-new untranslated post never 404s or shows a half-empty card).
export async function loadCardTranslations(lang: Lang) {
  if (lang === 'en') return new Map<string, { title: string; description: string }>();
  // One map per language for the whole build. This filtered all 19,000
  // translations again for every hub page: 204 ms a page against 2 ms in
  // English, minutes of every deploy (2026-12-22).
  return translatedPosts(lang) as Promise<Map<string, { title: string; description: string }>>;
}

export function cardHelpers(
  tr: Map<string, { title: string; description: string }>,
  lang: Lang
) {
  return {
    title: (id: string, enTitle: string) => tr.get(id)?.title ?? enTitle,
    desc: (id: string, enDesc: string) => tr.get(id)?.description ?? enDesc,
    href: (id: string, trailingSlash = false) => {
      const path = lang !== 'en' && tr.has(id) ? localizePath(`/posts/${id}`, lang) : `/posts/${id}`;
      return trailingSlash && !path.endsWith('/') ? `${path}/` : path;
    },
  };
}
