import assert from "node:assert/strict";
import test from "node:test";
import { startSessionReminder } from "../src/automation/sessionReminder.ts";

function harness(time, draft = {job:"daily-summary", frequency:"daily", zone:"Europe/Berlin", time:"02:30"}) {
  let now = Date.parse(time);
  let pending;
  const notices = [], next = [];
  let completions = 0;
  const clock = {
    now: () => now,
    later(callback, delay) {
      assert.ok(delay > 0 && delay <= 60_000);
      assert.equal(pending, undefined);
      pending = callback;
      return () => { pending = undefined; };
    },
  };
  const stop = startSessionReminder(draft, {
    next: occurrence => next.push(occurrence.atUtc),
    deliver: item => notices.push(item),
    unavailable: () => assert.fail("clock unavailable"),
    completed: () => { completions++; },
  }, clock);
  return { stop, next, notices, get completed() { return completions; }, tick(at) {
    now = Date.parse(at);
    const callback = pending;
    pending = undefined;
    callback?.();
  }};
}

test("actual runner delivers once even around a repeated DST hour or clock rewind", () => {
  const run = harness("2026-10-25T00:29:59Z");
  run.tick("2026-10-25T00:30:01Z");
  run.tick("2026-10-25T00:29:59Z");
  run.tick("2026-10-25T00:30:01Z");
  run.tick("2026-10-25T01:30:00Z");
  assert.deepEqual(run.next, ["2026-10-25T00:30:00.000Z", "2026-10-26T01:30:00.000Z"]);
  assert.equal(run.notices.length, 1);
  assert.equal(run.notices[0].job, "daily-summary");
});

test("late wake does not replay; stopping cancels the real timer path", () => {
  const run = harness("2026-10-25T00:29:59Z");
  run.tick("2026-10-25T00:32:00Z");
  assert.equal(run.notices.length, 0);
  assert.equal(run.next.at(-1), "2026-10-26T01:30:00.000Z");
  run.stop();
  run.tick("2026-10-26T01:30:00Z");
  assert.equal(run.notices.length, 0);
  assert.equal(run.next.length, 2);
});

test("invokes a real timer for a due occurrence", async () => {
  let requested = 0;
  let stop;
  try {
    const received = await new Promise((resolve, reject) => {
      const times = [Date.parse("2026-12-03T08:29:59.999Z"), Date.parse("2026-12-03T08:29:59.999Z")];
      stop = startSessionReminder({job:"disk-reminder", frequency:"daily", zone:"UTC", time:"08:30"},
        {next() {}, deliver: resolve, unavailable: reject},
        {now: () => times.shift() ?? Date.parse("2026-12-03T08:30:00Z"),
          later(callback) { requested++; const timer = setTimeout(callback, 0); return () => clearTimeout(timer); }});
    });
    assert.ok(requested >= 1);
    assert.equal(received.job, "disk-reminder");
  } finally { stop?.(); }
});

test("single-date reminder terminates after first occurrence, repeated clock hour cannot replay", () => {
  const draft = {job:"daily-summary", frequency:"once", zone:"Europe/Berlin", time:"02:30", date:"2026-10-25"};
  const run = harness("2026-10-25T00:29:59Z", draft);
  run.tick("2026-10-25T00:30:01Z");
  run.tick("2026-10-25T01:30:00Z");
  run.tick("2026-10-26T01:30:00Z");
  assert.deepEqual(run.next, ["2026-10-25T00:30:00.000Z"]);
  assert.equal(run.notices[0].occurrence.local, "2026-10-25 02:30");
  assert.equal(run.notices.length, 1);
  assert.equal(run.completed, 1);
  const late = harness("2026-10-25T00:29:59Z", draft);
  late.tick("2026-10-25T00:32:00Z");
  assert.equal(late.completed, 1);
  assert.equal(late.notices.length, 0);
  const canceled = harness("2026-10-25T00:29:59Z", draft);
  canceled.stop();
  canceled.tick("2026-10-25T00:30:00Z");
  assert.equal(canceled.completed + canceled.notices.length, 0);
});
