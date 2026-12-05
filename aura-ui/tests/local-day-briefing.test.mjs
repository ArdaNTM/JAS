import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { previewLocalCalendar } from "../src/calendar/localCalendarPreview.ts";
import { localDayBriefing, localDayBriefingForDate } from "../src/calendar/localDayBriefing.ts";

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

test("selected civil date is exact, sorted, and limited to the chosen calendar across DST", () => {
  const { events, skipped } = calendar(
    utc("Geç", "20261025T014500Z", "20261025T023000Z"),
    utc("Erken", "20261025T004500Z", "20261025T013000Z"),
    utc("Önce-yerel", "20261024T220000Z", "20261024T221500Z"),
    utc("Sınır-dışı", "20261025T230000Z", "20261025T231500Z"),
    allDay("Bütün gün", "20261025", "20261026"),
  );
  assert.equal(skipped, 0);
  const summary = localDayBriefingForDate(events, "2026-10-25", "Europe/Berlin");
  assert.equal(summary.date, "2026-10-25");
  assert.equal(summary.dayStart, "2026-10-24T22:00:00Z");
  assert.equal(summary.dayEnd, "2026-10-25T23:00:00Z");
  assert.deepEqual(summary.timed.map(event => event.title), ["Önce-yerel", "Erken", "Geç"]);
  assert.deepEqual(summary.allDay.map(event => event.title), ["Bütün gün"]);
  assert.equal(summary.conflicts.total, 0);
  assert.equal(localDayBriefingForDate(events, "2026-10-25", "UTC").timedCount, 3);
  assert.equal(localDayBriefingForDate(events, "2026-10-26", "Europe/Berlin").allDayCount, 0);
  assert.doesNotThrow(() => localDayBriefingForDate([], "2028-02-29", "UTC"));
  for (const invalid of ["2026-10-3", "2026-02-29", "2026-04-31", "1999-12-31", "2099-01-01", ""]) {
    assert.throws(() => localDayBriefingForDate(events, invalid, "UTC"));
  }
});

test("date selector binds the chosen date and zone and clears displayed agenda on edits", () => {
  const ui = readFileSync(new URL("../src/components/LocalCalendarPreview.tsx", import.meta.url), "utf8");
  assert.match(ui, /<input type="date"[^>]+value=\{agendaDate\}/);
  assert.match(ui, /setAgendaDate\(event.currentTarget.value\);\s*setBriefing\(null\)/);
  assert.match(ui, /setZone\(event.currentTarget.value\);\s*setBriefing\(null\)/);
  assert.match(ui, /setAgendaDate\(""\)/);
  assert.match(ui, /onClick=\{showSelectedDateBriefing\}/);
  assert.match(ui, /localDayBriefingForDate\(result.events, agendaDate, zone\)/);
  assert.match(ui, /briefing && <LocalCalendarDayAgenda briefing=\{briefing\} skipped=\{result.skipped\}/);
});

test("actual local agenda component renders only selected day with ordered, offset-labelled results", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)),
    configFile: false, server: { middlewareMode: true, ws: false }, appType: "custom",
    esbuild: { jsx: "automatic" },
  });
  try {
    const { default: Calendar, LocalCalendarDayAgenda } = await server.ssrLoadModule("/src/components/LocalCalendarPreview.tsx");
    const unopened = renderToStaticMarkup(React.createElement(Calendar));
    assert.match(unopened, /Takvimi yerelde aç/);
    assert.doesNotMatch(unopened, /Ajanda tarihi|Günlük özet ·/);
    const { events, skipped } = calendar(
      utc("İkinci", "20261025T011500Z", "20261025T012500Z"),
      utc("Birinci", "20261025T001500Z", "20261025T002500Z"),
      utc("Ertesi", "20261026T100000Z", "20261026T102000Z"),
    );
    const briefing = localDayBriefingForDate(events, "2026-10-25", "Europe/Berlin");
    const markup = renderToStaticMarkup(React.createElement(LocalCalendarDayAgenda, { briefing, skipped }));
    assert.match(markup, /dateTime="2026-10-25">2026-10-25<\/time> · Europe\/Berlin/);
    assert.match(markup, /GMT\+2.*Birinci.*GMT\+1.*İkinci/);
    assert.doesNotMatch(markup, /Ertesi/);
  } finally {
    await server.close();
  }
});
