import test from "node:test";
import assert from "node:assert/strict";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { reviewPrimitivePlan, reviewPrimitivePart, emptyPlanHistory, applyPrimitivePlan, undoPrimitivePlan, makePrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { encodePrimitivePlanProject, readPrimitivePlanProject } from "../src/spatial/primitivePlanProject.ts";

const blueprint = "mavi kutu 40 × 20 × 30 mm; merkez 0 × 10 × 0 mm\nmavi kutu 30 × 20 × 30 mm; merkez 65 × 10 × 0 mm\nsarı silindir 20 × 25 mm; merkez -5 × 32,5 × 0 mm";
function initial() { const blank = emptyPlanHistory(); return applyPrimitivePlan(blank, reviewPrimitivePlan(blank, blueprint)); }

test("numbered selection disambiguates identically colored boxes; edited dimensions, overlap and history are fenced", () => {
  const before = initial();
  const review = reviewPrimitivePart(before, "parca-2", "GENİŞLİK 38,5 mm");
  assert.ok(review);
  assert.equal(before.current[1].dimensions[0], 30);
  assert.deepEqual(review.next[1].dimensions, [38.5, 20, 30]);
  assert.deepEqual(reviewPrimitivePart(before, "parca-2", "genişliğini 38,5 milimetre yap").next, review.next);
  assert.equal(review.next[0], before.current[0]);
  assert.equal(review.next[2], before.current[2]);
  const after = applyPrimitivePlan(before, review);
  const undo = undoPrimitivePlan(after);
  assert.equal(undo.current, before.current);
  assert.equal(applyPrimitivePlan(undo, review), undo);
  for (const [id, input] of [
    ["parca-2", "x merkezi 20 mm"], ["parca-2", "genişlik 201 mm"], ["parca-2", "x merkezi -251 mm"],
    ["parca-2", "çap 24 mm"], ["parca-3", "derinlik 24 mm"], ["parca-3", "x merkezi -5 mm"],
    ["parca-3", "x merkezi 0 cm"], ["parca-3", "x merkezi 80 mm ve çap 24 mm"],
    ["parca-3", "\nx merkezi 80 mm"], ["parca-4", "yükseklik 25 mm"],
  ]) assert.equal(reviewPrimitivePart(before, id, input), null, id + ": " + input);
  assert.deepEqual(reviewPrimitivePart(before, "parca-3", "çap 24 milimetre").next[2].dimensions, [24, 25, 24]);
});

test("portable project preserves selected part identity and GLTFLoader sees exactly the targeted edit", async () => {
  const before = initial();
  const after = applyPrimitivePlan(before, reviewPrimitivePart(before, "parca-2", "x merkezi 70,25 mm"));
  const blank = emptyPlanHistory();
  const file = new File([encodePrimitivePlanProject(after.current)], "parcalar.json");
  const imported = applyPrimitivePlan(blank, (await readPrimitivePlanProject(file, blank)).review);
  const next = reviewPrimitivePart(imported, "parca-2", "derinlik 44 mm");
  assert.ok(next);
  assert.equal(next.next[0], imported.current[0]);
  assert.equal(next.next[2], imported.current[2]);
  const prior = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  const measure = value => Math.round(value * 1e6) / 1e3;
  try {
    for (const [history, x] of [[imported, 70.25], [undoPrimitivePlan(after), 65]]) {
      const group = makePrimitivePlan(history.current);
      try {
        const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(group), "");
        const parts = scene.children[0].children;
        assert.deepEqual(parts.map(part => part.userData.primitivePartId), ["parca-1", "parca-2", "parca-3"]);
        assert.deepEqual(parts.map(part => measure(part.position.x)), [0, x, -5]);
      } finally { group.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } }); }
    }
  } finally { if (prior === undefined) delete globalThis.FileReader; else globalThis.FileReader = prior; }
});
