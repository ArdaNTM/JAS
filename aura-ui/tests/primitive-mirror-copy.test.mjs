import test from "node:test";
import assert from "node:assert/strict";
import * as voice from "../src/spatial/primitiveVoicePlan.ts";
import * as plan from "../src/spatial/localPrimitivePlan.ts";
import * as project from "../src/spatial/primitivePlanProject.ts";
import { checkPrimitiveMirroredAssembly, checkPrimitivePortableAssembly, checkPrimitiveRelativeAxis, checkPrimitiveQuarterTurnHistory } from "../benchmarks/primitive-assembly-evidence.mjs";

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

test("relative translation uses hundredths and refuses zero, final overlap or out-of-range placement", () => {
  const initial = make(brief.replace("50,1 × 13 × -4,25", "50,1 × 12 × -4,25"));
  const move = (axis, raw, id = "parca-2") => plan.reviewPrimitiveAxisOffset(initial, id, axis, raw);
  const review = move("X", "−3,17");
  assert.equal(review.kind, "ready");
  assert.deepEqual(review.plan.next[1].center, [46.93, 12, -4.25]);
  assert.equal(review.plan.next[0], initial.current[0]);
  assert.equal(review.plan.next[2], initial.current[2]);
  assert.deepEqual(move("Y", "+0,01").plan.next[1].center, [50.1, 12.01, -4.25]);
  assert.deepEqual(move("Z", "+0,01").plan.next[1].center, [50.1, 12, -4.24]);
  assert.equal(move("X", "0").kind, "unchanged");
  assert.equal(move("X", "0,001").kind, "offset");
  assert.equal(move("X", "-43,85").kind, "overlap");
  assert.equal(move("X", "200").kind, "bounds");
  assert.equal(move("Q", "1").kind, "selection");
});

test("relative Turkish grammar requires one selected part, explicit axis and millimetres", () => {
  const parse = voice.parsePrimitiveAxisOffsetText;
  assert.deepEqual(parse("Hey AURA, lütfen seçili parçayı X ekseninde eksi üç virgül on yedi milimetre kaydır."), { axis: "X", distance: "-3,17" });
  assert.deepEqual(parse("Seçili parçayı Y ekseninde artı 0,01 mm taşı"), { axis: "Y", distance: "0,01" });
  for (const command of ["ikinci parçayı X ekseninde 2 mm kaydır", "seçili parçayı X ve Y ekseninde 2 mm kaydır",
    "seçili parçayı X ekseninde 2 cm kaydır", "seçili parçayı X ekseninde 0 mm kaydır",
    "seçili parçayı X ekseninde artı eksi 2 mm kaydır", "seçili parçayı X ekseninde 2 mm kaydır ve sil"])
    assert.equal(parse(command), null);
});

test("production offset requires a scoped Turkish review; reopened GLBs show translation and undo", async () => {
  await checkPrimitiveRelativeAxis();
});

test("quarter-turn swaps only two box extents and denies overlap, cylinders and no-op axes", () => {
  const initial = make();
  const id = "parca-1";
  for (const [axis, expected] of [["X", [30, 20, 14]], ["Y", [20, 14, 30]], ["Z", [14, 30, 20]]]) {
    const turn = plan.reviewPrimitiveQuarterTurn(initial, id, axis);
    assert.equal(turn.kind, "ready");
    assert.deepEqual(turn.after, expected);
    assert.equal(turn.plan.next[0].center, initial.current[0].center);
    assert.equal(turn.plan.next[1], initial.current[1]);
  }
  assert.equal(plan.reviewPrimitiveQuarterTurn(initial, "parca-2", "X").kind, "selection");
  assert.equal(plan.reviewPrimitiveQuarterTurn(initial, id, "bad").kind, "selection");
  assert.equal(plan.reviewPrimitiveQuarterTurn(make(brief.replace("30 × 14 × 20", "30 × 20 × 20")), id, "X").kind, "unchanged");
  assert.equal(plan.reviewPrimitiveQuarterTurn(make([
    "Mavi kutu 30 × 14 × 20 mm; merkez 6,25 × 1 × 0 mm",
    "Yeşil kutu 8 × 8 × 10 mm; merkez 6,25 × 19 × 0 mm",
  ].join("\n")), id, "Z").kind, "overlap");
});

test("Turkish quarter-turn grammar demands a selected box, named axis and exact angle", () => {
  const parse = voice.parsePrimitiveQuarterTurnText;
  assert.equal(parse("Hey AURA, lütfen seçili kutuyu Y ekseninde doksan derece döndür."), "Y");
  assert.equal(parse("Seçili kutuyu X ekseninde 90° döndür"), "X");
  assert.equal(parse("Seçili kutuyu Z ekseninde çeyrek tur döndür"), "Z");
  for (const command of [
    "Kutuyu 90 derece döndür", "Seçili kutuyu 90 derece döndür",
    "Seçili silindiri Y ekseninde 90 derece döndür", "Seçili kutuyu Y ve Z ekseninde 90 derece döndür",
    "Seçili kutuyu X ekseninde 45 derece döndür", "Seçili kutuyu X ekseninde -90 derece döndür",
    "Seçili kutuyu Y ekseninde 90 derece döndür ve kaydet", "Seçili kutuyu Y ekseninde 90 derece döndürme",
    "Seçili kutuyu X ekseninde 90 derece\ndöndür", "Seçili kutuyu X ekseninde 90 derece döndü\u202Er",
  ]) assert.equal(parse(command), null, command);
});

test("production quarter-turn and portable undo reopen exact independent GLBs", checkPrimitiveQuarterTurnHistory);
