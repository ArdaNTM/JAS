import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { applyPrimitivePlan, emptyPlanHistory, reviewPrimitiveDuplicate, reviewPrimitivePlan, undoPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { scopeReviewedPrimitiveVoicePart, previewScopedPrimitiveVoicePart } from "../src/spatial/primitiveVoicePlan.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createVoiceOutputGate } from "../src/voice/voiceOutputGate.ts";

const blank = emptyPlanHistory();
const scene = applyPrimitivePlan(blank, reviewPrimitivePlan(blank,
  "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm\nsarı silindir 10 × 12 mm; merkez 22 × 0 × 0 mm"));
const spoken = "İkinci parçanın çapını on dört virgül beş milimetre yap.";

test("reviewed Turkish CAD edit and manual copy do not bypass gesture or mute fences", () => {
  const before = scopeReviewedPrimitiveVoicePart(scene, spoken);
  assert.equal(before.partId, "parca-2");
  const frames = [];
  const motion = createSceneGestureMotion(frame => frames.push(frame));
  const voice = createVoiceOutputGate();
  voice.setEnabled(false);
  assert.equal(motion.observe({ yaw: .2, pitch: .14, selection: null, lost: false }, 0), true);
  assert.equal(frames.length, 0);
  assert.equal(motion.advance(80), true);
  assert.ok(Math.hypot(frames[0].yaw, frames[0].pitch) <= .06 + Number.EPSILON);
  assert.equal(motion.observe({ yaw: 0, pitch: 0, selection: null, lost: true }, 81), false);
  assert.equal(motion.advance(88), false);
  assert.equal(frames.length, 1);
  assert.equal(voice.acceptsAudio(), false);
  const review = previewScopedPrimitiveVoicePart(scene, before);
  assert.equal(scene.current[1].dimensions[0], 10);
  const edited = applyPrimitivePlan(scene, review);
  const copy = reviewPrimitiveDuplicate(edited, "parca-2", ["-7,25", "32", "18,5"]);
  assert.equal(copy.newId, "parca-3");
  const expanded = applyPrimitivePlan(edited, copy.plan);
  assert.deepEqual(expanded.current.map(part => part.dimensions[0]), [20, 14.5, 14.5]);
  assert.equal(previewScopedPrimitiveVoicePart(expanded, before), null);
  assert.equal(undoPrimitivePlan(expanded).current, edited.current);
  voice.setEnabled(true);
  assert.equal(voice.acceptsAudio(), false);
  assert.equal(voice.dispatch(), true);
  assert.equal(voice.acceptsAudio(), true);
});

test("production scene, CAD and voice review render together without starting a device or sending a task", async () => {
  const [{ createElement, Fragment }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const windowBefore = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Model } = await vite.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const { default: Cad } = await vite.ssrLoadModule("/src/components/LocalPrimitivePlan.tsx");
    const { default: Review } = await vite.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const forbidden = () => assert.fail("SSR cannot send a task, operate a device or apply geometry");
    const render = (text, primitiveRevisionBase) => renderToStaticMarkup(createElement(Fragment, null,
      createElement(Model, { active: true, target: "Mavi ev", modelId: "house-v1", onInspect: forbidden }),
      createElement(Cad, { appliedHistory: scene, onHistoryChange: forbidden }),
      createElement(Review, { pending: { text, source: "microphone" }, primitiveRevisionBase,
        blocked: false, chatDraft: "", taskDraft: "", onChat: forbidden, onTask: forbidden,
        onDiscard: forbidden, onShortcut: forbidden, onPrimitivePartPreview: forbidden })));
    const reviewRegion = html => {
      const start = html.indexOf('aria-label="Ses metnini incele"');
      assert.ok(start >= 0);
      return html.slice(start);
    };
    const html = render(spoken, scene);
    assert.match(html, /aria-describedby="[^"]+" tabindex="0"/);
    assert.match(reviewRegion(html), /Parça değişikliğini önizle/);
    assert.match(html, /Seçili parçanın kopyasını ekle/);
    assert.doesNotMatch(html, /Kopyayı modele ekle|<video/);
    assert.doesNotMatch(reviewRegion(render(spoken, null)), /Parça değişikliğini önizle/);
    const place = "İkinci parçanın merkezini otuz çarpı otuz çarpı eksi sıfır virgül beş milimetre yap.";
    assert.match(reviewRegion(render(place, scene)), /Parça değişikliğini önizle/);
    assert.doesNotMatch(reviewRegion(render(place.replace("milimetre", "santimetre"), scene)), /Parça değişikliğini önizle/);
    assert.match(render("Ajandamı göster", scene), /Yerel kısayol: Ajandamı göster/);
  } finally {
    if (windowBefore === undefined) delete globalThis.window; else globalThis.window = windowBefore;
    await vite.close();
  }
});
