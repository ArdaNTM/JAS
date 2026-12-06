import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { previewLocalCalendar } from "../src/calendar/localCalendarPreview.ts";
import { localCalendarGaps } from "../src/calendar/localCalendarGaps.ts";

const record = (uid, start, end, extra = "") => [
  "BEGIN:VEVENT", "UID:" + uid, "SUMMARY:Yerel örnek", "DTSTART:" + start, "DTEND:" + end,
  ...(extra ? [extra] : []), "END:VEVENT",
];
const calendar = (...lines) => previewLocalCalendar(new TextEncoder().encode(
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines.flat(), "END:VCALENDAR"].join("\r\n"),
));

test("selected local calendar merges overlaps, adjacency and prior-day continuations without rounding into busy seconds", () => {
  const result = localCalendarGaps(calendar(
    record("1", "20261204T210000Z", "20261204T233000Z"),
    record("2", "20261205T070000Z", "20261205T090030Z"),
    record("3", "20261205T080000Z", "20261205T093000Z"),
    record("4", "20261205T093000Z", "20261205T104501Z"),
    record("5", "20261205T111629Z", "20261206T000000Z"),
  ), "2026-12-05", "Europe/Berlin", 30);
  assert.deepEqual(result.gaps, [
    { start: "2026-12-04T23:30:00.000Z", end: "2026-12-05T07:00:00.000Z", minutes: 450 },
    { start: "2026-12-05T10:46:00.000Z", end: "2026-12-05T11:16:00.000Z", minutes: 30 },
  ]);
  assert.equal(result.total, 2);
});

test("date is validated and elapsed durations span 23- and 25-hour Berlin days instead of assuming 24 hours", () => {
  const empty = calendar();
  assert.equal(localCalendarGaps(empty, "2026-03-29", "Europe/Berlin", 60).gaps[0].minutes, 1380);
  assert.equal(localCalendarGaps(empty, "2026-10-25", "Europe/Berlin", 60).gaps[0].minutes, 1500);
  assert.equal(localCalendarGaps(empty, "2098-01-01", "UTC", 60).gaps[0].minutes, 1440);
  for (const [date, zone, min] of [["2026-02-31", "UTC", 30], ["2026-02-01", "Etc/GMT", 30], ["2026-02-01", "UTC", 5]]) {
    assert.throws(() => localCalendarGaps(empty, date, zone, min));
  }
});

test("withholds ambiguous gaps for skipped, explicit free/busy or all-day records and handles exclusive dates", () => {
  const skipped = calendar(record("r", "20261205T080000Z", "20261205T090000Z", "RRULE:FREQ=DAILY"));
  assert.equal(localCalendarGaps(skipped, "2026-12-05", "UTC", 30).status, "skipped");
  const mixed = calendar(["BEGIN:VFREEBUSY", "FREEBUSY:20261205T010000Z/20261205T020000Z", "END:VFREEBUSY"]);
  assert.equal(localCalendarGaps(mixed, "2026-12-05", "UTC", 30).status, "freeBusy");
  const allDay = calendar(["BEGIN:VEVENT", "UID:aday", "SUMMARY:Örnek",
    "DTSTART;VALUE=DATE:20261205", "DTEND;VALUE=DATE:20261206", "END:VEVENT"]);
  assert.equal(localCalendarGaps(allDay, "2026-12-05", "UTC", 30).status, "allDay");
  assert.equal(localCalendarGaps(allDay, "2026-12-06", "UTC", 30).status, "checked");
});

test("production Turkish calendar controls are explicit and render observed gaps without a scheduling action", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, LocalCalendarGapResults } = await server.ssrLoadModule("/src/components/LocalCalendarGaps.tsx");
    const ics = calendar();
    const view = renderToStaticMarkup(createElement(Panel, { preview: ics }));
    assert.match(view, /Aranacak tarih/);
    assert.match(view, /Aramanın saat dilimi/);
    assert.match(view, /Yalnız belirli saatler arasında ara/);
    assert.match(view, /disabled="">Boş aralıkları göster/);
    assert.match(view, /canlı müsaitlik kontrol edilmez/);
    assert.doesNotMatch(view, /aralık bulundu|type="submit"/);
    const results = renderToStaticMarkup(createElement(LocalCalendarGapResults, {
      result: localCalendarGaps(ics, "2026-10-25", "Europe/Berlin", 30),
    }));
    assert.match(results, /1 aralık bulundu/);
    assert.match(results, /1500 dakika/);
    assert.match(results, /Gün sonu/);
    const limited = renderToStaticMarkup(createElement(LocalCalendarGapResults, {
      result: localCalendarGaps(ics, "2026-10-25", "Europe/Berlin", 30, { start: "09:00", end: "12:00" }),
    }));
    assert.match(limited, /Yalnız 09:00–12:00/);
    assert.match(limited, /180 dakika/);
    assert.doesNotMatch(limited, /Gün sonu/);
    assert.match(readFileSync(new URL("../src/components/LocalCalendarPreview.tsx", import.meta.url), "utf8"),
      /\{result &&[\s\S]*<LocalCalendarGaps preview=\{result\} \/>/);
  } finally { await server.close(); }
});

test("selected civil hours clip UTC events at both boundaries without entering busy seconds", () => {
  const result = localCalendarGaps(calendar(
    record("1", "20261205T070000Z", "20261205T090030Z"),
    record("2", "20261205T151559Z", "20261205T170000Z"),
  ), "2026-12-05", "Europe/Berlin", 30, { start: "09:00", end: "17:00" });
  assert.deepEqual(result.gaps, [
    { start: "2026-12-05T09:01:00.000Z", end: "2026-12-05T15:15:00.000Z", minutes: 374 },
  ]);
  assert.deepEqual(result.clockWindow, { start: "09:00", end: "17:00" });
  assert.equal(result.dayEnd, "2026-12-05T23:00:00.000Z");
  assert.equal(localCalendarGaps(calendar(
    ["BEGIN:VFREEBUSY", "FREEBUSY:20261205T010000Z/20261205T020000Z", "END:VFREEBUSY"],
  ), "2026-12-05", "Europe/Berlin", 30, { start: "09:00", end: "17:00" }).status, "freeBusy");
});

test("elapsed duration honors civil offset changes; nonexistent, repeated and overnight boundaries are refused", () => {
  const same = { start: "01:30", end: "04:30" };
  assert.equal(localCalendarGaps(calendar(), "2026-03-29", "Europe/Berlin", 30, same).gaps[0].minutes, 120);
  assert.equal(localCalendarGaps(calendar(), "2026-10-25", "Europe/Berlin", 30, same).gaps[0].minutes, 240);
  assert.throws(() => localCalendarGaps(calendar(), "2026-03-29", "Europe/Berlin", 30,
    { start: "02:30", end: "04:30" }), /bu günde yok/);
  assert.throws(() => localCalendarGaps(calendar(), "2026-10-25", "Europe/Berlin", 30,
    { start: "01:30", end: "02:30" }), /iki kez/);
  assert.throws(() => localCalendarGaps(calendar(), "2026-10-25", "Europe/Berlin", 30,
    { start: "23:00", end: "01:00" }), /aynı gün/i);
});
