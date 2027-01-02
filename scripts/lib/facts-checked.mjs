// Guides whose facts were read against official pages, one by one.
//
// The weekly editor pass (full-content-audit.mjs) asks a model which prices,
// hours and menu items look invented, and repair-prose.mjs deletes them. The
// model sees the post's own record and nothing else, so the last admission a
// castle prints on its site looks exactly as invented as one a writer made up.
// Before 2026-12-24 that was mostly right. Then some hundred and forty guides
// were corrected from official pages in two days, and the next weekly pass
// would have taken those very facts out again.
//
// data/facts-checked.json: slug → the day (YYYY-MM-DD) it was checked. Written by
// scripts/mark-facts-checked.mjs. A mark lasts a year: hours and rules move.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const FACTS_CHECKED_PATH = fileURLToPath(new URL('../../data/facts-checked.json', import.meta.url));
export const LASTS_DAYS = 365;

/** Throws when the file is there and cannot be read: an empty list would let the
 *  repair loose on every guide in it, and the next mark would write over it. */
export function loadFactsChecked(path = FACTS_CHECKED_PATH) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  const store = JSON.parse(text);
  if (!store || typeof store !== 'object' || Array.isArray(store)) throw new Error(`${path} is not a list of guides`);
  return store;
}

// A guide can be right about its doors and still hold one sentence nobody could prove.
// It gets no mark above, so the hours audit went on reporting sentences that had been
// written from the venue's own page ("the camel market inside keeps 6am to 7pm"), and
// after three days the ledger sent the owner a reminder about them (2027-01-03).
// data/hours-checked.json speaks for the opening hours only (--hours).
export const HOURS_CHECKED_PATH = fileURLToPath(new URL('../../data/hours-checked.json', import.meta.url));

/** Have this guide's opening-hours sentences been read against an official page? */
export const hoursRead = (facts, hours, slug, now = Date.now()) => factsChecked(facts, slug, now) || factsChecked(hours, slug, now);

/** Is this guide's mark still good? */
export function factsChecked(store, slug, now = Date.now()) {
  const age = (now - Date.parse(store?.[slug] ?? '')) / 864e5;
  return age >= -1 && age <= LASTS_DAYS;
}

/**
 * The findings that still count. Only "invented" ones fall away: broken
 * Markdown or a banned phrase is a defect whoever checked the facts.
 * @template {{type?: string}} T
 * @param {T[] | undefined} findings
 * @returns {T[]}
 */
export function withoutCheckedFacts(findings, store, slug, now = Date.now()) {
  const list = findings ?? [];
  return factsChecked(store, slug, now) ? list.filter((f) => f?.type !== 'invented-specifics') : list;
}
