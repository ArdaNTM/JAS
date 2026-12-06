import { DRAFT_TIME_ZONES } from "../automation/localScheduleDraft.ts";
import { findLocalCalendarOverlaps, type CalendarPreviewEvent } from "./localCalendarPreview.ts";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const MAX_VISIBLE_EVENTS = 30;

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

function dateFormatter(zone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit",
  });
}

export function localCalendarDayBounds(date: string, zone: string) {
  if (!DRAFT_TIME_ZONES.some(candidate => candidate === zone) || !/^(?:20[0-9][0-9])-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Geçerli bir tarih ve saat dilimi seç.");
  }
  const midnight = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) {
    throw new Error("Geçerli bir tarih seç.");
  }
  const formatter = dateFormatter(zone);
  const tomorrow = new Date(midnight + DAY_MS).toISOString().slice(0, 10);
  return { begin: dayBoundary(date, formatter), finish: dayBoundary(tomorrow, formatter) };
}

export function localDayBriefing(events: readonly CalendarPreviewEvent[], now: number, zone: string) {
  if (!DRAFT_TIME_ZONES.some(candidate => candidate === zone)
      || !Number.isFinite(now) || now < Date.UTC(2000, 0, 1) || now >= Date.UTC(2099, 0, 1)
      || events.length > 200) {
    throw new Error("Günlük özet için geçerli saat ve saat dilimi gerekiyor.");
  }
  const date = dayKey(dateFormatter(zone), now);
  const { begin, finish } = localCalendarDayBounds(date, zone);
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
  return {
    zone, date, allDayCount: allDay.length, timedCount: timed.length,
    dayStart: utc(begin), dayEnd: utc(finish),
    allDay: allDay.slice(0, MAX_VISIBLE_EVENTS),
    timed: timed.slice(0, MAX_VISIBLE_EVENTS),
    conflicts,
  };
}
