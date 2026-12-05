import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALENDAR_OVERLAP_LIMIT, compareLocalCalendarFiles, previewLocalCalendar } from "../src/calendar/localCalendarPreview.ts";

const z = time => `20261205T${time}00Z`;
const event = (id, name, start, end, extra = []) => [
  "BEGIN:VEVENT", `UID:${id}`, `SUMMARY:${name}`, `DTSTART:${z(start)}`, `DTEND:${z(end)}`, ...extra, "END:VEVENT",
];
const allDay = ["BEGIN:VEVENT", "UID:all", "SUMMARY:Tüm gün", "DTSTART;VALUE=DATE:20261205", "DTEND;VALUE=DATE:20261206", "END:VEVENT"];
const fixture = (...events) => new TextEncoder().encode(["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flat(), "END:VCALENDAR", ""].join("\r\n"));

test("compares strict UTC intersections, excluding adjacent, floating, recurring and all-day events", () => {
  const result = compareLocalCalendarFiles(
    fixture(event("uid-a", "Birinci", "0800", "0930"), allDay, event("uid-b", "Yineleme", "0900", "1000", ["RRULE:FREQ=DAILY"])),
    fixture(event("uid-c", "Bitişik", "0930", "1145"), event("uid-d", "İkinci", "0900", "1100"),
      event("uid-e", "Saat dilimsiz", "0830", "0840").map(l => l.startsWith("DT") ? l.slice(0, -1) : l)),
  );
  assert.equal(result.total, 1);
  assert.deepEqual(result.pairs.map(p => [p.first.title, p.first.line, p.second.title, p.second.line, p.start, p.end]),
    [["Birinci", 3, "İkinci", 9, "2026-12-05T09:00:00Z", "2026-12-05T09:30:00Z"]]);
  assert.deepEqual(result.timed, [1, 2]);
  assert.deepEqual(result.excludedAllDay, [1, 0]);
  assert.deepEqual(result.skipped, [1, 1]);
  assert.doesNotMatch(JSON.stringify(result), /uid-/);
});

test("shared events never conflict with themselves, and mirrored unchanged pairs only count once", () => {
  const same1 = event("copy-1", "Kopya 1", "0800", "0930");
  const same2 = event("copy-2", "Kopya 2", "0900", "1000");
  const left = fixture(same1, same2, event("changed", "Önceki", "1100", "1130"));
  const right = fixture(same1, same2, event("changed", "Güncel", "1105", "1145"));
  const compared = compareLocalCalendarFiles(left, right);
  assert.equal(compared.matchingTimes, 2);
  assert.equal(compared.differingTimes, 1);
  assert.equal(compared.total, 1);
  assert.deepEqual(compared.pairs.map(p => [p.first.title, p.second.title]), [["Kopya 1", "Kopya 2"]]);
  assert.doesNotMatch(JSON.stringify(previewLocalCalendar(left)), /copy-1|copy-2|changed/);
});

test("per-file bounds and fail-closed parsing preserve attribution; view caps pairs but not total", () => {
  const a = fixture(...Array.from({ length: 10 }, (_, i) => event(`a${i}`, "A", "0800", "1000")));
  const b = fixture(...Array.from({ length: 10 }, (_, i) => event(`b${i}`, "B", "0800", "1000")));
  const many = compareLocalCalendarFiles(a, b);
  assert.equal(many.total, 100);
  assert.equal(many.pairs.length, CALENDAR_OVERLAP_LIMIT);
  assert.throws(() => compareLocalCalendarFiles(a, new Uint8Array([0xff])), /^Error: Dosya 2:/);
  assert.throws(() => compareLocalCalendarFiles(new Uint8Array(256 * 1024 + 1), b), /^Error: Dosya 1:/);
  const empty = compareLocalCalendarFiles(fixture(allDay), a);
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.timed, [0, 10]);
});

test("the first and second local file selections require an explicit compare and invalidate stale results", () => {
  const panel = readFileSync(new URL("../src/components/LocalCalendarPreview.tsx", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../src/components/LocalCalendarCompare.tsx", import.meta.url), "utf8");
  assert.match(panel, /İki yerel takvimi karşılaştır<\/summary><LocalCalendarCompare/);
  assert.match(ui, /first\.arrayBuffer\(\), second\.arrayBuffer\(\)/);
  assert.match(ui, /if \(token !== revision\.current\) return;/);
  assert.match(ui, /function select\([^\n]+\n\s*resetResult\(\);/);
  assert.match(ui, /onClick=\{\(\) => void compare\(\)\}/);
  assert.doesNotMatch(ui, /fetch\(|WebSocket|localStorage|ipcRenderer|writeFile|sendInvite|window\.open/);
});
