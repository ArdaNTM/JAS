import { localInstants, localWallClockFormat } from "../automation/localScheduleDraft.ts";
import { localCalendarDayBounds } from "./localDayBriefing.ts";
import type { previewLocalCalendar } from "./localCalendarPreview.ts";

const MINUTE = 60_000;
const LIMIT = 30;

export type CalendarClockWindow = Readonly<{ start: string; end: string }>;

function clockWindowInstants(date: string, zone: string, limits: CalendarClockWindow) {
  const pattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
  if (!pattern.test(limits.start) || !pattern.test(limits.end) || limits.start >= limits.end) {
    throw new Error("Aynı gün içinde başlangıcı bitişten önce olan iki saat gir.");
  }
  const format = localWallClockFormat(zone);
  const resolve = (clock: string) => {
    const choices = localInstants(Date.parse(`${date}T${clock}:00Z`), format);
    if (!choices.length) throw new Error("Saat değişimi nedeniyle seçilen saat bu günde yok. Başka saat seç.");
    if (choices.length !== 1) throw new Error("Saat değişimi nedeniyle seçilen saat iki kez yaşanıyor. Başka saat seç.");
    return choices[0];
  };
  return { begin: resolve(limits.start), finish: resolve(limits.end) };
}

export function localCalendarGaps(
  preview: ReturnType<typeof previewLocalCalendar>, date: string, zone: string, minimumMinutes: number, limits?: CalendarClockWindow,
) {
  const day = localCalendarDayBounds(date, zone);
  const { begin, finish } = limits ? clockWindowInstants(date, zone, limits) : day;
  if (begin < day.begin || finish > day.finish || begin >= finish) throw new Error("Saat aralığı bu tarihin dışında.");
  const clockWindow = limits ? { start: limits.start, end: limits.end } : undefined;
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
  return { status, gaps, total, date, zone, minimumMinutes, dayEnd: new Date(day.finish).toISOString(), clockWindow };
}
