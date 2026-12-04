import assert from "node:assert/strict";
import test from "node:test";
import { startSessionReminder } from "../src/automation/sessionReminder.ts";

function harness(time, draft = {job:"daily-summary", frequency:"daily", zone:"Europe/Berlin", time:"02:30"}) {
  let now = Date.parse(time);
  let pending;
  const notices = [], next = [];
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
  }, clock);
  return { stop, next, notices, tick(at) {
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
