// Slips that only the finished page shows: one thing with a plural after it
// ("1 guides", "Faltan 1 días"), the same name twice in a row ("e-Visa · e-Visa",
// "Singapore · Singapore"), brackets with nothing in them ("Jumunjin Lighthouse ( )").
// All of them were on the built site on 2026-12-24 under a green CI: every template
// and every data file is right on its own.
//
// Mechanical only, no judgement: see scripts/audit-rendered-pages.mjs.
import { one } from '../../src/i18n/one.mjs';

const CODE = /<(script|style|template|noscript|svg)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi;
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const INLINE = new RegExp(`</?(?:a|strong|em|b|i|span|time|small|mark)\\b${ATTRS}>`, 'gi');
const ANY = new RegExp(`<${ATTRS}>`, 'g');
const ENTITIES = { '&#39;': "'", '&apos;': "'", '&quot;': '"', '&amp;': '&', '&nbsp;': ' ', '&lt;': '<', '&gt;': '>' };

// The number belongs to the name before it: "Formula 1 events in Singapore", "Line 1 stops at…".
const NUMBERED = /\b(?:Formula|Fórmula|Line|Línea|Route|Ruta|Terminal|Exit|Salida|Gate|Puerta|Day|Día|Zone|Zona|Stage|Phase|Part|Platform|Level|Highway|Pier|Hall|Ligue|Serie)\s1 \p{L}+/giu;
// The same inside a sentence, whatever the name: "other District 1 stops.", "TransJakarta
// Corridor 1 stops at Gelora", "most other F1 stops". A label ends there; a sentence goes on.
const IN_A_SENTENCE = /(?:(?!(?:All|The|Only|Just|In|Todos|Todas) )\p{Lu}\p{L}* |(?<!\p{L})\p{Lu})1 (?:stops|places|courses|days)(?= \p{Ll}|[.,;:])/gu;
const TWICE = /(?:^|· )([^·]{2,40}) · \1(?= ·|$)/;
const HOLLOW = /\(\s+\)|（\s*）|\[\s+\]/;

/** [rule, what it says] for every slip in the visible text of `html`. */
export function labelSlips(html, lang) {
  const out = [];
  const src = String(html);
  const body = src.slice(Math.max(0, src.indexOf('<body'))).replace(CODE, '\u0000').replace(INLINE, '').replace(ANY, '\u0000');
  for (const node of body.split('\u0000')) {
    const text = node.replace(/&(?:#39|apos|quot|amp|nbsp|lt|gt);/g, (e) => ENTITIES[e]).replace(/\s+/g, ' ').trim();
    if (text.length < 3) continue;
    const counts = text.replace(NUMBERED, '').replace(IN_A_SENTENCE, '');
    const fixed = one(counts, lang);
    if (fixed !== counts) { let i = 0; while (fixed[i] === counts[i]) i++; out.push(['ONE-PLURAL', counts.slice(Math.max(0, i - 40), i + 12)]); }
    const twice = text.match(TWICE);
    if (twice) out.push(['NAME-TWICE', text.slice(0, 80)]);
    const hollow = text.match(HOLLOW);
    if (hollow) out.push(['HOLLOW-BRACKET', text.slice(Math.max(0, hollow.index - 40), hollow.index + 10)]);
  }
  return out;
}
