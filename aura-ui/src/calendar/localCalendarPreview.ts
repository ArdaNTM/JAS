export const CALENDAR_BYTE_LIMIT = 256 * 1024;
const MAX_LINES = 10_000, MAX_LINE = 4096, MAX_EVENTS = 200, MAX_DEPTH = 6;
const invalid = () => new Error("Geçerli bir UTF-8 iCalendar 2.0 dosyası seç.");
const tooLarge = () => new Error("Takvim dosyası önizleme sınırlarını aşıyor.");
export type CalendarPreviewEvent = { line: number; title: string; start: string; end: string; allDay: boolean };
type EventDraft = { line: number; fields: Map<string, { key: string; value: string }>; unsupported: boolean };
const relevant = new Set(["UID", "SUMMARY", "DTSTART", "DTEND"]);
const unsupported = new Set(["RRULE", "RDATE", "EXRULE", "EXDATE", "RECURRENCE-ID", "DURATION", "STATUS"]);

export function canPreviewCalendar(name: string, size: number) {
  return /\.ics$/i.test(name) && size > 0 && size <= CALENDAR_BYTE_LIMIT;
}

function readDate(key: string, name: string, value: string) {
  const allDay = key === name + ";VALUE=DATE";
  if (!allDay && key !== name && key !== name + ";VALUE=DATE-TIME") return null;
  const m = (allDay ? /^(\d{4})(\d{2})(\d{2})$/ : /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/).exec(value);
  if (!m || m[1] === "0000") return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  const iso = `${day}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}.000Z`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== iso) return null;
  return { allDay, ms, label: allDay ? day : iso.replace(".000Z", "Z") };
}

function eventFrom(draft: EventDraft) {
  const uid = draft.fields.get("UID")?.value;
  const titleField = draft.fields.get("SUMMARY")?.value;
  const from = draft.fields.get("DTSTART"), to = draft.fields.get("DTEND");
  if (draft.unsupported || !uid || uid.length > 256 || !titleField || !from || !to) return null;
  const title = titleField.replace(/\\([nN,;\\])/g, (_, ch: string) => /[nN]/.test(ch) ? " " : ch).trim();
  const start = readDate(from.key, "DTSTART", from.value);
  const end = readDate(to.key, "DTEND", to.value);
  if (!title || title.length > 250 || !start || !end || start.allDay !== end.allDay
      || end.ms <= start.ms || end.ms - start.ms > 366 * 86_400_000) return null;
  return { line: draft.line, title, start: start.label, end: end.label, allDay: start.allDay };
}

function parseLocalCalendar(bytes: Uint8Array): { entries: [string, CalendarPreviewEvent][]; skipped: number } {
  if (!bytes.length) throw invalid();
  if (bytes.length > CALENDAR_BYTE_LIMIT) throw tooLarge();
  let raw: string;
  try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw invalid(); }
  if (/[^\P{Cc}\t\r\n]/u.test(raw) || /\r(?!\n)/.test(raw)) throw invalid();
  const physical = raw.replace(/\r\n/g, "\n").split("\n");
  if (physical.at(-1) === "") physical.pop();
  if (physical.length > MAX_LINES) throw tooLarge();
  const lines: { value: string; line: number }[] = [];
  physical.forEach((value, index) => {
    if (/^[ \t]/.test(value)) {
      if (!lines.length) throw invalid();
      lines[lines.length - 1].value += value.slice(1);
    } else {
      if (!value) throw invalid();
      lines.push({ value, line: index + 1 });
    }
    if (lines[lines.length - 1].value.length > MAX_LINE) throw tooLarge();
  });
  if (lines[0]?.value.toUpperCase() !== "BEGIN:VCALENDAR" || lines.at(-1)?.value.toUpperCase() !== "END:VCALENDAR") throw invalid();

  const components: string[] = [];
  const records = new Map<string, CalendarPreviewEvent | null>();
  let version = false, current: EventDraft | null = null, total = 0;
  let cancelledCalendar = false;
  for (const { value, line } of lines.slice(1, -1)) {
    const boundary = /^(BEGIN|END):([A-Z0-9-]+)$/i.exec(value);
    if (boundary) {
      const component = boundary[2].toUpperCase();
      if (component === "VCALENDAR") throw invalid();
      if (boundary[1].toUpperCase() === "BEGIN") {
        if (components.length >= MAX_DEPTH) throw tooLarge();
        if (component === "VEVENT") {
          if (components.length) throw invalid();
          if (++total > MAX_EVENTS) throw tooLarge();
          current = { line, fields: new Map(), unsupported: false };
        }
        components.push(component);
      } else {
        if (components.pop() !== component) throw invalid();
        if (component === "VEVENT" && current) {
          const event = eventFrom(current);
          const uid = current.fields.get("UID")?.value;
          if (uid) records.set(uid, records.has(uid) ? null : event);
          current = null;
        }
      }
      continue;
    }
    const colon = value.indexOf(":");
    if (colon < 1) throw invalid();
    const key = value.slice(0, colon).toUpperCase(), name = key.split(";")[0];
    const field = value.slice(colon + 1);
    if (!components.length && name === "VERSION") {
      if (version || key !== "VERSION" || field !== "2.0") throw invalid();
      version = true;
    } else if (!components.length && name === "METHOD" && field.toUpperCase() === "CANCEL") {
      cancelledCalendar = true;
    } else if (current && components.length === 1) {
      if (unsupported.has(name) && (name !== "STATUS" || field.toUpperCase() === "CANCELLED")) current.unsupported = true;
      if (relevant.has(name)) {
        if (current.fields.has(name)) current.unsupported = true;
        else current.fields.set(name, { key, value: field });
      }
    }
  }
  if (!version || components.length || cancelledCalendar) throw invalid();
  const entries = [...records.entries()].filter((entry): entry is [string, CalendarPreviewEvent] => entry[1] !== null)
    .sort(([, a], [, b]) => a.start.localeCompare(b.start) || a.line - b.line);
  return { entries, skipped: total - entries.length };
}

export function previewLocalCalendar(bytes: Uint8Array): { events: CalendarPreviewEvent[]; skipped: number } {
  const { entries, skipped } = parseLocalCalendar(bytes);
  return { events: entries.map(([, event]) => event), skipped };
}

export const CALENDAR_OVERLAP_LIMIT = 30;
type CalendarOverlap = {
  first: CalendarPreviewEvent; second: CalendarPreviewEvent; start: string; end: string;
};

/** Compare only normalized UTC ranges from the selected local preview. */
export function findLocalCalendarOverlaps(events: readonly CalendarPreviewEvent[]) {
  if (events.length > MAX_EVENTS) throw tooLarge();
  const timed = events.filter(event => !event.allDay)
    .sort((a, b) => a.start.localeCompare(b.start) || a.line - b.line);
  const pairs: CalendarOverlap[] = [];
  let total = 0;
  for (let i = 0; i < timed.length; i++) {
    const first = timed[i];
    for (let j = i + 1; j < timed.length; j++) {
      const second = timed[j];
      // Adjacent events do not overlap; date-only entries have no UTC interval.
      if (second.start >= first.end) break;
      total++;
      if (pairs.length < CALENDAR_OVERLAP_LIMIT) {
        pairs.push({
          first, second, start: second.start, end: first.end < second.end ? first.end : second.end,
        });
      }
    }
  }
  return { pairs, total, excludedAllDay: events.length - timed.length };
}

/** Compare two deliberately chosen local files without exposing internal event identifiers. */
export function compareLocalCalendarFiles(firstBytes: Uint8Array, secondBytes: Uint8Array) {
  function readSlot(bytes: Uint8Array, slot: number) {
    try { return parseLocalCalendar(bytes); }
    catch (error) {
      const message = error instanceof Error ? error.message : "Takvim okunamadı.";
      throw new Error(`Dosya ${slot}: ${message}`);
    }
  }
  const first = readSlot(firstBytes, 1), second = readSlot(secondBytes, 2);
  const a = first.entries.filter(([, event]) => !event.allDay);
  const b = second.entries.filter(([, event]) => !event.allDay);
  const secondByUid = new Map(b);
  const matchingTimes = new Set<string>();
  let differingTimes = 0;
  for (const [uid, event] of a) {
    const other = secondByUid.get(uid);
    if (!other) continue;
    if (event.start === other.start && event.end === other.end) matchingTimes.add(uid);
    else differingTimes++;
  }
  const pairs: CalendarOverlap[] = [];
  let total = 0;
  for (const [aUid, firstEvent] of a) {
    for (const [bUid, secondEvent] of b) {
      // Only normalized UTC intervals reach this code. Endpoints are exclusive.
      if (secondEvent.start >= firstEvent.end) break;
      if (secondEvent.end <= firstEvent.start || aUid === bUid) continue;
      // If both appointments have identical copies in both files, count the mirrored pair once.
      if (matchingTimes.has(aUid) && matchingTimes.has(bUid) && aUid > bUid) continue;
      total++;
      if (pairs.length < CALENDAR_OVERLAP_LIMIT) {
        pairs.push({
          first: firstEvent, second: secondEvent,
          start: firstEvent.start > secondEvent.start ? firstEvent.start : secondEvent.start,
          end: firstEvent.end < secondEvent.end ? firstEvent.end : secondEvent.end,
        });
      }
    }
  }
  return {
    pairs, total, matchingTimes: matchingTimes.size, differingTimes,
    timed: [a.length, b.length] as const,
    excludedAllDay: [first.entries.length - a.length, second.entries.length - b.length] as const,
    skipped: [first.skipped, second.skipped] as const,
  };
}
