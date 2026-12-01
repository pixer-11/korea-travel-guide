// The JSON list inside a search reply (2026-12-01).
//
// Discovery used to take "from the first [ to the last ]". A reply with any
// other bracket around the list — a citation "[1]" after it, a "[Source]"
// before it — made that slice invalid JSON, the search was paid again "with
// more room" (the replies had ended normally; room was never the problem),
// and twice in a row meant the whole country was skipped: 33 retries in
// November, and Hong Kong and Mexico lost a run each.
//
// Here every "[" that opens a list of objects is tried, with the matching "]"
// found by walking the text and skipping strings, and the first that parses
// (as-is, or with trailing commas removed) wins. "[]" still means "nothing".

function closingBracket(s, at) {
  let depth = 0, inStr = false;
  for (let i = at; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') { depth--; if (depth === 0) return ch === ']' ? i : -1; }
  }
  return -1;
}

function closingBrace(s, at) {
  let depth = 0, inStr = false;
  for (let i = at; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') { depth--; if (depth === 0) return ch === '}' ? i : -1; }
  }
  return -1;
}

const tryParse = (s) => {
  for (const t of [s, s.replace(/,\s*([\]}])/g, '$1')]) {
    try { const v = JSON.parse(t); if (Array.isArray(v)) return v; } catch {}
  }
  return null;
};

// An echo of the format example ([{"name":"..."}]) is not a list of events.
const isTemplate = (o) => Object.values(o).some((v) => typeof v === 'string' && /^\.\.\.$|^YYYY-MM-DD/.test(v.trim()));

/**
 * The first JSON array of real objects in `text`; [] only when the reply holds
 * an empty list and no non-empty one ("would be []" in prose before the real
 * list must not win — review, 12-01); else null.
 */
export function listInText(text) {
  const s = String(text ?? '').replace(/```(?:json)?/gi, '');
  let empty = null;
  for (let i = s.indexOf('['); i >= 0; i = s.indexOf('[', i + 1)) {
    const next = s.slice(i + 1).trimStart()[0];
    if (next !== '{' && next !== ']') continue;
    const end = closingBracket(s, i);
    if (end < 0) continue;
    const arr = tryParse(s.slice(i, end + 1));
    if (!arr || !arr.every((x) => x && typeof x === 'object' && !Array.isArray(x))) continue;
    if (!arr.length) { empty ??= arr; continue; }
    if (arr.every(isTemplate)) continue;
    return arr;
  }
  return empty;
}

/** The first JSON object in `text` that has `key` (strings skipped while matching braces), else null. */
export function objectInText(text, key) {
  const s = String(text ?? '').replace(/```(?:json)?/gi, '');
  for (let i = s.indexOf('{'); i >= 0; i = s.indexOf('{', i + 1)) {
    const end = closingBrace(s, i);
    if (end < 0) continue;
    for (const t of [s.slice(i, end + 1), s.slice(i, end + 1).replace(/,\s*([\]}])/g, '$1')]) {
      try { const o = JSON.parse(t); if (o && typeof o === 'object' && !Array.isArray(o) && key in o) return o; } catch {}
    }
  }
  return null;
}
