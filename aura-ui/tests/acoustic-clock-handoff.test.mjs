import test from "node:test";
import assert from "node:assert/strict";
import { acousticBoundary, acousticClockStart, armAcousticSuccessor, observeAcousticPlan } from "../src/voice/acousticClockHandoff.ts";

const buffer = { duration: .3 };
function fixture() {
  const sources = [];
  class OutputClock extends EventTarget {
    sampleRate = 48_000;
    state = "running";
    currentTime = 1;
    baseLatency = .004;
    destination = {};
    getOutputTimestamp() { return { contextTime: this.currentTime }; }
    createAnalyser() { return { connect() {}, disconnect() {} }; }
    createBufferSource() {
      const result = { starts: [], stops: 0, playbackRate: {}, connect() {}, disconnect() {},
        start(at) { this.starts.push(at); }, stop() { this.stops++; } };
      sources.push(result);
      return result;
    }
  }
  return { context: new OutputClock(), sources, cut: new AbortController() };
}

test("clocked eligibility is exact and falls back without crossing context, reply, or time horizon", () => {
  const { context, sources, cut } = fixture();
  const foreign = fixture().context;
  assert.ok(acousticClockStart(context, .3) - context.currentTime < .006);
  const own = acousticBoundary("first", context, 1, .3);
  assert.equal(armAcousticSuccessor(own, foreign, "first", buffer, cut.signal, () => true), null);
  assert.equal(armAcousticSuccessor(own, context, "another-turn", buffer, cut.signal, () => true), null);
  assert.equal(armAcousticSuccessor(own, context, "first", buffer, cut.signal, () => false), null);
  context.currentTime = 1.3;
  assert.equal(armAcousticSuccessor(own, context, "first", buffer, cut.signal, () => true), null);
  context.state = "suspended";
  assert.equal(acousticClockStart(context, .3), undefined);
  assert.equal(sources.length, 0);
});

test("future audio is bounded to one native sample time; cancelled or rendered prefixes aren't replayed", () => {
  for (const late of [false, true]) {
    const { context, sources, cut } = fixture();
    const parent = acousticBoundary("same", context, 1, .3);
    const scheduled = armAcousticSuccessor(parent, context, "same", buffer, cut.signal, () => true);
    assert.deepEqual(sources[0].starts, [1.3]);
    context.currentTime = late ? 1.4 : 1.1;
    cut.abort();
    assert.equal(sources[0].stops, 1);
    assert.equal(scheduled.take(), null);
    assert.equal(scheduled.mayHaveEmitted(), late);
    scheduled.cancel();
    assert.equal(sources[0].stops, 1);
  }
  const { context, sources, cut } = fixture();
  const armed = armAcousticSuccessor(acousticBoundary("same", context, 1, .3),
    context, "same", buffer, cut.signal, () => true);
  sources[0].onended(); // Renderer bookkeeping can resume after the native clip ended.
  assert.deepEqual(armed.take(), { ended: true });
  assert.equal(armed.take(), null);
  assert.equal(sources[0].starts.length, 1);
});

test("audio-clock evidence separates scheduling lead and delayed renderer adoption; it fails closed on bad clocks", () => {
  const plan = { target: 1.3, registeredAt: 1 };
  const rounded = evidence => evidence && Object.fromEntries(Object.entries(evidence)
    .map(([name,value]) => [name, Math.round(value)]));
  assert.deepEqual(rounded(observeAcousticPlan("running", plan)), { plannedLeadMs: 300 });
  assert.deepEqual(rounded(observeAcousticPlan("running", plan, 1.475)),
    { plannedLeadMs:300, handoffRelativeToPlanMs:175 });
  assert.deepEqual(rounded(observeAcousticPlan("running", plan, 1.25)),
    { plannedLeadMs:300, handoffRelativeToPlanMs:-50 });
  for (const bad of [NaN, Infinity, .95, 10]) assert.equal(observeAcousticPlan("running", plan, bad), undefined);
  for (const bad of [NaN, Infinity, 1, .95, 10]) {
    assert.equal(observeAcousticPlan("running", { ...plan, target:bad }), undefined);
  }
  assert.equal(observeAcousticPlan("suspended", plan, 1.475), undefined);
});
