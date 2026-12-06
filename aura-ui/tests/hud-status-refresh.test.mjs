import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHudStatusRefresh } from "../src/components/hudStatusRefresh.ts";

const turn = () => Promise.resolve();
function fixture() {
  const calls = [], values = [], timeouts = new Map();
  let next = 0;
  const refresh = createHudStatusRefresh(signal => new Promise((resolve, reject) => {
    calls.push({ signal, resolve, reject });
  }), value => values.push(value), (run, delay) => {
    assert.equal(delay, 5000);
    timeouts.set(++next, run);
    return next;
  }, id => timeouts.delete(id));
  function runTimer() {
    const [id, run] = timeouts.entries().next().value;
    timeouts.delete(id);
    run();
  }
  return { refresh, calls, values, timeouts, runTimer };
}

test("existing read runs only when enabled, non-overlapping, and stops its pending timer", async () => {
  const { refresh, calls, values, timeouts, runTimer } = fixture();
  refresh.setActive(false);
  assert.equal(calls.length, 0);
  refresh.setActive(true);
  refresh.setActive(true);
  assert.equal(calls.length, 1);
  assert.equal(timeouts.size, 0);
  calls[0].resolve("first");
  await turn();
  assert.deepEqual(values, ["first"]);
  assert.equal(timeouts.size, 1);
  runTimer();
  assert.equal(calls.length, 2);
  calls[1].reject(new Error("offline"));
  await turn();
  assert.deepEqual(values, ["first", null]);
  refresh.setActive(false);
  assert.equal(timeouts.size, 0);
});

test("hidden view and explicit action invalidate old status even when transport ignores abort", async () => {
  const { refresh, calls, values, timeouts } = fixture();
  refresh.setActive(true);
  refresh.setActive(false);
  assert.equal(calls[0].signal.aborted, true);
  refresh.setActive(true);
  calls[0].resolve("stale");
  await turn();
  assert.deepEqual(values, [null]);
  assert.equal(timeouts.size, 0);
  calls[1].resolve("current");
  await turn();
  assert.deepEqual(values, [null, "current"]);
  assert.equal(timeouts.size, 1);
});

test("native overlay limits the real GET to visible primary controls and fences the existing explicit POST", () => {
  const entry = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
  const api = readFileSync(new URL("../src/api/client.ts", import.meta.url), "utf8");
  assert.match(entry, /monitorContinuous = Boolean\(scene\?\.primary && scene\.interactive\)/);
  assert.match(entry, /createHudStatusRefresh\(getContinuousEvolutionStatus, setContinuous/);
  assert.match(entry, /document\.visibilityState === "visible" && !continuousAction\.current/);
  assert.match(entry, /removeEventListener\("visibilitychange", syncVisibility\)[\s\S]*?controls\.pause\(\)/);
  assert.match(entry, /continuousRefresh\.current\?\.pause\(\)[\s\S]*?await setContinuousEvolution[\s\S]*?continuousRefresh\.current\?\.sync\(\)/);
  assert.doesNotMatch(entry, /setInterval\(refresh/);
  assert.match(api, /"\/api\/evolution\/continuous\/status", \{ method: "GET", cache: "no-store", signal \}/);
});
