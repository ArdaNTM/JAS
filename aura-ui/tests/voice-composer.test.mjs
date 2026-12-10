import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { appendReviewedText, composerSubmitKey } from "../src/voice/reviewTranscript.ts";

test("reviewed Turkish notes preserve paragraph breaks and do not overwrite a separate draft", () => {
  const spoken = "Toplantıya hazırlan.\n\n- Çizimi aç.\n- Ölçüleri yaz.";
  assert.equal(appendReviewedText("Önce notları oku.", spoken), "Önce notları oku.\n" + spoken);
  assert.equal(appendReviewedText(spoken, "Bunları sakla."), spoken + "\nBunları sakla.");
  assert.equal(appendReviewedText("a".repeat(3990), "Satır\nSatır"), null);
});

test("plain Enter keeps old submit; Shift, IME confirmation, and repeat cannot send", () => {
  const event = { key: "Enter", keyCode: 13, isComposing: false, shiftKey: false, ctrlKey: false, altKey: false,
    metaKey: false, repeat: false };
  assert.equal(composerSubmitKey(event), true);
  for (const blocked of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { repeat: true },
    { ctrlKey: true }, { altKey: true }, { metaKey: true }, { key: "Tab" }]) {
    assert.equal(composerSubmitKey({ ...event, ...blocked }), false);
  }
  const input = readFileSync(new URL("../src/components/AuraVoiceComposer.tsx", import.meta.url), "utf8");
  assert.match(input, /composerSubmitKey\(event\.nativeEvent\)[\s\S]*requestSubmit\(\)/);
  assert.doesNotMatch(input, /fetch\(|executeDirective|postJson/);
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<form className="astral-command" onSubmit=\{handleSubmit\}>[\s\S]*<AuraVoiceComposer/);
});

test("the production composer renders the exact reviewed multiline text and correct Turkish workspace label", async () => {
  const { createServer } = await import("vite");
  const { createElement, createRef } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Composer } = await server.ssrLoadModule("/src/components/AuraVoiceComposer.tsx");
    const render = (mode, blocked) => renderToStaticMarkup(createElement(Composer, {
      mode, blocked, sceneOpen: true, value: "Selam\n\nİkinci satır", inputRef: createRef(), onChange() {},
    }));
    assert.match(render("task", false), /<textarea[^>]*aria-label="AURA görev taslağı"[^>]*aria-describedby="aura-composer-key-help aura-scene-command-help"[^>]*>Selam\n\nİkinci satır<\/textarea>/);
    const pending = render("chat", true);
    assert.match(pending, /<textarea[^>]*aria-label="AURA sohbet mesajı"[^>]*readonly=""/);
    assert.doesNotMatch(pending, /<textarea[^>]*\bdisabled(?:=|\s|>)/);
    assert.match(pending, /İşlem sürüyor\..*Escape ile yazı panelini gizleyebilirsin\./);
  } finally { await server.close(); }
});
