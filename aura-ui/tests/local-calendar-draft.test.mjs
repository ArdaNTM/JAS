import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { copyCalendarEvent, exportCalendarDraft, previewCalendarDraft } from "../src/calendar/localCalendarDraft.ts";
import { previewLocalCalendar } from "../src/calendar/localCalendarPreview.ts";

const uid = "2135689a-b8fb-4530-90ed-5d4464818271";
const now = Date.parse("2026-12-04T12:30:55.999Z");
const selected = { title: "Araştırma", start: "2026-12-04T13:00:05", end: "2026-12-04T13:30", allDay: false };

test("separate local copy preserves UTC timing and Turkish text without sharing fields", () => {
  const title = "Çalışma; görüşme, giriş\\çıkış " + "🥳Öğüş".repeat(12);
  const data = exportCalendarDraft({ ...selected, title }, uid, now);
  assert.match(data, /DTSTAMP:20261204T123055Z\r\n/);
  assert.match(data, /DTSTART:20261204T130005Z\r\n/);
  assert.match(data, /\r\nUID:2135689a-b8fb-4530-90ed-5d4464818271@aura\.local\r\n/);
  assert.doesNotMatch(data, /\r\n(?:ATTENDEE|ORGANIZER|METHOD|URL):|VALARM/);
  assert.equal(previewLocalCalendar(new TextEncoder().encode(data)).events[0].title, title);
  for (const line of data.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
});

test("all-day date stays exclusive and imported event copy is detached", () => {
  const imported = { line: 42, allDay: true, title: "Tatilde", start: "2026-12-04", end: "2026-12-05" };
  const draft = copyCalendarEvent(imported);
  draft.title = "Değişen kopya";
  const data = exportCalendarDraft(draft, uid, now);
  assert.match(data, /DTSTART;VALUE=DATE:20261204\r\nDTEND;VALUE=DATE:20261205/);
  assert.equal(imported.title, "Tatilde");
  assert.doesNotMatch(data, /Tatilde/);
});

test("date drift, descending or excessive duration and injected properties fail closed", () => {
  for (const patch of [
    { start: "2026-02-29T13:00" }, { start: "2026-12-04T24:00" }, { start: "2026-12-04T13:00+01:00" },
    { title: "Work\r\nATTENDEE:abc" }, { title: "\u0000" }, { end: "2027-12-07T13:00" },
    { end: "2026-12-04T12:00" }, { allDay: true },
  ]) assert.throws(() => previewCalendarDraft({ ...selected, ...patch }));
  assert.throws(() => exportCalendarDraft(selected, "tainted\nMETHOD:REQUEST", now));
});

test("only explicit reviewed click creates a fixed local download", () => {
  const component = readFileSync(new URL("../src/components/LocalCalendarDraftEditor.tsx", import.meta.url), "utf8");
  assert.match(component, /if \(!review\) return;/);
  assert.match(component, /createObjectURL\(new Blob/);
  assert.match(component, /anchor\.download = "aura-etkinlik-kopyasi\.ics"/);
  assert.match(component, /revokeObjectURL\(url\)/);
  assert.doesNotMatch(component, /fetch\(|localStorage|showSaveFilePicker|FileSystemWritableFileStream/);
});
