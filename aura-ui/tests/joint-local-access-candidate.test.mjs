import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

test("the joint candidate renders the actual Turkish workspace without an account or media call", async () => {
  const { createElement, createRef } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const windowBefore = globalThis.window;
  const fetchBefore = globalThis.fetch;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    globalThis.fetch = () => assert.fail("Rendering must not send requests");
    const { default: App } = await server.ssrLoadModule("/src/App.tsx");
    const { default: Composer } = await server.ssrLoadModule("/src/components/AuraVoiceComposer.tsx");
    const { default: Panel } = await server.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const { default: Review } = await server.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const initial = renderToStaticMarkup(createElement(App));
    assert.match(initial, /AURA sohbet mesajı/);
    const openSceneView = renderToStaticMarkup(createElement("main", null,
      createElement(Panel, { active: true, target: "Mavi ev", modelId: "house-v1" }),
      createElement(Composer, { mode: "task", blocked: false, sceneOpen: true,
        value: "Evi incele.\n\nÖlçüleri karşılaştır.", inputRef: createRef(), onChange() {} }),
      createElement(Review, { pending: { text: "Ajandamı göster", source: "microphone" },
        blocked: false, chatDraft: "", taskDraft: "" })));
    assert.match(openSceneView, /Etkileşimli 3B model:[^>]+tabindex="0"/i);
    assert.match(openSceneView, /3B çizim ölçümü/);
    assert.match(openSceneView, /AURA görev taslağı[^>]*>Evi incele\.\n\nÖlçüleri karşılaştır\./);
    assert.match(openSceneView, /Yerel kısayol: Ajandamı göster/);
    assert.doesNotMatch(openSceneView, /<video|Kenar kontrastı/);
  } finally {
    if (windowBefore === undefined) delete globalThis.window;
    else globalThis.window = windowBefore;
    globalThis.fetch = fetchBefore;
    await server.close();
  }
});
