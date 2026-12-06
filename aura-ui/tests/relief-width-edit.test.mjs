import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { confirmReliefWidth, previewReliefWidth, startReliefWidth, undoReliefWidth } from "../src/components/reliefWidthEdit.ts";
import { naturalReliefWidth, reliefTitle } from "../src/components/decorativeRelief.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Box3, Vector3 } from "three";

test("bounded Turkish command previews without changing the model; stale or ambiguous input cannot apply", () => {
  const baseline = startReliefWidth(2);
  const review = previewReliefWidth(baseline, "Rölyefin genişliğini 2,5 model birimi yap.");
  assert.equal(review.width, 2.5);
  assert.equal(baseline.current, 2);
  for (const command of ["Rölyef genişliğini 2,5 mm yap", "2,5 model birimi yap", "Rölyefin genişliğini 3,21 model birimi yap", "Rölyefin genişliğini 2 model birimi yap", "Rölyefin genişliğini 2,5 model birimi yap. Kapat."]) assert.equal(previewReliefWidth(baseline, command), null);
  const applied = confirmReliefWidth(baseline, review);
  assert.equal(applied.current, 2.5);
  assert.equal(confirmReliefWidth(applied, review), applied);
  assert.deepEqual(undoReliefWidth(applied), baseline);
});

test("production GLBs reopen at the confirmed width then original width, preserving all three layer depths", async () => {
  const before = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const loader = new GLTFLoader();
    const roundtrip = async model => loader.parseAsync(await exportCreativeGlb(model), "");
    for (const outline of ["daire", "yaprak"]) {
      const profile = { outline, color: "mavi" };
      const baseline = startReliefWidth(naturalReliefWidth(profile));
      const applied = confirmReliefWidth(baseline, previewReliefWidth(baseline, "Rölyef genişliğini 2,5 model birimi yap"));
      const shapes = await Promise.all([applied, undoReliefWidth(applied)].map(state =>
        roundtrip(makeCreativeScene("relief-v1", reliefTitle(profile), undefined, state.current))));
      const size = part => new Box3().setFromObject(part, true).getSize(new Vector3());
      for (const [i, gltf] of shapes.entries()) {
        const model = gltf.scene.children[0];
        assert.equal(model.children.length, 3);
        assert.ok(Math.abs(size(model).x - [2.5, baseline.current][i]) < 0.00001);
        model.children.forEach((p, index) => assert.ok(Math.abs(size(p).z - [.14, .085, .12][index]) < 0.00001));
      }
    }
  } finally { if (before === undefined) delete globalThis.FileReader; else globalThis.FileReader = before; }
});

test("Turkish production editor and preview separate review from committing a width", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Editor, ReliefWidthPreview } = await server.ssrLoadModule("/src/components/ReliefWidthEditor.tsx");
    const history = startReliefWidth(2);
    const base = renderToStaticMarkup(createElement(Editor, { history }));
    assert.match(base, /Rölyef için Türkçe ölçü komutu/);
    assert.doesNotMatch(base, /Genişliği uygula/);
    const html = renderToStaticMarkup(createElement(ReliefWidthPreview, {
      proposal: previewReliefWidth(history, "Rölyefin genişliğini 2,5 model birimi yap"),
    }));
    assert.match(html, /2 → 2,5 model birimi/);
    const panel = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
    assert.match(panel, /makeModel\(modelId, target, toySceneState, reliefWidth, lampSceneState, deskRevision\.side\)/);
    assert.match(panel, /makeCreativeScene\(creative, target, toySceneState, reliefWidth, lampSceneState, deskRevision\.side\)/);
  } finally { await server.close(); }
});
