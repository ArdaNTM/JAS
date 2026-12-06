import { localCalendarDayBounds } from "./localDayBriefing.ts";
import type { previewLocalCalendar } from "./localCalendarPreview.ts";

const MINUTE = 60_000;
const LIMIT = 30;

export function localCalendarGaps(
  preview: ReturnType<typeof previewLocalCalendar>, date: string, zone: string, minimumMinutes: number,
) {
  const { begin, finish } = localCalendarDayBounds(date, zone);
  if (!Number.isInteger(minimumMinutes) || minimumMinutes < 15 || minimumMinutes > 240) {
    throw new Error("En kısa aralığı 15 ile 240 dakika arasında seç.");
  }

  type Gap = { start: string; end: string; minutes: number };
  const gaps: Gap[] = [];
  let total = 0;
  let status: "skipped" | "allDay" | "freeBusy" | "checked" = "checked";
  if (preview.skipped) status = "skipped";
  else if (preview.hasFreeBusy) status = "freeBusy";
  else if (preview.events.some(event => event.allDay && event.start <= date && date < event.end)) status = "allDay";
  else {
    const busy = preview.events.filter(event => !event.allDay).map(event => ({
      start: Math.max(begin, Date.parse(event.start)),
      end: Math.min(finish, Date.parse(event.end)),
    })).filter(event => event.start < event.end).sort((a, b) => a.start - b.start);
    let cursor = begin;
    function addGap(end: number) {
      // Only show whole minutes inside an actual gap; do not round into busy time.
      const first = Math.ceil(cursor / MINUTE) * MINUTE;
      const last = Math.floor(end / MINUTE) * MINUTE;
      const minutes = (last - first) / MINUTE;
      if (minutes < minimumMinutes) return;
      total++;
      if (gaps.length < LIMIT) gaps.push({
        start: new Date(first).toISOString(), end: new Date(last).toISOString(), minutes,
      });
    }
    for (const event of busy) {
      if (event.start > cursor) addGap(event.start);
      cursor = Math.max(cursor, event.end);
    }
    if (cursor < finish) addGap(finish);
  }
  return { status, gaps, total, date, zone, minimumMinutes, dayEnd: new Date(finish).toISOString() };
}
