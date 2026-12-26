import { defineMiddleware } from 'astro:middleware';
import { fitHeadingFont } from './lib/heading-font.mjs';

// The site is static, so this runs once per page while it is built (and in dev). It asks
// for the Korean, Japanese and Chinese heading face by the characters the page uses.
export const onRequest = defineMiddleware(async ({ url }, next) => {
  const page = await next();
  if (!/^\/(ko|ja|zh)(\/|$)/.test(url.pathname) || !page.headers.get('content-type')?.includes('text/html')) return page;
  return new Response(fitHeadingFont(await page.text(), url.pathname), page);
});
