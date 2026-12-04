import assert from "node:assert/strict";
import test from "node:test";
import { nextDiskReading, startDiskWarning } from "../src/automation/diskWarning.ts";

test("uncertain or in-band samples cannot dismiss or create a low disk warning", () => {
  let reading = { band: "unavailable", warning: false };
  const expected = [
    ["in_band", false], ["low", true], ["in_band", true], ["unavailable", true], ["recovered", false], ["unavailable", false],
  ];
  for (const [i, input] of ["in_band", "low", "in_band", {}, "recovered", null].entries()) {
    reading = nextDiskReading(reading, input);
    assert.deepEqual([reading.band, reading.warning], expected[i]);
  }
});

test("cancel aborts a pending request and ignores its result", async () => {
  let signal, finish;
  const values = [];
  const stop = startDiskWarning(s => {
    signal = s;
    return new Promise(resolve => { finish = resolve; });
  }, value => values.push(value), () => assert.fail("canceled work must not reschedule"));
  stop();
  assert.equal(signal.aborted, true);
  finish("low");
  await Promise.resolve();
  assert.deepEqual(values, []);
});

test("one request at a time; retries unavailable, clears on recovery", async () => {
  const values = [];
  let tick;
  let calls = 0;
  const stop = startDiskWarning(async () => {
    calls++;
    if (calls === 1) return "low";
    if (calls === 2) throw Error("offline");
    return "recovered";
  }, value => values.push(value), (callback, delay) => {
    assert.equal(delay, 30_000);
    tick = callback;
    return () => { tick = null; };
  });
  await Promise.resolve(); tick();
  await Promise.resolve(); tick();
  await Promise.resolve(); stop();
  assert.equal(tick, null);
  assert.deepEqual(values.map(x => [x.band, x.warning]), [["low", true], ["unavailable", true], ["recovered", false]]);
});
