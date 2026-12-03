import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { previewScheduleDraft, simulateScheduleDraft } from "../src/automation/localScheduleDraft.ts";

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

test("the synthetic replay skips a duplicate, then continues with later occurrences", () => {
  const draft = preview("2026-03-28T07:00:00Z");
  const frozen = Object.freeze({ ...draft, dates: Object.freeze(draft.dates.map(Object.freeze)) });
  const steps = simulateScheduleDraft(frozen, false);
  assert.deepEqual(steps.map(step => step.decision),
    ["would-run", "duplicate", "would-run", "would-run", "would-run", "would-run"]);
  assert.deepEqual(steps[0], {kind:"occurrence", local:"2026-03-30 02:30", atUtc:"2026-03-30T00:30:00.000Z", decision:"would-run"});
  assert.equal(steps[1].atUtc, steps[0].atUtc);
  assert.ok(steps.every(step => step.local !== "2026-03-29 02:30"));
  assert.deepEqual(steps, simulateScheduleDraft(frozen, false));
});

test("pause takes precedence over duplicates and blocks every later occurrence", () => {
  const draft = preview("2026-10-25T00:00:00Z");
  assert.equal(draft.dates[0].repeatedHour, true);
  const steps = simulateScheduleDraft(draft, true);
  assert.deepEqual(steps.map(step => step.kind === "pause" ? step.kind : step.decision),
    ["would-run", "duplicate", "pause", "paused", "paused", "paused", "paused", "paused"]);
  assert.equal(steps[0].atUtc, "2026-10-25T00:30:00.000Z");
  assert.equal(steps[3].atUtc, steps[0].atUtc);
  assert.ok(!steps.some(step => step.atUtc === "2026-10-25T01:30:00.000Z"));
});

test("simulation handles an empty preview and keeps a fixed small event budget", () => {
  const draft = preview("2026-04-04T00:00:00Z");
  assert.deepEqual(simulateScheduleDraft({...draft, dates: []}, true), []);
  assert.equal(simulateScheduleDraft({...draft, dates: [...draft.dates, ...draft.dates]}, true).length, 8);
});

test("the UI exposes simulation as a separate explicit action and not delivery", () => {
  const ui = readFileSync(new URL("../src/components/ScheduleDraftPreview.tsx", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/automation/localScheduleDraft.ts", import.meta.url), "utf8");
  assert.match(ui, /onClick=\{\(\) => setSimulation\(simulateScheduleDraft/);
  assert.match(ui, /Hiçbir görev çalışmadı veya bildirim gönderilmedi/);
  assert.doesNotMatch(ui + source, /new Notification\b|new Worker\b|fetch\(|localStorage|setTimeout\(|setInterval\(|ipcRenderer/);
});
