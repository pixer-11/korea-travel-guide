// ─────────────────────────────────────────────────────────────
//  WANDER ATLAS WORKER — server endpoints beside the static site.
//  Static assets are served asset-first by Cloudflare; only non-asset
//  paths reach this code. Everything degrades gracefully when an env
//  var is missing (static site is never affected).
//
//  Routes:
//   GET/POST /preferences  — subscriber self-service (HMAC-signed links)
//   POST     /tg           — Telegram bot webhook (owner-only remote control:
//                            /현황, /미리보기, /발송 → inline-button confirm)
//
//  Env (Cloudflare → Workers → korea-travel-guide → Settings → Variables):
//   MAILERLITE_API_TOKEN   — MailerLite API token
//   NEWSLETTER_LINK_SECRET — random string; signs /preferences links
//   TELEGRAM_BOT_TOKEN     — the site's own bot (NOT the second-brain bot)
//   TELEGRAM_CHAT_ID       — owner chat id (remote-control auth)
//   GITHUB_DISPATCH_TOKEN  — fine-grained PAT, Actions read/write on the repo
// ─────────────────────────────────────────────────────────────

const ML = 'https://connect.mailerlite.com/api';
const REPO = 'pixer-11/korea-travel-guide';
const NEWSLETTER_WORKFLOW = 'newsletter-weekly.yml';

// ── crypto helpers (Web Crypto, hex output) ──────────────────
const enc = new TextEncoder();
async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const timingSafeEq = (a, b) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
};

// ── MailerLite ───────────────────────────────────────────────
async function ml(env, path, opts = {}) {
  const res = await fetch(`${ML}${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${env.MAILERLITE_API_TOKEN}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(opts.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`ML ${res.status}: ${JSON.stringify(body).slice(0, 150)}`);
  return body;
}

// ── Telegram ─────────────────────────────────────────────────
async function tg(env, method, payload) {
  return fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then((r) => r.json()).catch(() => null);
}
const say = (env, text, extra = {}) =>
  tg(env, 'sendMessage', { chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true, ...extra });

// ── GitHub workflow dispatch ─────────────────────────────────
async function dispatchNewsletter(env, live) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${NEWSLETTER_WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'wander-atlas-worker',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ ref: 'main', inputs: { live: live ? 'true' : 'false' } }),
  });
  return res.status === 204;
}

// ── /preferences ─────────────────────────────────────────────
const LANGS = { en: 'English', ko: '한국어', ja: '日本語', es: 'Español', zh: '中文' };

function prefsHtml({ email, region, lang, sig, saved = false, unsubbed = false }) {
  const opt = (val, cur, label) => `<option value="${val}"${val === cur ? ' selected' : ''}>${label}</option>`;
  const langOpts = Object.entries(LANGS).map(([v, l]) => opt(v, lang || 'en', l)).join('');
  const note = unsubbed
    ? '<p class="ok">Unsubscribed. You will not receive further emails. / 구독이 해지되었습니다.</p>'
    : saved ? '<p class="ok">Saved! / 저장되었습니다.</p>' : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Newsletter preferences · Wander Atlas</title><style>
body{font-family:system-ui,sans-serif;background:#f7f3ec;color:#201c17;margin:0;display:grid;place-items:center;min-height:100vh}
.card{background:#fff;border:1px solid #e5dfd2;border-radius:14px;padding:2rem;max-width:420px;width:calc(100% - 2rem);margin:1rem}
h1{font-size:1.3rem;margin:0 0 .35rem}p.dim{color:#6b6357;font-size:.92rem;margin:.2rem 0 1.2rem}
label{display:block;font-weight:600;margin:.9rem 0 .3rem}select,input{width:100%;padding:.55rem .7rem;border:1px solid #d8d2c4;border-radius:8px;font-size:1rem}
button{margin-top:1.2rem;width:100%;padding:.7rem;border:0;border-radius:9px;background:#c8443a;color:#fff;font-weight:700;font-size:1rem;cursor:pointer}
button.ghost{background:transparent;color:#8a2f28;border:1px solid #d8d2c4;margin-top:.6rem}
.ok{background:#eaf5ea;border:1px solid #bcd9bc;border-radius:8px;padding:.6rem .8rem}</style></head><body>
<div class="card"><h1>Newsletter preferences</h1><p class="dim">${esc(email)}</p>${note}
<form method="POST" action="/preferences">
<input type="hidden" name="e" value="${esc(email)}"><input type="hidden" name="s" value="${esc(sig)}">
<label>Region focus / 관심 지역</label><input name="region" value="${esc(region || '')}" placeholder="e.g. seoul (blank = global picks)">
<label>Language / 언어</label><select name="lang">${langOpts}</select>
<button name="action" value="save">Save preferences</button>
<button class="ghost" name="action" value="unsubscribe">Unsubscribe / 구독 해지</button>
</form></div></body></html>`;
}

// The page echoes the address, the signature and a stored region back into
// HTML; region is set by a public form, so all three are escaped (10-05 audit:
// `"><script>` as a region rendered as markup). It also carries a one-click
// unsubscribe, so it is never framed and never leaks its signed URL onward.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PREFS_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

async function handlePreferences(request, env) {
  if (!env.MAILERLITE_API_TOKEN || !env.NEWSLETTER_LINK_SECRET) {
    return new Response('Preferences are not enabled yet.', { status: 503 });
  }
  const url = new URL(request.url);
  let email, sig, action = null, region = null, lang = null;
  if (request.method === 'POST') {
    const form = await request.formData();
    email = String(form.get('e') || '');
    sig = String(form.get('s') || '');
    action = String(form.get('action') || 'save');
    region = String(form.get('region') || '').trim().toLowerCase() || null;
    if (region && !FIELD_OK.region(region)) region = null;
    lang = String(form.get('lang') || 'en');
    if (!FIELD_OK.lang(lang)) lang = 'en';
  } else {
    email = url.searchParams.get('e') || '';
    sig = url.searchParams.get('s') || '';
  }
  const want = await hmacHex(env.NEWSLETTER_LINK_SECRET, email.toLowerCase());
  if (!email || !timingSafeEq(want, sig)) return new Response('Invalid or expired link.', { status: 403 });

  if (request.method === 'POST') {
    if (action === 'unsubscribe') {
      // MailerLite: set status unsubscribed via upsert.
      await ml(env, '/subscribers', { method: 'POST', body: JSON.stringify({ email, status: 'unsubscribed' }) });
      return new Response(prefsHtml({ email, region, lang, sig, unsubbed: true }), { headers: PREFS_HEADERS });
    }
    await ml(env, '/subscribers', {
      method: 'POST',
      body: JSON.stringify({ email, fields: { region, lang } }),
    });
    return new Response(prefsHtml({ email, region, lang, sig, saved: true }), { headers: PREFS_HEADERS });
  }

  // GET — load current fields to prefill.
  let cur = {};
  try {
    const { data } = await ml(env, `/subscribers/${encodeURIComponent(email)}`);
    cur = data?.fields || {};
  } catch { /* new/unknown subscriber — empty form */ }
  return new Response(prefsHtml({ email, region: cur.region, lang: cur.lang, sig }), { headers: PREFS_HEADERS });
}

// ── Telegram webhook (owner-only remote control) ─────────────
async function handleTelegram(request, env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return new Response('ok');
  // setWebhook registers secret_token = HMAC(bot_token, 'wh') — reject others.
  const want = await hmacHex(env.TELEGRAM_BOT_TOKEN, 'wh');
  const got = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!timingSafeEq(want.slice(0, 64), got)) return new Response('forbidden', { status: 403 });

  const update = await request.json().catch(() => null);
  if (!update) return new Response('ok');

  // Inline-button confirm for /발송 — stateless: callback carries a signed timestamp.
  if (update.callback_query) {
    const cq = update.callback_query;
    if (String(cq.from?.id) !== String(env.TELEGRAM_CHAT_ID)) return new Response('ok');
    const [tag, ts, sig] = String(cq.data || '').split(':');
    if (tag === 'send') {
      // Telegram caps callback_data at 64 BYTES — "send:" + 13-digit ts + ":" +
      // full 64-char HMAC is 83 and gets the whole message rejected, so both
      // sides use the first 40 hex chars (160 bits — ample for a 10-min token).
      const valid = timingSafeEq((await hmacHex(env.NEWSLETTER_LINK_SECRET || env.TELEGRAM_BOT_TOKEN, `send:${ts}`)).slice(0, 40), sig || '');
      const fresh = Date.now() - Number(ts) < 10 * 60 * 1000;
      if (!valid || !fresh) {
        await tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: '만료된 버튼입니다. /발송 을 다시 입력하세요.' });
      } else if (!env.GITHUB_DISPATCH_TOKEN) {
        await tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'GITHUB_DISPATCH_TOKEN 미설정' });
      } else {
        const ok = await dispatchNewsletter(env, true);
        await tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: ok ? '발송 시작!' : '실패' });
        await say(env, ok
          ? '📮 뉴스레터 실제 발송을 시작했습니다. 몇 분 안에 발송 결과 알림이 옵니다.'
          : '❌ 발송 트리거 실패 — GITHUB_DISPATCH_TOKEN 권한을 확인해 주세요.');
      }
    }
    return new Response('ok');
  }

  const msg = update.message;
  if (!msg || String(msg.chat?.id) !== String(env.TELEGRAM_CHAT_ID)) return new Response('ok');
  const text = (msg.text || '').trim();

  if (text === '/현황' || text === '/status') {
    try {
      const { total } = await ml(env, '/subscribers?limit=0&page=1').then((r) => ({ total: r.meta?.total ?? r.total ?? '?' }));
      await say(env, `📊 뉴스레터 현황\n구독자: ${total}명\n다음 자동 발송: 매주 일요일 아침 (드라이런) — 실발송은 /발송 으로.`);
    } catch (e) {
      await say(env, `⚠️ 현황 조회 실패: ${e.message.slice(0, 120)}`);
    }
  } else if (text === '/미리보기' || text === '/preview') {
    if (!env.GITHUB_DISPATCH_TOKEN) { await say(env, '⚠️ GITHUB_DISPATCH_TOKEN이 아직 설정되지 않았습니다.'); return new Response('ok'); }
    const ok = await dispatchNewsletter(env, false);
    await say(env, ok
      ? '🔍 미리보기(드라이런)를 시작했습니다 — 실제 발송 없이 이번 주 내용을 만들어 몇 분 안에 알려드립니다.'
      : '❌ 미리보기 트리거 실패 — 토큰 권한을 확인해 주세요.');
  } else if (text === '/발송' || text === '/send') {
    const ts = String(Date.now());
    const sig = (await hmacHex(env.NEWSLETTER_LINK_SECRET || env.TELEGRAM_BOT_TOKEN, `send:${ts}`)).slice(0, 40);
    await say(env, '⚠️ 구독자 전원에게 실제 이메일을 보냅니다. 정말 발송할까요? (버튼은 10분간 유효)', {
      reply_markup: { inline_keyboard: [[{ text: '📮 네, 실제로 발송합니다', callback_data: `send:${ts}:${sig}` }]] },
    });
  } else if (text.startsWith('/')) {
    await say(env, '🤖 사용 가능한 명령\n/현황 — 구독자 수와 다음 발송 일정\n/미리보기 — 이번 주 뉴스레터 드라이런\n/발송 — 실제 발송 (버튼으로 한 번 더 확인)');
  }
  return new Response('ok');
}

// ── /api/subscribe ───────────────────────────────────────────
// First-party signup relay. Tracker blocklists (EasyPrivacy etc.) kill browser
// requests to assets.mailerlite.com — that was every "Network hiccup" signup
// failure — and MailerLite also 403s the form endpoint when called FROM a
// datacenter (worker) even with browser headers. So the reliable path is the
// official Connect API with our token: upsert the subscriber into the same
// "Newsletter Subscribers" group the embedded form fed. Form-endpoint forward
// stays as a best-effort fallback when the token env var is absent.
const ML_FORM = 'https://assets.mailerlite.com/jsonp/2523042/forms/193609989933237794/subscribe';
const SIGNUP_GROUP = 'Newsletter Subscribers';
let signupGroupId = null; // cached per isolate
// What a public, unauthenticated POST may set (2026-10-05 audit): the form
// sends region slugs, a site language and a short source tag — nothing else
// reaches MailerLite, and nothing longer than a field needs.
const FIELD_OK = {
  region: (v) => v === '__global__' || /^[a-z0-9-]{1,40}(,[a-z0-9-]{1,40}){0,5}$/.test(v),
  lang: (v) => Object.prototype.hasOwnProperty.call(LANGS, v),
  // The forms send a pathname ("/ko/posts/x/"), "popup:/path/" or
  // "itinerary:slug" — the first version of this rule refused all three and
  // signups lost their source (Codex, 10-05).
  signup_source: (v) => /^[A-Za-z0-9_:/.%-]{1,160}$/.test(v),
  itinerary_url: (v) => /^https:\/\/wanderatlasguides\.com\/(?:(?:ko|ja|es|zh)\/)?itinerary\/[a-z0-9-]+\/?$/.test(v),
};
const SITE_ORIGINS = new Set(['https://wanderatlasguides.com', 'https://www.wanderatlasguides.com']);

async function handleSubscribe(request, env) {
  // A browser always sends Origin on a cross-site POST; a form on another site
  // signing strangers up is refused. (A script can omit it — the rate limit
  // below is for that.)
  const origin = request.headers.get('Origin');
  if (origin && !SITE_ORIGINS.has(origin)) return Response.json({ success: false, error: 'forbidden' }, { status: 403 });
  // Five signups a minute per address is far above any reader and far below a
  // bombing script. The binding is optional: without it this is a no-op.
  if (env.SUBSCRIBE_RL) {
    const { success } = await env.SUBSCRIBE_RL.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
    if (!success) return Response.json({ success: false, error: 'rate-limited' }, { status: 429 });
  }
  const form = await request.formData().catch(() => null);
  const email = String(form?.get('fields[email]') || '').trim();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ success: false, error: 'invalid-email' }, { status: 400 });

  if (env.MAILERLITE_API_TOKEN) {
    const fields = {};
    // itinerary_url: set by the itinerary-page lead magnet; the welcome
    // automation uses it to link the subscriber back to the exact plan.
    // Every field is checked against FIELD_OK; a field that fails is dropped
    // and the signup still goes through.
    for (const k of ['region', 'lang', 'signup_source', 'itinerary_url']) {
      const v = String(form.get(`fields[${k}]`) || '').trim();
      if (v && FIELD_OK[k](v)) fields[k] = v;
    }
    // itinerary_url lands as a LINK in the welcome email. The form only ever
    // sends our own itinerary paths, but the endpoint is public — a crafted
    // POST could plant an arbitrary external URL and turn our welcome mail
    // into a phishing carrier. Accept only our own /itinerary/ pages; anything
    // else is dropped (signup still proceeds, just without the deep link) —
    // FIELD_OK.itinerary_url above.
    if (!signupGroupId) {
      try {
        const g = await ml(env, `/groups?filter[name]=${encodeURIComponent(SIGNUP_GROUP)}&limit=100`);
        signupGroupId = (g.data || []).find((x) => x.name === SIGNUP_GROUP)?.id || null;
        // Not fatal — but a subscriber created outside the group is a
        // subscriber the weekly send never reaches, which looks to them like
        // a signup that did nothing. Say it out loud so the logs can show it.
        if (!signupGroupId) console.warn(`subscribe: group "${SIGNUP_GROUP}" not found — subscriber will be created ungrouped`);
      } catch (e) {
        console.warn(`subscribe: group lookup failed (${String(e.message).slice(0, 80)}) — subscriber will be created ungrouped`);
      }
    }
    // Double opt-in. The Connect API defaults a created subscriber to
    // `active`, which silently skipped confirmation the moment we moved off
    // the form endpoint: every page promised a confirmation link that never
    // arrived, and anyone could sign a stranger up. Creating them as
    // `unconfirmed` hands the confirmation email back to MailerLite.
    // NEVER downgrade an existing active subscriber (they'd stop receiving
    // the newsletter) or resurrect an unsubscribed one (that ignores their
    // opt-out) — only new and still-unconfirmed records carry the status.
    let keepStatus = false;
    let currentStatus = null;
    try {
      const cur = await ml(env, `/subscribers/${encodeURIComponent(email)}`);
      currentStatus = cur?.data?.status ?? null;
      keepStatus = currentStatus === 'active' || currentStatus === 'unsubscribed';
    } catch { /* unknown email — a genuinely new signup */ }

    // An unsubscribed address is where "I signed up and nothing happened"
    // comes from: refusing to resurrect it is correct (anything else overrides
    // their own opt-out), the upsert then succeeds anyway, and the page
    // cheerfully says "check your inbox" for a confirmation MailerLite will
    // never send. The two failed signups on 2026-07-31 fit this exactly and
    // there was no log to say so. Tell the reader instead — reactivating is
    // their decision, via the preferences link in any email they still hold.
    if (currentStatus === 'unsubscribed') {
      console.warn('subscribe: refused to reactivate an unsubscribed address');
      return Response.json({ success: false, error: 'unsubscribed' }, { status: 409 });
    }
    // An ACTIVE subscriber's preferences are theirs: a public POST naming their
    // address must not rewrite them (anyone could). Only the group is sent;
    // changes go through the signed /preferences link.
    const upsert = (f) => ml(env, '/subscribers', {
      method: 'POST',
      body: JSON.stringify({
        email,
        ...(keepStatus ? {} : { fields: f }),
        ...(signupGroupId ? { groups: [signupGroupId] } : {}),
        ...(keepStatus ? {} : { status: 'unconfirmed' }),
      }),
    });
    try {
      await upsert(fields);
      return Response.json({ success: true });
    } catch (e) {
      // A custom field that doesn't exist in MailerLite yet 422s the whole
      // upsert. Losing the signup over metadata is never acceptable — retry
      // once with only the battle-tested core fields.
      if (fields.itinerary_url) {
        const { itinerary_url, ...core } = fields;
        try {
          await upsert(core);
          return Response.json({ success: true });
        } catch { /* fall through to the real error */ }
      }
      // The upstream message (MailerLite's own error body) goes to the log,
      // not to an anonymous caller.
      console.warn(`subscribe: upsert failed — ${String(e.message).slice(0, 200)}`);
      return Response.json({ success: false, error: 'upstream' }, { status: 502 });
    }
  }

  // No API token configured on the worker — forward to the form endpoint and
  // hope this POP isn't blocked (better than dropping the signup silently).
  const res = await fetch(ML_FORM, {
    method: 'POST',
    body: form,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      Origin: 'https://wanderatlasguides.com',
      Referer: 'https://wanderatlasguides.com/',
      Accept: 'application/json',
    },
  });
  const body = await res.json().catch(() => ({ success: false }));
  return Response.json(body, { status: res.ok ? 200 : res.status });
}

// ── Klook click relay ────────────────────────────────────────
// Klook attribution lives in ONE field: aid=api|13694|<click-token>-754088|…
// Travelpayouts mints that token per click. Until 2026-07-29 its Drive script
// did it in the browser; dropping that script (26 of every page's 38 requests,
// pulling doubleclick and googlesyndication along with it) left every Klook link
// on the site with an EMPTY token slot — `api|13694|-754088|pid|754088`. The
// links still reach Klook, so nothing looked broken, but no booking made through
// them can be credited. Hotels were genuinely unaffected: their marker sits in
// the URL itself, which is the case the removal commit checked.
//
// A Travelpayouts short link mints a real token but always lands on Klook's
// homepage, and appending `?k_site=` to it is ignored (verified 2026-08-06). So:
// ask the short link for its redirect, take the token it just issued, and
// re-point k_site at the page the reader actually asked for. One extra hop,
// server-side, and no third-party script back on the page.
//
// Fails OPEN: any error still sends the reader to Klook. A missed commission is
// bad; a dead "Where to stay" button on every guide is worse.
const TP_KLOOK_SHORTLINK = 'https://klook.tpx.lv/2NXPH8MA';

// Since 2026-10-13 the short link answers 403 to a request with no User-Agent
// (or curl's), and a Worker's fetch sends none — so every click fell through to
// the token-less fallback: Klook still opened, nothing could be credited
// (affiliate status check, 10-13 and 10-14). The click is the reader's, so the
// reader's own User-Agent goes with it. Bots are NOT refused upstream when they
// wear a browser UA — that is what isReaderClick() below is for (10-18). A
// request with no UA at all never reaches this fetch any more.
const RELAY_UA = 'Mozilla/5.0 (compatible; WanderAtlasRelay/1.0; +https://wanderatlasguides.com)';
export function relayUserAgent(request) {
  return request?.headers?.get('user-agent') || RELAY_UA;
}

// WHICH page sent the reader here, as a Travelpayouts SubID.
//
// Measured 94 affiliate clicks and 0 bookings, with no way to tell which page
// produced either — every hotel and tour CTA on the site builds the identical
// /go/klook link. Travelpayouts' documented mechanism is `?sub_id=` on the
// short link, and the value comes from the Referer because this relay is
// same-origin: the browser sends the full referring URL by default, so all
// nine link-building components are covered without touching any of them.
//
// SubIDs accept letters, digits and underscore (max 4096 chars). The path is
// normalised into that alphabet and truncated hard — the header is
// attacker-controllable, so nothing but [a-z0-9_] ever reaches the URL.
export function subIdFromReferer(referer) {
  if (!referer) return null;
  let u;
  try { u = new URL(referer); } catch { return null; }
  // Only our own pages. A foreign Referer would attribute someone else's
  // traffic to one of our SubIDs.
  if (!/(^|\.)wanderatlasguides\.com$/.test(u.hostname)) return null;
  const slug = u.pathname
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return slug || 'home';
}

// An explicit ?sub_id= beats the Referer. The Referer only ever knew which PAGE
// the click came from; a component knows which BLOCK on that page, and telling
// the tours widget apart from the sticky bar is the difference between "posts
// carry clicks" and knowing where to put the next one. Sanitised through the
// same alphabet as the Referer path, because a query parameter is no less
// attacker-controllable than a header.
function explicitSubId(url) {
  const raw = url.searchParams.get('sub_id');
  if (!raw) return null;
  const clean = raw.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
  return clean || null;
}

// Block first, then page: "sticky_bar__zh_posts_hangzhou_…". Either alone lost
// half the answer — an explicit id hid the page, the Referer hid the block, and
// the tours links carried no block at all (2026-12-23).
export function joinSubId(block, page) {
  return block && page ? `${block}__${page}` : block ?? page;
}

// Is this a reader who clicked a button on one of our pages?
//
// 2026-10-18: Travelpayouts wrote, on Klook's behalf, about "an unusual spike"
// in our clicks. A four-minute tail of this worker: 17 of 21 requests were
// /go/klook — from Singapore hosting ranges, Tencent Cloud and Microsoft, with
// no Referer or with /go/klook itself as the Referer, on browser-looking
// User-Agents. Every one of them minted a Travelpayouts click in the fetch
// below (since the 10-13 User-Agent fix the short link accepts them). A reader
// always arrives from one of our pages: every /go/klook href is same-origin,
// and the browser sends that page as the Referer. Anything else still reaches
// Klook, but as a plain link — no affiliate click is recorded for it.
//
// 2026-10-28: it came back at 1–5 thousand a day (TP: 45,149 Klook clicks in
// October, 0 bookings). A two-minute tail: residential ISPs in VN, JO, ZA, PK,
// PH, Chrome UAs, Referer "https://wanderatlasguides.com" — and
// Sec-Fetch-Site "none". A browser never sends that pair: "none" means typed
// or bookmarked, which carries no Referer, and a click on our page says
// "same-origin". A browser also never sends a Referer without the "/" after
// the host (strict-origin-when-cross-origin sends the full page URL here).
// Browsers too old for Sec-Fetch-* still pass on the Referer alone.
const NOT_A_READER = /bot|crawl|spider|slurp|preview|scan|fetch|python|curl|wget|httpclient|go-http|java\/|okhttp|axios|headless|phantom|puppeteer|playwright|selenium/i;
export function isReaderClick(request) {
  const ua = request?.headers?.get('user-agent') || '';
  if (!ua || NOT_A_READER.test(ua)) return false;
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  // A click is a navigation; a prefetch or fetch() from a page is not.
  const mode = request.headers.get('sec-fetch-mode');
  if (mode && mode !== 'navigate') return false;
  const raw = request.headers.get('referer') || '';
  if (!/^https:\/\/[^/?#]+\//.test(raw)) return false;
  let ref;
  try { ref = new URL(raw); } catch { return false; }
  if (!/(^|\.)wanderatlasguides\.com$/.test(ref.hostname)) return false;
  return !ref.pathname.startsWith('/go/');
}

// Was the link stamped by our page's own click handler (BaseLayout.astro)?
//
// 2026-12-12: the header test above no longer holds them back. Travelpayouts
// counted 20.7k Klook clicks in November and 12.7k in December 1-12, with one
// booking, while GA4 — which keeps every JS-running visitor, bots included —
// saw 99 affiliate_click events in November and Plausible 43 in December 1-11.
// So the clicks come from requests that never ran the click handler: hrefs
// replayed with forged browser headers. The handler now adds k=<epoch ms in
// base 36> the moment a reader presses the link; a replayed href has no k.
// The window is wide (two days either side) so a reader with a wrong clock
// still counts; it only stops an old stamped URL from being replayed forever.
export function freshClickStamp(url, now = Date.now()) {
  const raw = url?.searchParams?.get('k') || '';
  if (!/^[0-9a-z]{7,10}$/.test(raw)) return false;
  const t = parseInt(raw, 36);
  return Number.isFinite(t) && Math.abs(now - t) <= 2 * 86400000;
}

async function handleKlookGo(request) {
  const reqUrl = new URL(request.url);
  const to = reqUrl.searchParams.get('to');
  let dest = to && /^https:\/\/(www\.)?klook\.com\//.test(to) ? to : 'https://www.klook.com/';
  // Our /zh/ pages are Simplified, so their Klook links say zh-CN. A reader in
  // Taiwan or Hong Kong gets Klook's Traditional store instead — its biggest
  // markets after mainland China (funnel audit 10-05: 63 TW/HK visits a
  // month). Same path, verified: /zh-TW/destination/c13-seoul/ is served in
  // Traditional Chinese. Mainland readers are untouched.
  // request.cf.country is set by Cloudflare itself; the header is the fallback.
  const ctry = request.cf?.country || request.headers.get('cf-ipcountry') || '';
  const trad = ctry === 'TW' ? 'zh-TW' : ctry === 'HK' || ctry === 'MO' ? 'zh-HK' : '';
  if (trad) dest = dest.replace(/^(https:\/\/(?:www\.)?klook\.com)\/zh-CN\//, `$1/${trad}/`);
  const subId = joinSubId(explicitSubId(reqUrl), subIdFromReferer(request.headers.get('referer')));
  const fallback = `https://affiliate.klook.com/redirect?aid=api%7C13694%7C-754088%7Cpid%7C754088&k_site=${encodeURIComponent(dest)}`;
  // Not a reader: straight to Klook, no affiliate redirect, no click minted.
  if (!isReaderClick(request)) return Response.redirect(dest, 302);
  if (!freshClickStamp(reqUrl)) return Response.redirect(dest, 302);
  try {
    // The SubID rides on the request that MINTS the token — that fetch is the
    // click Travelpayouts records, so this is the only point where it can be
    // attached. It does not come back in the Location header, which is why an
    // earlier check concluded (wrongly) that the short link discards it; the
    // documented behaviour is that it is stored server-side, and it shows up
    // under Reports → Performance rather than in the redirect.
    const shortLink = subId ? `${TP_KLOOK_SHORTLINK}?sub_id=${subId}` : TP_KLOOK_SHORTLINK;
    const res = await fetch(shortLink, { redirect: 'manual', headers: { 'User-Agent': relayUserAgent(request) } });
    const loc = res.headers.get('location') || '';
    const aid = new URL(loc).searchParams.get('aid');
    // A token-bearing aid looks like api|13694|<hex>-754088|pid|754088. An empty
    // middle segment means we gained nothing — take the fallback rather than
    // dress it up as tracked.
    if (!aid || !/\|13694\|[0-9a-f]{8,}-/.test(aid)) return Response.redirect(fallback, 302);
    return Response.redirect(
      `https://affiliate.klook.com/redirect?aid=${encodeURIComponent(aid)}&k_site=${encodeURIComponent(dest)}`, 302);
  } catch {
    return Response.redirect(fallback, 302);
  }
}

// ── quarantine table ─────────────────────────────────────────
// dist/quarantine-redirects.json, { slug: regionSlug | '' }. Read on each
// rescue, not cached in the isolate: Cloudflare may keep an isolate across an
// assets-only deploy, and a cached table would then miss newly held posts
// (Codex, 10-05). It is one static-asset read, and only on would-be 404s of a
// post URL. A missing or broken table means "no rescue", never an error page.
//
// This path relies on requests with no matching asset reaching the worker,
// which holds for compatibility_date 2025-01-01 (wrangler.jsonc). Moving it
// past 2025-04-01 changes navigation routing: re-check this rescue then.
async function quarantineTarget(env, request, slug) {
  try {
    const r = await env.ASSETS.fetch(new Request(new URL('/quarantine-redirects.json', request.url)));
    if (!r.ok) return null;
    const table = await r.json();
    return Object.prototype.hasOwnProperty.call(table, slug) ? String(table[slug] ?? '') : null;
  } catch {
    return null;
  }
}

// The list pages of a city. The last part is the keys of ROUNDUPS in
// src/lib/roundups.mjs; quarantine.test.mjs fails when the two differ.
const LIST_PAGE = /^(\/(?:ko|ja|es|zh))?\/regions\/([^/]+)\/(?:things-to-do|best-restaurants|cafes|hidden-gems)\/?$/;

// ── router ───────────────────────────────────────────────────
export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    try {
      // Both spellings: the build's trailing-slash pass rewrites every in-page
      // href, so what actually ships is /go/klook/?to=… — matching only the
      // slashless form would have sent all 8,706 affiliate links to the 404
      // handler (caught in the build, 2026-08-06).
      // Self-hosted OG share images, mirrored to R2 by mirror-og-images.mjs.
      // The binding is optional: until R2 is enabled and the bucket bound in
      // wrangler.jsonc, env.OG_IMAGES is undefined and nothing links here
      // (BaseLayout only emits /og/ URLs for mirrored heroes).
      if (pathname.startsWith('/og/') && env.OG_IMAGES) {
        // The nearest edge keeps a copy: a hero read from R2 took 0.42-0.58 s to
        // its first byte against 0.19-0.23 s for /wall/ (2026-12-22). The names
        // are content hashes, except social/*, which is not kept.
        const edge = request.method === 'GET' && !pathname.startsWith('/og/social/') ? globalThis.caches?.default : null;
        const key = edge ? new Request(new URL(pathname, request.url)) : null;
        const kept = edge ? await edge.match(key).catch(() => null) : null;
        if (kept) return kept;
        const obj = await env.OG_IMAGES.get(pathname.slice(4));
        if (!obj) return new Response('not found', { status: 404 });
        // By extension, not a constant: the bucket now also carries the daily
        // social-card JPEGs (social/*.jpg, 2026-08-27), and Meta's fetcher is
        // told "JPEG only" — serving JPEG bytes labeled image/webp is exactly
        // the kind of mismatch it rejects.
        const image = new Response(obj.body, {
          headers: {
            'content-type': /\.jpe?g$/i.test(pathname) ? 'image/jpeg' : /\.png$/i.test(pathname) ? 'image/png' : 'image/webp',
            'cache-control': 'public, max-age=31536000, immutable',
          },
        });
        if (edge && ctx?.waitUntil) ctx.waitUntil(edge.put(key, image.clone()).catch(() => {}));
        return image;
      }
      if (pathname === '/go/klook' || pathname === '/go/klook/') return await handleKlookGo(request);
      if (pathname === '/preferences' || pathname === '/preferences/') return await handlePreferences(request, env);
      if (pathname === '/tg' && request.method === 'POST') return await handleTelegram(request, env);
      if (pathname === '/api/subscribe' && request.method === 'POST') return await handleSubscribe(request, env);
    } catch (e) {
      // Logged, not echoed: e.message can carry an upstream API's response body.
      console.error(`worker: ${pathname} failed — ${String(e?.message || e).slice(0, 300)}`);
      return new Response('Something went wrong. Please try again later.', { status: 500 });
    }
    // Anything else (incl. the site's own 404 page) — serve static assets.
    let res = await env.ASSETS.fetch(request);
    // A MISSING hashed asset still got /_astro/*'s "max-age=31536000,
    // immutable" from _headers, so a stylesheet requested by a page from the
    // previous deploy was cached as a 404 for a year (2026-10-05 audit).
    if (res.status === 404 && pathname.startsWith('/_astro/')) {
      res = new Response(res.body, res);
      res.headers.set('Cache-Control', 'no-store');
    }
    // Slash-less URLs of REDIRECTED posts 404ed: the assets layer auto-corrects
    // trailing slashes only for pages that exist, and _redirects entries match
    // exact paths — so /posts/<retired-slug> (no slash) fell straight to 404
    // while /posts/<retired-slug>/ 301ed properly (live-render audit,
    // 2026-08-03). On a would-be 404 with no slash and no file extension, send
    // the browser to the slashed path once; its next request hits _redirects.
    // The slashed variant of a truly-missing page still 404s normally, so no
    // loop is possible.
    if (res.status === 404 && (request.method === 'GET' || request.method === 'HEAD')) {
      const url = new URL(request.url);
      // A quarantined post: back to its region hub with a 302 (the build's
      // quarantineRedirectMap; it was five _redirects lines a post until those
      // passed Cloudflare's 2,000-rule cap, 2026-10-05). Slashless or not, GET
      // or HEAD (link checkers ask with HEAD), query string kept — the static
      // rule did both (Codex, 10-05).
      const held = /^(\/(?:ko|ja|es|zh))?\/posts\/([^/]+)\/?$/.exec(url.pathname);
      if (held) {
        const to = await quarantineTarget(env, request, held[2]);
        if (to !== null) {
          const p = held[1] || '';
          const dest = new URL(to ? `${p}/regions/${to}/` : `${p}/`, url);
          dest.search = url.search;
          return Response.redirect(dest.toString(), 302);
        }
      }
      // A city's list page ("cafés in Mumbai") is built only while the city has
      // four guides for it (src/lib/roundups.mjs MIN_ITEMS). One held guide can
      // take the list away in five languages, and one released guide brings it
      // back (Mumbai and Taipei, 2026-12-28) — so 302 to the city, if it has a page.
      const list = LIST_PAGE.exec(url.pathname);
      if (list) {
        const hub = new URL(`${list[1] || ''}/regions/${list[2]}/`, url);
        const there = await env.ASSETS.fetch(new Request(hub.toString())).catch(() => null);
        if (there?.status === 200) {
          hub.search = url.search;
          return Response.redirect(hub.toString(), 302);
        }
      }
      // HEAD as well: a link checker should see what a browser gets, and a retired
      // twin's slashless URL reaches its rule only through this hop (11-09).
      if (!url.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(url.pathname)) {
        url.pathname += '/';
        return Response.redirect(url.toString(), 301);
      }
    }
    return res;
  },
};
