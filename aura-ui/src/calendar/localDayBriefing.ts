import { DRAFT_TIME_ZONES } from "../automation/localScheduleDraft.ts";
import { findLocalCalendarOverlaps, type CalendarPreviewEvent } from "./localCalendarPreview.ts";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const MAX_VISIBLE_EVENTS = 30;
const MAX_VISIBLE_GAPS = 20;
const MIN_VISIBLE_GAP_MS = 30 * MINUTE_MS;

function dayKey(formatter: Intl.DateTimeFormat, at: number) {
  const values = Object.fromEntries(formatter.formatToParts(at).map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function dayBoundary(day: string, formatter: Intl.DateTimeFormat) {
  // For the supported zones, local calendar dates are monotonic across DST
  // even when an hour repeats. Find the first minute of the requested date.
  const midnight = Date.parse(day + "T00:00:00Z");
  let low = (midnight - DAY_MS) / MINUTE_MS;
  let high = (midnight + DAY_MS) / MINUTE_MS;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (dayKey(formatter, mid * MINUTE_MS) < day) low = mid + 1;
    else high = mid;
  }
  return low * MINUTE_MS;
}

const utc = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

function zoneFormatter(zone: string, count: number) {
  if (!DRAFT_TIME_ZONES.some(candidate => candidate === zone) || count > 200) {
    throw new Error("Günlük özet için geçerli saat dilimi gerekiyor.");
  }
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit",
  });
}

export function localDayBriefing(events: readonly CalendarPreviewEvent[], now: number, zone: string) {
  if (!Number.isFinite(now) || now < Date.UTC(2000, 0, 1) || now >= Date.UTC(2099, 0, 1)) {
    throw new Error("Günlük özet için geçerli saat gerekiyor.");
  }
  const formatter = zoneFormatter(zone, events.length);
  return summarizeDay(events, dayKey(formatter, now), zone, formatter);
}

export function localDateBriefing(events: readonly CalendarPreviewEvent[], date: string, zone: string) {
  if (!/^20\d{2}-\d{2}-\d{2}$/u.test(date) || date > "2098-12-31") {
    throw new Error("2000 ile 2098 arasında geçerli bir tarih seç.");
  }
  const midnight = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(midnight) || utc(midnight).slice(0, 10) !== date) {
    throw new Error("Geçerli bir tarih seç.");
  }
  return summarizeDay(events, date, zone, zoneFormatter(zone, events.length));
}

function summarizeDay(events: readonly CalendarPreviewEvent[], date: string, zone: string, formatter: Intl.DateTimeFormat) {
  const tomorrow = new Date(Date.parse(date + "T00:00:00Z") + DAY_MS).toISOString().slice(0, 10);
  const begin = dayBoundary(date, formatter), finish = dayBoundary(tomorrow, formatter);
  const allDay = events.filter(event => event.allDay && event.start <= date && date < event.end)
    .sort((a, b) => a.line - b.line);
  const timed = events.flatMap(event => {
    if (event.allDay) return [];
    const start = Date.parse(event.start), end = Date.parse(event.end);
    if (!(start < finish && end > begin)) return [];
    return [{
      ...event,
      start: utc(Math.max(begin, start)),
      end: utc(Math.min(finish, end)),
      startedEarlier: start < begin,
      endsLater: end > finish,
    }];
  }).sort((a, b) => a.start.localeCompare(b.start) || a.line - b.line);
  const conflicts = findLocalCalendarOverlaps(timed);
  const gaps: { start: string; end: string; durationSeconds: number }[] = [];
  let cursor = begin, occupiedMs = 0;
  function gap(end: number) {
    if (end - cursor >= MIN_VISIBLE_GAP_MS) {
      gaps.push({ start: utc(cursor), end: utc(end), durationSeconds: (end - cursor) / 1000 });
    }
  }
  for (const event of timed) {
    const start = Date.parse(event.start), end = Date.parse(event.end);
    gap(start);
    occupiedMs += Math.max(0, end - Math.max(start, cursor));
    cursor = Math.max(cursor, end);
  }
  gap(finish);
  return {
    zone, date, allDayCount: allDay.length, timedCount: timed.length,
    dayStart: utc(begin), dayEnd: utc(finish),
    allDay: allDay.slice(0, MAX_VISIBLE_EVENTS),
    timed: timed.slice(0, MAX_VISIBLE_EVENTS),
    conflicts, occupiedSeconds: occupiedMs / 1000, gapCount: gaps.length, gaps: gaps.slice(0, MAX_VISIBLE_GAPS),
  };
}
