import test from "node:test";
import assert from "node:assert/strict";
import { createEnvelopeMockup } from "../src/spatial/envelopeMockup.ts";
import { newPedestalHistory, reviewPedestalPlacement, stepPedestalHistory } from "../src/spatial/envelopePedestalHistory.ts";

test("only explicit valid geometry reviews enter bounded, isolated, reversible history", () => {
  const box = createEnvelopeMockup({ width: 80, height: 50, depth: 30 });
  const base = { width: 100, depth: 50, x: 0, z: 0, lift: 0 };
  let history = newPedestalHistory();
  for (let lift = 0; lift < 15; lift++) {
    history = reviewPedestalPlacement(box, history, { ...base, lift });
  }
  assert.equal(history.past.length, 12);
  for (let i = 0; i < 13; i++) history = stepPedestalHistory(history, "undo");
  assert.equal(history.current.placement.lift, 2);
  assert.equal(history.future.length, 12);
  assert.equal(reviewPedestalPlacement(box, history, { ...base, lift: 1.2345 }), null);
  const same = reviewPedestalPlacement(box, history, { ...base, lift: 2 });
  assert.equal(same, history);
  assert.deepEqual(newPedestalHistory(), { past: [], current: null, future: [] });
  assert.equal(stepPedestalHistory(history, "redo").current.report.clearance, 3);
  assert.equal(reviewPedestalPlacement(box, history, { ...base, lift: -1 }).future.length, 0);
});
