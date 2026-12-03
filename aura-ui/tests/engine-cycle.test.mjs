import { test } from "node:test";
import assert from "node:assert/strict";
import { CONNECTING_ROD_LENGTH, getCylinderPose, wrapEngineCycle } from "../src/components/engineCycle.ts";

test("four strokes cover two crankshaft revolutions in order", () => {
  assert.deepEqual([0, 180, 360, 540, 720].map(a => getCylinderPose(a, 0, 0).stroke),
    ["Güç", "Egzoz", "Emme", "Sıkıştırma", "Güç"]);
  assert.equal(wrapEngineCycle(-30), 690);
});

test("opposed piston pairs move symmetrically and rods keep their length", () => {
  for (let a = 0; a < 720; a += 7) for (const i of [0, 1, 2]) {
    const left = getCylinderPose(a, 0, i);
    const right = getCylinderPose(a, 1, i);
    assert.ok(Math.abs(left.pistonX + right.pistonX) < 1e-10);
    for (const p of [left, right]) {
      assert.ok(Math.abs(Math.hypot(p.pistonX - p.pinX, p.pinY) - CONNECTING_ROD_LENGTH) < 1e-10);
    }
  }
});

test("only one cylinder starts its illustrated power stroke every 120 degrees", () => {
  for (let angle = 0; angle < 720; angle += 120) {
    const phases = [0, 1].flatMap(bank => [0, 1, 2].map(cylinder => getCylinderPose(angle, bank, cylinder)));
    assert.equal(phases.filter(pose => pose.phase === 0).length, 1);
  }
});
