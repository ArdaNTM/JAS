import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { previewLocalCalendar } from "../src/calendar/localCalendarPreview.ts";
import { localDayBriefing } from "../src/calendar/localDayBriefing.ts";

const utc = (id, from, to) => [
  "BEGIN:VEVENT", "UID:" + id, "SUMMARY:" + id, "DTSTART:" + from, "DTEND:" + to, "END:VEVENT",
];
const allDay = (id, from, to) => [
  "BEGIN:VEVENT", "UID:" + id, "SUMMARY:" + id, "DTSTART;VALUE=DATE:" + from, "DTEND;VALUE=DATE:" + to, "END:VEVENT",
];
const calendar = (...events) => previewLocalCalendar(new TextEncoder().encode(
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flat(), "END:VCALENDAR"].join("\r\n"),
));

test("same source crosses local midnight, clips the interval, and cites only same-day collisions", () => {
  const { events } = calendar(
    utc("prior", "20261203T210000Z", "20261203T230000Z"),
    utc("ongoing", "20261203T220000Z", "20261204T010000Z"),
    utc("during-day", "20261204T000000Z", "20261204T003000Z"),
    allDay("inclusive", "20261203", "20261205"),
    allDay("ended", "20261203", "20261204"),
  );
  const summary = localDayBriefing(events, Date.parse("2026-12-03T23:15:00Z"), "Europe/Berlin");
  assert.equal(summary.date, "2026-12-04");
  assert.equal(summary.dayStart, "2026-12-03T23:00:00Z");
  assert.deepEqual(summary.allDay.map(e => e.title), ["inclusive"]);
  assert.deepEqual(summary.timed.map(e => [e.title, e.line, e.startedEarlier]), [
    ["ongoing", 9, true], ["during-day", 15, false],
  ]);
  assert.equal(summary.conflicts.total, 1);
  assert.deepEqual(summary.conflicts.pairs.map(x => [x.first.line, x.second.line]), [[9, 15]]);
});

test("Berlin DST days have 23 and 25 hours; a single covered date is not a UTC date", () => {
  for (const [d, hours] of [["2026-03-29", 23], ["2026-10-25", 25]]) {
    const summary = localDayBriefing([], Date.parse(d + "T12:00:00Z"), "Europe/Berlin");
    assert.equal(Date.parse(summary.dayEnd) - Date.parse(summary.dayStart), hours * 3_600_000);
  }
  const brief = localDayBriefing([], Date.parse("2026-12-03T21:15:00Z"), "Europe/Istanbul");
  assert.equal(brief.date, "2026-12-04");
  assert.throws(() => localDayBriefing([], NaN, "UTC"));
  assert.throws(() => localDayBriefing([], Date.now(), "America/New_York"));
});

test("event display limit does not obscure the exact totals", () => {
  const { events } = calendar(...Array.from({ length: 31 }, (_, i) =>
    utc("item" + i, "20261204T100000Z", "20261204T110000Z")));
  const result = localDayBriefing(events, Date.parse("2026-12-04T00:00:00Z"), "UTC");
  assert.equal(result.timedCount, 31);
  assert.equal(result.timed.length, 30);
  assert.equal(result.conflicts.total, 465);
  assert.equal(result.conflicts.pairs.length, 30);
});

test("uses only the explicitly opened source and requires its own click", () => {
  const ui = readFileSync(new URL("../src/components/LocalCalendarPreview.tsx", import.meta.url), "utf8");
  assert.match(ui, /onClick=\{showDayBriefing\}/);
  assert.match(ui, /localDayBriefing\(result.events, Date.now\(\), zone\)/);
  assert.doesNotMatch(ui, /fetch\(|localStorage|ipcRenderer/);
});
