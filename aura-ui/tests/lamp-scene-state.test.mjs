import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { changeLamp, lampRenderStyle, lampSceneKey, parseLampDesign } from "../src/components/lampDesign.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { previewLampPlanes } from "../src/components/lampSectionProfile.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

const typed = "Gövde çubuğunun uzunluğunu 1,40 model birimi yap";
const staleHeading = "Masa lambası · yeşil · ölçek %80";
const initial = () => changeLamp(null, parseLampDesign("Bir mavi masa lambası tasarla"));
const state = history => ({ modelId: "lamp-v1", design: history.current });
const assembly = history => changeLamp(history, parseLampDesign("Lambanın parçalarını ayır"));

test("reviewed Turkish edits, viewport builder and independent GLB measure the same typed revision despite a stale title", async () => {
  const draft = stageVoiceReview(null, "Gövde çubuğunun uzunluğunu 1,04 model birimi yap", "microphone");
  assert.notDeepEqual(parseLampDesign(draft.text), parseLampDesign(typed));
  const reviewed = appendReviewedText("", { ...draft, text: typed }.text);
  const a = changeLamp(initial(), parseLampDesign(typed));
  const b = changeLamp(initial(), parseLampDesign(reviewed));
  assert.deepEqual(b, a);
  const after = assembly(b);
  const before = changeLamp(after, parseLampDesign("Geri al"));
  const baseline = changeLamp(before, parseLampDesign("Geri al"));
  assert.equal(lampSceneKey(state(after)), lampSceneKey(state({ current: { ...after.current } })));
  assert.notEqual(lampSceneKey(state(after)), lampSceneKey(state(before)));
  assert.notEqual(lampSceneKey(state(before)), lampSceneKey(state(baseline)));
  assert.equal(lampRenderStyle(staleHeading, state(after)).color, 0x327cc3);
  assert.equal(lampRenderStyle(staleHeading, { modelId: "lamp-v1", design: { ...after.current, bodyLength: NaN } }).bodyLength, 1.24);
  assert.equal(previewLampPlanes(staleHeading, state(after)), null);
  assert.equal(previewLampPlanes(staleHeading, state(before)), null, "longer stem intersects the base plane");
  assert.equal(previewLampPlanes(staleHeading, state(baseline))[1].y, 0);
  assert.equal(previewLampPlanes(staleHeading, state(baseline))[0].y, -.84);
  assert.notEqual(previewLampPlanes(staleHeading)[0].y, -.84);

  const prior = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const loader = new GLTFLoader();
    const length = root => {
      const meshes = [];
      root.traverse(node => { if (node.isMesh && node.userData.lampElementId === "lamba-govde-cubuk") meshes.push(node); });
      assert.equal(meshes.length, 1);
      root.updateMatrixWorld(true);
      return new Box3().setFromObject(meshes[0], true).getSize(new Vector3()).y;
    };
    for (const [history, expected, offset] of [[after, 1.4, .72], [before, 1.4, 0], [baseline, 1.24, 0]]) {
      const viewport = makeCreativeScene("lamp-v1", staleHeading, undefined, undefined, state(history));
      assert.ok(Math.abs(length(viewport) - expected) < 1e-6);
      const { scene } = await loader.parseAsync(await exportCreativeGlb(viewport), "");
      assert.ok(Math.abs(length(scene) - expected) < 1e-6);
      assert.ok(Math.abs(scene.getObjectByName("Gövde").position.x - offset) < 1e-6);
    }
  } finally { if (prior === undefined) delete globalThis.FileReader; else globalThis.FileReader = prior; }
});

test("production HUD and section controls gate STL and section measurement by typed state rather than a legacy label", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Scene } = await vite.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const { default: Controls } = await vite.ssrLoadModule("/src/components/LampHorizontalSection.tsx");
    const props = { target: staleHeading, modelId: "lamp-v1", active: true };
    const lampSceneState = state(assembly(initial()));
    const typed = renderToStaticMarkup(createElement(Scene, { ...props, lampSceneState }));
    assert.match(typed, /<h2>Masa lambası · mavi · ölçek %100 · parçalar ayrı<\/h2>/);
    assert.doesNotMatch(typed, /STL olarak indir/);
    const legacy = renderToStaticMarkup(createElement(Scene, props));
    assert.match(legacy, /STL olarak indir/);
    assert.match(renderToStaticMarkup(createElement(Controls, { target: staleHeading, blocked: false, lampSceneState })),
      /disabled=""[^>]*>Üç yatay kesiti ölç/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /lampSceneState=\{hologramModelId === "lamp-v1" \? lampSceneState : undefined\}/);
    assert.doesNotMatch(app, /setHologramTarget\(lampDesignTitle/);
  } finally {
    if (priorWindow === undefined) delete globalThis.window; else globalThis.window = priorWindow;
    await vite.close();
  }
});
