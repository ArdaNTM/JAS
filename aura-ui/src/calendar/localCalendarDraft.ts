import type { CalendarPreviewEvent } from "./localCalendarPreview";

export type LocalCalendarDraft = { title: string; start: string; end: string; allDay: boolean };
const ENCODER = new TextEncoder();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function copyCalendarEvent(event: CalendarPreviewEvent): LocalCalendarDraft {
  return { title: event.title, start: event.start.replace(/Z$/, ""), end: event.end.replace(/Z$/, ""), allDay: event.allDay };
}

function checkedDate(value: string, allDay: boolean) {
  if (!(allDay ? DAY : TIME).test(value) || value.startsWith("0000")) throw new Error("Geçerli bir tarih gir.");
  const iso = allDay ? value + "T00:00:00.000Z" : value + (value.length === 16 ? ":00" : "") + ".000Z";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== iso) throw new Error("Geçerli bir tarih gir.");
  return { ms, iso, label: allDay ? value : iso.replace(".000Z", "Z") };
}

export function previewCalendarDraft(draft: LocalCalendarDraft) {
  const title = draft.title.trim();
  if (!title || title.length > 250 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(draft.title)) {
    throw new Error("Tek satırda en fazla 250 karakterlik bir başlık gir.");
  }
  const start = checkedDate(draft.start, draft.allDay);
  const end = checkedDate(draft.end, draft.allDay);
  if (end.ms <= start.ms || end.ms - start.ms > 366 * 86_400_000) {
    throw new Error("Bitiş başlangıçtan sonra, süre en fazla 366 gün olmalı.");
  }
  return { title, start: start.label, end: end.label, allDay: draft.allDay };
}

/** RFC 5545 content line folding: count octets, not UTF-16 code units. */
function fold(line: string) {
  let output = "", count = 0;
  for (const point of line) {
    const length = ENCODER.encode(point).length;
    if (count + length > 75) { output += "\r\n "; count = 1; }
    output += point;
    count += length;
  }
  return output;
}

const basic = (value: string) => value.replace(/[-:]/g, "");

export function exportCalendarDraft(draft: LocalCalendarDraft, uid: string, now: number): string {
  const event = previewCalendarDraft(draft);
  if (!UUID.test(uid) || !Number.isFinite(now)) throw new Error("Takvim kopyası oluşturulamadı.");
  const timestamp = new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z");
  if (timestamp.length !== 20 || timestamp.startsWith("0000")) throw new Error("Takvim tarihi geçersiz.");
  const suffix = event.allDay ? ";VALUE=DATE" : "";
  const summary = event.title.replace(/[\\,;]/g, char => "\\" + char);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//AURA//Local calendar copy//TR",
    "BEGIN:VEVENT", "UID:" + uid + "@aura.local", "DTSTAMP:" + basic(timestamp),
    "DTSTART" + suffix + ":" + basic(event.start), "DTEND" + suffix + ":" + basic(event.end),
    "SUMMARY:" + summary, "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}
