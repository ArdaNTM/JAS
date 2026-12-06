import test from "node:test";
import assert from "node:assert/strict";
import { applyPrimitivePlan, emptyPlanHistory, reviewPrimitivePart, reviewPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { previewScopedPrimitiveVoicePart, scopeReviewedPrimitiveVoicePart } from "../src/spatial/primitiveVoicePlan.ts";

const initial = emptyPlanHistory();
const scene = applyPrimitivePlan(initial, reviewPrimitivePlan(initial,
  "mavi kutu 20 × 16 × 12 mm; merkez -30 × -30 × 0 mm\nsarı kutu 20 × 16 × 12 mm; merkez 30 × -30 × 0 mm"));

test("atomic center accepts exactly three ordered millimetre positions and changes no dimensions", () => {
  for (const bad of ["merkezini 30 × -30 × 0 mm yap", "merkezini 30 × 30 mm yap", "merkezini 30 × 30 × 0 × 0 mm yap",
    "merkezini 30 × 30 × 0 cm yap", "merkezini 251 × 30 × 0 mm yap", "merkezini -30 × -30 × 0 mm yap",
    "merkezini 30 × 30 × 0 mm yap ve gönder", "merkezini 30 × 30 × 0 mm yapma"]) {
    assert.equal(reviewPrimitivePart(scene, "parca-1", bad), null, bad);
  }
  const typed = reviewPrimitivePart(scene, "parca-1", "merkezini 30,25 × 30 × −0,5 mm yap");
  assert.deepEqual(typed.next[0].center, [30.25, 30, -.5]);
  assert.equal(typed.next[0].dimensions, scene.current[0].dimensions);
  assert.equal(typed.next[1], scene.current[1]);
  const voice = scopeReviewedPrimitiveVoicePart(scene,
    "Birinci parçanın merkezini otuz virgül yirmi beş çarpı otuz çarpı eksi sıfır virgül beş milimetre yap.");
  assert.deepEqual(previewScopedPrimitiveVoicePart(scene, voice), typed);
  assert.equal(previewScopedPrimitiveVoicePart({ ...scene }, voice), null);
  assert.equal(scopeReviewedPrimitiveVoicePart(scene, "Mavi kutunun merkezini otuz çarpı otuz çarpı sıfır milimetre yap"), null);
  assert.equal(scopeReviewedPrimitiveVoicePart(scene, "Birinci parçanın merkezini otuz çarpı otuz milimetre yap"), null);
  assert.equal(scopeReviewedPrimitiveVoicePart(scene, "Birinci parçanın merkezini otuz çarpı otuz çarpı sıfır milimetre yapma"), null);
});
