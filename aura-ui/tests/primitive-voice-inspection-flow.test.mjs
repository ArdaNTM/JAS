import test from "node:test";
import assert from "node:assert/strict";
import { Box3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { stageVoiceReview } from "../src/voice/reviewTranscript.ts";
import { applyPrimitivePlan, emptyPlanHistory, makePrimitivePlan, reviewPrimitivePlan, undoPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { inspectPrimitivePair } from "../src/spatial/primitivePairInspection.ts";
import { previewScopedPrimitiveVoicePart, scopeReviewedPrimitiveVoicePart } from "../src/spatial/primitiveVoicePlan.ts";

const round = value => Math.round(value * 1000) / 1000;
const dispose = object => object.traverse(node => {
  if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); }
});

test("corrected Turkish ordinal → confirmation → live revision pair measurement → independent GLB and undo", async t => {
  const priorReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  t.after(() => { if (priorReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = priorReader; });
  const blank = emptyPlanHistory();
  const before = applyPrimitivePlan(blank, reviewPrimitivePlan(blank, [
    "mavi kutu 20 × 12 × 10 mm; merkez 0 × 0 × 0 mm",
    "sarı silindir 10 × 12 mm; merkez 22 × 12 × 0 mm",
    "mavi kutu 10 × 8 × 10 mm; merkez 22 × 22 × 18 mm",
  ].join("\n")));
  const transcript = stageVoiceReview(null, "İkinci parçanın çapını on dört santimetre yap.", "microphone");
  assert.equal(scopeReviewedPrimitiveVoicePart(before, transcript.text), null);
  const corrected = transcript.text.replace("santimetre", "milimetre");
  const draft = scopeReviewedPrimitiveVoicePart(before, corrected);
  assert.equal(draft.partId, "parca-2");
  const preview = previewScopedPrimitiveVoicePart(before, draft);
  const measure = current => round(inspectPrimitivePair(current, "parca-1", "parca-2").relation.boxDistance);
  assert.equal(measure(before.current), 7, "preview must not change the applied pair report");
  const after = applyPrimitivePlan(before, preview);
  assert.equal(measure(after.current), 5);
  assert.equal(after.current[0], before.current[0]);
  assert.equal(after.current[2], before.current[2]);
  assert.equal(previewScopedPrimitiveVoicePart(after, draft), null, "stale voice revision");
  const undone = undoPrimitivePlan(after);
  assert.equal(measure(undone.current), 7);
  assert.equal(previewScopedPrimitiveVoicePart(undone, draft), null, "undo is a distinct revision");
  assert.equal(applyPrimitivePlan(undone, preview), undone);
  for (const [history, gap, diameter] of [[after, 5, 14], [undone, 7, 10]]) {
    const mesh = makePrimitivePlan(history.current);
    const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(mesh), "");
    try {
      const byId = new Map();
      scene.traverse(node => { if (node.isMesh) byId.set(node.userData.primitivePartId, new Box3().setFromObject(node, true)); });
      assert.deepEqual([...byId.keys()], ["parca-1", "parca-2", "parca-3"]);
      const first = byId.get("parca-1"), second = byId.get("parca-2");
      assert.equal(round((second.min.x - first.max.x) * 1000), gap);
      assert.equal(round((second.max.x - second.min.x) * 1000), diameter);
    } finally { dispose(mesh); dispose(scene); }
  }
});
