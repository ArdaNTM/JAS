import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneExportGate } from "../src/spatial/sceneExportGate.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { reviewCreativeGlb } from "../src/components/reviewedCreativeGlb.ts";

test("scene transitions, closed state and repeat selection cannot revive prepared or delayed bytes", () => {
  const gate = createSceneExportGate();
  assert.equal(gate.begin("first"), null);
  gate.select("first");
  const old = gate.begin("first");
  assert.equal(gate.begin("first"), null);
  assert.equal(gate.take(old), false);
  assert.equal(gate.ready(old), true);
  gate.select("second");
  assert.equal(gate.take(old), false);
  const stale = gate.begin("second");
  gate.select(null);
  gate.select("second");
  const current = gate.begin("second");
  assert.equal(gate.fail(stale), false);
  assert.equal(gate.ready(stale), false);
  assert.equal(gate.preparing(current), true);
  assert.equal(gate.ready(current), true);
  assert.equal(gate.take(current), true);
  assert.equal(gate.take(current), false);
});

test("the locally authored static GLB families retain preview support and only explicit current save can download", async () => {
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    for (const [model, title] of [
      ["house-v1", "Küçük modern mavi ev"], ["character-v1", "Yeşil karakter"], ["lamp-v1", "Mavi masa lambası"],
      ["toy-robot-v1", "Oyuncak robot"], ["room-v1", "Çalışma odası"], ["relief-v1", "Dekoratif duvar rozeti · sarı · altıgen"],
    ]) {
      const report = reviewCreativeGlb(await exportCreativeGlb(makeCreativeScene(model, title)));
      assert.ok(report.path.length, title);
      assert.ok(report.visible > 0 && report.triangles >= report.visible, title);
    }
    const source = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
    assert.match(source, /import\.meta\.env\.SSR \? useEffect : useLayoutEffect/);
    assert.match(source, /useSceneExportCommit\(\(\) => \{\s*exportGate\.select\(exportScene\)/);
    assert.match(source, /if \(!visibleGlb \|\| !exportGate\.take\(visibleGlb\.ticket\)\) return/);
    assert.match(source, /onClick=\{savePreparedGlb\}>Önizlenen GLB kopyasını indir/);
    assert.match(source, /GLB kopyasını önizle/);
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
});
