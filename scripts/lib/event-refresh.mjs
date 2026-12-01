// The next edition of a yearly event, written into the guide it already has
// (2026-12-01).
//
// Discovery skipped any candidate whose slug existed. For a yearly event the
// slug is the same every year ("dubai-emirates-dubai-7s-rugby-sevens"), so the
// day the 2027 edition was announced and found, it was dropped as "already
// covered" — while the page it pointed at described 2026 in the past tense.
// Each yearly event was covered exactly once. Those guides are the best earners
// on the site when they are written 2-8 weeks ahead (Bing, 12-01: 2.28 clicks a
// guide), and the URL is already indexed, so the new edition is seen without
// the ~16 days a new page waits.
//
// A guide is refreshed only when it is a RECURRING event, live (not a draft),
// its edition is over, and the candidate — already verified one by one
// (lib/event-verify) — starts after that edition ended. Photos, organiser and
// ticket page stay; dates, text and the "updated" stamp change.
import { isRecurringEvent } from '../../src/lib/eventRecurrence.mjs';
import { DELETE } from './frontmatter-edit.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : ISO.test(String(v ?? '').slice(0, 10)) ? String(v).slice(0, 10) : '');

/** { end, start, title } for a guide that may take its next edition, else null. */
export function refreshableEntry(data, today = new Date().toISOString().slice(0, 10)) {
  if (!data || data.category !== 'event' || data.draft === true) return null;
  const start = iso(data.eventStartDate);
  const end = iso(data.eventEndDate) || start;
  if (!end || end >= today) return null;
  if (!isRecurringEvent({ ...data, title: data.title })) return null;
  return { start, end, title: String(data.title || '') };
}

/** Does this verified candidate describe a LATER edition than the guide's? */
export const isNextEdition = (prior, item) => !!prior && ISO.test(String(item?.startDate ?? '')) && item.startDate > prior.end;

/** The guide's title with the old edition's year swapped for the new one's, when it names one. */
export function nextEditionTitle(title, oldStart, newStart) {
  const a = String(oldStart || '').slice(0, 4), b = String(newStart || '').slice(0, 4);
  if (!/^\d{4}$/.test(a) || !/^\d{4}$/.test(b) || a === b) return title;
  return String(title).replace(new RegExp(`\\b${a}\\b`, 'g'), b);
}

/** The frontmatter changes a refresh writes. Everything not named here stays as it was. */
// Ticket page, organiser and performer come from THIS edition's verified
// search or not at all: last year's "osaka-marathon.com/2026/en/" on the 2027
// guide is a wrong link in the ticket button and in the Event schema (review,
// 12-01). Absent from the search = removed, the same as a new guide that the
// search could not answer for.
export function refreshChanges({ item, title, quickAnswer, faq, description, today, offer = null, organizer = null, performer = null }) {
  return {
    title,
    eventStartDate: item.startDate,
    eventEndDate: ISO.test(String(item.endDate ?? '')) && item.endDate >= item.startDate ? item.endDate : item.startDate,
    ...(typeof item.venue === 'string' && item.venue.trim().length >= 3 && { eventVenue: item.venue.trim().slice(0, 120) }),
    ...(description && { description }),
    quickAnswer,
    faq,
    updatedDate: today,
    eventOffers: offer ?? DELETE,
    eventOrganizer: organizer ?? DELETE,
    eventPerformer: performer ?? DELETE,
    eventFactsAsked: true,
  };
}
