import test from "node:test";
import assert from "node:assert/strict";
import { createEvolutionStatusMonitor, readContinuousStatus } from "../src/components/evolutionStatusMonitor.ts";

const state = (state) => ({ state, scanned_candidates: 4, queued_packages: 1, active_count: 0,
  owner_delegation_required: true, independent_attestation_required: true, gateway_required: true });
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test("unverified service state is not 'off' and cannot send an action", async () => {
  for (const invalid of [null, {}, { ...state("IDLE"), gateway_required: false },
    { ...state("RUNNING"), queued_packages: -1 }, { ...state("OTHER") }]) {
    assert.equal(readContinuousStatus(invalid), null);
  }
  const updates = [];
  const monitor = createEvolutionStatusMonitor(async () => ({ ...state("IDLE"), active_count: null }),
    () => assert.fail("Unverified state must not change anything"), value => updates.push(value));
  await monitor.toggle();
  await monitor.refresh();
  await monitor.toggle();
  assert.deepEqual(updates, [{ kind: "unavailable" }]);
  monitor.close();
});

test("periodic old read is cancelled before a write; late replies and repeat clicks do not overwrite", async () => {
  const stale = deferred(), accepted = deferred();
  let attempts = 0, oldSignal, writes = 0;
  const updates = [];
  const monitor = createEvolutionStatusMonitor(signal => {
    if (++attempts === 1) return Promise.resolve(state("IDLE"));
    oldSignal = signal;
    return stale.promise;
  }, enabled => { writes++; assert.equal(enabled, true); return accepted.promise; }, value => updates.push(value));
  await monitor.refresh();
  const polling = monitor.refresh();
  await monitor.refresh(); // single in-flight poll
  assert.equal(attempts, 2);
  const writing = monitor.toggle();
  assert.equal(oldSignal.aborted, true);
  await monitor.toggle();
  await monitor.refresh();
  assert.equal(writes, 1);
  accepted.resolve(state("RUNNING"));
  await writing;
  stale.resolve(state("IDLE"));
  await polling;
  assert.deepEqual(updates.map(value => value.status?.state ?? value.kind), ["IDLE", "checking", "RUNNING"]);
  monitor.close();
});

test("an ambiguous change is never repeated automatically; fresh read recovers, close ignores late data", async () => {
  const delayed = deferred(), changes = deferred();
  let reads = 0, writes = 0, changedSignal;
  const updates = [];
  const monitor = createEvolutionStatusMonitor(() => {
    if (++reads === 3) return delayed.promise;
    return Promise.resolve(state(reads === 1 ? "IDLE" : "RUNNING"));
  }, (_enabled, signal) => { writes++; changedSignal = signal; return changes.promise; },
    value => updates.push(value), 25);
  await monitor.refresh();
  await monitor.toggle();
  assert.equal(changedSignal.aborted, true);
  assert.deepEqual(updates.at(-1), { kind: "unavailable", changeUnconfirmed: true });
  await monitor.toggle();
  assert.equal(writes, 1);
  await monitor.refresh();
  assert.equal(updates.at(-1).status.state, "RUNNING");
  changes.resolve(state("IDLE"));
  const pending = monitor.refresh();
  monitor.close();
  delayed.resolve(state("IDLE"));
  await pending;
  assert.equal(updates.at(-1).status.state, "RUNNING");
});
