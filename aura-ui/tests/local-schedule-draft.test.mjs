import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { previewScheduleDraft } from "../src/automation/localScheduleDraft.ts";

const base = {job:"daily-summary",frequency:"daily",zone:"Europe/Berlin",time:"02:30"};
const preview = (reference, overrides={}) => previewScheduleDraft({...base,...overrides}, Date.parse(reference));

test("local scheduling preview skips a nonexistent Berlin spring time", () => {
  const p = preview("2026-03-28T07:00:00Z");
  assert.equal(p.kind, "preview-only");
  assert.deepEqual(p.skippedLocal, ["2026-03-29 02:30"]);
  assert.deepEqual(p.dates[0], {atUtc:"2026-03-30T00:30:00.000Z",local:"2026-03-30 02:30",repeatedHour:false});
  assert.equal(p.dates.length, 5);
});

test("Berlin fall time occurs once, and Istanbul is kept at its own local time", () => {
  const early = preview("2026-10-24T11:00:00Z");
  assert.deepEqual(early.dates[0], {atUtc:"2026-10-25T00:30:00.000Z",local:"2026-10-25 02:30",repeatedHour:true});
  assert.equal(preview("2026-10-25T01:00:00Z").dates[0].local, "2026-10-26 02:30");
  const istanbul = preview("2026-10-24T11:00:00Z",{zone:"Europe/Istanbul",time:"08:30"});
  assert.equal(istanbul.dates[0].atUtc, "2026-10-25T05:30:00.000Z");
});

test("filters local weekdays and strictly checks the timezone, job, time and weekly day", () => {
  const now = "2026-01-09T12:00:00Z"; // Friday after local target
  assert.equal(preview(now,{frequency:"weekdays"}).dates[0].local, "2026-01-12 02:30");
  assert.equal(preview(now,{frequency:"weekly",weekday:0}).dates[0].local, "2026-01-11 02:30");
  for (const bad of [{zone:""}, {zone:"+01:00"}, {time:"23:63"}, {job:"shell"}, {frequency:"weekly",weekday:7}]) {
    assert.throws(() => preview(now,bad));
  }
  assert.throws(() => preview("bad time"));
});

test("no scheduler, network or persistence sinks in the preview UI", () => {
  const src = readFileSync(new URL("../src/components/ScheduleDraftPreview.tsx", import.meta.url), "utf8");
  assert.match(src, /Etkin değil/);
  assert.doesNotMatch(src, /fetch\(|localStorage|setTimeout\(|setInterval\(|ipcRenderer/);
});
