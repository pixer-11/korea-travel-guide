// What gov.uk's travel-advice pages say about a WHOLE place, and how that changes our list.
import { readFileSync } from 'node:fs';
import { warnedCountries } from '../../src/lib/travel-alert.mjs';

const SLUG = { 'United States': 'usa', Macau: 'macao', 'United Kingdom': '' };

/** gov.uk's own address for the place; '' where it has none (the UK does not advise on itself). */
export const adviceSlug = (name) => SLUG[name] ?? String(name).toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

const LEVEL = {
  avoid_all_travel_to_whole_country: 'all',
  avoid_all_but_essential_travel_to_whole_country: 'all-but-essential',
};

/**
 * One content-API answer → its whole-place level (or null) and the day the advice was
 * last reviewed. Throws on anything that is not a travel-advice page: an error page read
 * as "no warning" would lift a warning nobody lifted.
 */
export function readAdvice(json) {
  const d = json?.details;
  if (json?.document_type !== 'travel_advice' || !Array.isArray(d?.alert_status)) throw new Error('not a travel-advice page');
  const asOf = String(d.reviewed_at ?? d.updated_at ?? json.public_updated_at ?? '').slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(asOf)) throw new Error('no review date');
  const level = d.alert_status.includes('avoid_all_travel_to_whole_country') ? 'all'
    : d.alert_status.map((s) => LEVEL[s]).find(Boolean) ?? null;
  return { level, asOf, source: `https://www.gov.uk${json.base_path}` };
}

/**
 * @param {Record<string, {level: string, asOf: string, source: string}>} before
 * @param {Map<string, {level: string|null, asOf: string, source: string}>} answers
 */
export function mergeAlerts(before = {}, answers = new Map()) {
  const alerts = {};
  const started = [];
  const ended = [];
  for (const name of [...new Set([...Object.keys(before), ...answers.keys()])].sort()) {
    const was = before[name];
    const now = answers.get(name);
    if (!now) { if (was) alerts[name] = was; continue; }
    if (now.level) {
      alerts[name] = { level: now.level, asOf: now.asOf, source: now.source };
      if (was?.level !== now.level) started.push(name);
    } else if (was) ended.push(name);
  }
  return { alerts, started, ended, changed: JSON.stringify(alerts) !== JSON.stringify(Object.fromEntries(Object.entries(before).sort(([a], [b]) => (a < b ? -1 : 1)))) };
}

/**
 * Names under a whole-place warning, for the jobs that recommend somewhere on their own:
 * social cards, pins, the newsletter. An unreadable list holds nothing back.
 * @param {string | URL} file
 */
export function warnedPlaces(file = new URL('../../data/travel-alerts.json', import.meta.url)) {
  try { return warnedCountries(JSON.parse(readFileSync(file, 'utf8'))); } catch { return new Set(); }
}

/** The place's Korean name for the owner's Telegram line; the English one when we have none. */
export function toKoreanPlace(name) {
  return JSON.parse(readFileSync('src/i18n/places.json', 'utf8'))[name]?.ko || name;
}
