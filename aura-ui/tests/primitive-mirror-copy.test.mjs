import test from "node:test";
import assert from "node:assert/strict";
import * as plan from "../src/spatial/localPrimitivePlan.ts";
import * as project from "../src/spatial/primitivePlanProject.ts";
import { checkPrimitiveMirroredAssembly, checkPrimitivePortableAssembly } from "../benchmarks/primitive-assembly-evidence.mjs";

const brief = [
  "Mavi kutu 30 × 14 × 20 mm; merkez 6,25 × 1 × 0 mm",
  "Sarı silindir 12 × 10 mm; merkez 50,1 × 13 × -4,25 mm",
  "Yeşil kutu 8 × 8 × 10 mm; merkez 0 × 73 × 30 mm",
].join("\n");

function make(text = brief) {
  const empty = plan.emptyPlanHistory(), review = plan.reviewPrimitivePlan(empty, text);
  assert.ok(review);
  return plan.applyPrimitivePlan(empty, review);
}

test("reflected placement preserves authored parts and exact hundredths on each permitted axis", () => {
  const initial = make();
  const review = (axis, from = "parca-2", ref = "parca-1", base = initial) => plan.reviewPrimitiveMirrorCopy(base, from, ref, axis);
  const x = review("X");
  assert.equal(x.kind, "ready");
  assert.deepEqual([x.planeMm, x.oldMm, x.newMm], [6.25, 50.1, -37.6]);
  assert.deepEqual(x.plan.next[3], { ...initial.current[1], center: [-37.6, 13, -4.25] });
  for (let i = 0; i < 3; i++) assert.equal(x.plan.next[i], initial.current[i]);
  assert.deepEqual(review("Y").plan.next[3].center, [50.1, -11, -4.25]);
  assert.equal(review("Z").kind, "overlap");
  assert.equal(review("origin").kind, "selection");
  assert.equal(review("X", "parca-2", "parca-2").kind, "selection");
  assert.equal(review("X", "parca-8").kind, "selection");
  assert.equal(review("Y", "parca-2", "parca-1", make(brief.replace("50,1 × 13", "50,1 × 1"))).kind, "same-position");
  assert.equal(review("X", "parca-2", "parca-1", make(brief.replace("50,1 × 13", "-250 × 13"))).kind, "bounds");
  const applied = plan.applyPrimitivePlan(initial, x.plan);
  assert.equal(review("X", "parca-2", "parca-1", applied).kind, "limit");
  assert.equal(plan.applyPrimitivePlan(applied, x.plan), applied);
  assert.equal(plan.undoPrimitivePlan(applied).current, initial.current);
});

test("bounded portable history checks every snapshot and preserves the exact V1 format", async () => {
  const current = make();
  const verified = current.current;
  const long = { current: verified, past: [verified, verified, verified, verified, null] };
  const encoded = project.encodePrimitivePlanHistory(long);
  const file = value => new File([typeof value === "string" ? value : JSON.stringify(value)], "gecmis.json");
  const parsed = JSON.parse(encoded);
  assert.equal(parsed.snapshots.length, 3);
  assert.deepEqual((await project.readPrimitivePlanProject(file(encoded), plan.emptyPlanHistory())).restored.past.length, 3);
  assert.equal((await project.readPrimitivePlanProject(file(project.encodePrimitivePlanProject(verified)), current)).restored, undefined);
  for (const invalid of [{ ...parsed, snapshots: [null, parsed.parts] }, { ...parsed, snapshots: [] },
    { ...parsed, snapshots: [parsed.parts, parsed.parts, parsed.parts, parsed.parts] },
    { ...parsed, snapshots: [[[0, 9, 20, 20, 20, 0, 0, 0], ...parsed.parts.slice(1)]] },
    { ...parsed, snapshots: [[parsed.parts[0], parsed.parts[0]]] }, { ...parsed, transcript: "örnek" }]) {
    await assert.rejects(project.readPrimitivePlanProject(file(invalid), current));
  }
});

test("production Turkish controls stage, retire and undo one mirrored operation; actual downloads reopen", checkPrimitiveMirroredAssembly);
test("production project controls restore a mirror and its actual undo geometry from a local history copy", async () => {
  await checkPrimitivePortableAssembly();
});
