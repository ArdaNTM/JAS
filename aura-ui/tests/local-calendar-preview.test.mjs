import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALENDAR_BYTE_LIMIT, canPreviewCalendar, previewLocalCalendar } from "../src/calendar/localCalendarPreview.ts";

const bytes = text => new TextEncoder().encode(text);
const calendar = (...lines) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR", ""].join("\r\n");
const event = (id, fields = [], start = "DTSTART:20261202T090000Z", end = "DTEND:20261202T100000Z") =>
  ["BEGIN:VEVENT", "UID:" + id, "SUMMARY:Plan\\, test", ...fields, start, end, "END:VEVENT"];

test("reads only selected calendar fields, unfolded text, exact lines and all-day exclusive dates", () => {
  const utc = event("utc", [
    "ATTENDEE:mailto:never-import@example.test", "ATTACH:https://example.test/never-fetch",
    "BEGIN:VALARM", "SUMMARY:never display nested text", "TRIGGER:-PT15M", "END:VALARM",
  ]);
  utc.splice(3, 0, "  ve özet");
  const allDay = event("all", [], "DTSTART;VALUE=DATE:20261201", "DTEND;VALUE=DATE:20261202");
  const actual = previewLocalCalendar(bytes(calendar(...utc, ...allDay)));
  assert.deepEqual(actual, { skipped: 0, events: [
    { line: 16, title: "Plan, test", start: "2026-12-01", end: "2026-12-02", allDay: true },
    { line: 3, title: "Plan, test ve özet", start: "2026-12-02T09:00:00Z", end: "2026-12-02T10:00:00Z", allDay: false },
  ] });
  assert.doesNotMatch(JSON.stringify(actual), /example\.test|VALARM|never display/);
});

test("skips recurrence, floating time, named timezones, offsets, cancellations and invalid dates rather than guessing", () => {
  const actual = previewLocalCalendar(bytes(calendar(
    ...event("good"),
    ...event("recur", ["RRULE:FREQ=DAILY"]),
    ...event("floating", [], "DTSTART:20261202T090000"),
    ...event("named", [], "DTSTART;TZID=Europe/Berlin:20261202T090000"),
    ...event("offset", [], "DTSTART:20261202T090000+0100"),
    ...event("cancelled", ["STATUS:CANCELLED"]),
    ...event("bad-date", [], "DTSTART:20260230T090000Z"),
    ...event("bad-range", [], "DTSTART:20261202T100000Z"),
    ...event("bad-clock", [], "DTSTART:20261201T240000Z"),
    ...event("duration", ["DURATION:PT1H"]),
    ...event("dup"), ...event("dup"),
  )));
  assert.equal(actual.events.length, 1);
  assert.equal(actual.skipped, 11);
  assert.throws(() => previewLocalCalendar(bytes(calendar("METHOD:CANCEL", ...event("cancel")))));
});

test("enforces UTF-8, strict envelope, component and size budgets", () => {
  assert.equal(canPreviewCalendar("events.ICS", CALENDAR_BYTE_LIMIT), true);
  assert.equal(canPreviewCalendar("events.ics.exe", 50), false);
  assert.equal(canPreviewCalendar("events.ics", 0), false);
  assert.equal(canPreviewCalendar("events.ics", CALENDAR_BYTE_LIMIT + 1), false);
  for (const bad of [bytes(""), Uint8Array.from([0xc3, 0x28]), new Uint8Array(CALENDAR_BYTE_LIMIT + 1),
    bytes(calendar("BEGIN:VEVENT", "END:VALARM")), bytes(calendar(...event("x"), "VERSION:2.0")),
    bytes(calendar("BEGIN:VCALENDAR", "END:VCALENDAR")),
    bytes(calendar("X-DATA:" + "x".repeat(4096))),
    bytes(calendar(...Array.from({ length: 201 }, (_, i) => event("event-" + i)).flat())),
  ]) assert.throws(() => previewLocalCalendar(bad));
});

test("prototype has a separate local read click and no data or action sinks", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../src/components/LocalCalendarPreview.tsx", import.meta.url), "utf8");
  assert.match(app, /<LocalCalendarPreview \/>/);
  assert.match(ui, /onClick=\{\(\) => void openCalendar\(\)\}/);
  assert.match(ui, /readId.current\+\+/);
  assert.doesNotMatch(ui, /fetch\(|localStorage|ipcRenderer|dangerouslySetInnerHTML|<a[ >]/);
});
