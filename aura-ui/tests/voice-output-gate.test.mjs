import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createVoiceOutputGate } from "../src/voice/voiceOutputGate.ts";

test("muted audio cannot arrive or dispatch, and re-enabling waits for a new speech dispatch", () => {
  const gate = createVoiceOutputGate();
  assert.equal(gate.acceptsAudio(), true);
  assert.equal(gate.setEnabled(false), true);
  assert.equal(gate.acceptsAudio(), false);
  assert.equal(gate.dispatch(), false);
  assert.equal(gate.setEnabled(false), false);
  assert.equal(gate.setEnabled(true), true);
  assert.equal(gate.acceptsAudio(), false);
  assert.equal(gate.dispatch(), true);
  assert.equal(gate.acceptsAudio(), true);
});

test("HUD mute precedes UI repaint; the full-duplex gate runs before decoding and before the speech request", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const hook = read("../src/voice/useFullDuplexAura.ts");
  const app = read("../src/App.tsx");
  assert.match(app, /fullDuplex\.setOutputEnabled\(enabled\);\s*if \(!enabled\) window\.dispatchEvent\(new Event\("aura:voice-mute"\)\);\s*setSpeechEnabled\(enabled\)/);
  assert.match(app, /aria-label="Yanıt sesi"/);
  assert.match(hook, /setEnabled\(enabled\) && !enabled\) void interrupt\(false\)/);
  assert.match(hook, /outputGate\.current\.dispatch\(\)\) return false;[\s\S]*?postJson<[^>]*>\("\/api\/speech\/sessions\/speak"/);
  assert.match(hook, /!outputGate\.current\.acceptsAudio\(\)\) return;[\s\S]*?decodeBase64\(encoded, mimeType\)/);
  assert.match(hook, /epoch !== playbackEpoch\.current \|\| !outputGate\.current\.enabled\(\)\) return;\s*if \(reply\.degraded\)/);
});

test("actual Turkish voice panel distinguishes muted response from an open microphone", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/FullDuplexPanel.tsx");
    const voice = { active: true, conversationActive: true, message: "", notices: [
      { id: "local", message: "Yerel örnek", timestamp: "2026-12-05T05:30:00Z" },
    ] };
    const muted = renderToStaticMarkup(createElement(Panel, { voice, goal: "", outputEnabled: false }));
    assert.match(muted, /Yanıt sesi kapalı. Metin yanıtları devam eder. Mikrofonun durumu değişmedi./);
    assert.match(muted, /MİKROFON AÇIK/);
    assert.match(muted, /<button type="button" disabled=""[^>]*>\s*SESLENDİR/);
    const enabled = renderToStaticMarkup(createElement(Panel, { voice, goal: "", outputEnabled: true }));
    assert.doesNotMatch(enabled, /Yanıt sesi kapalı/);
    assert.doesNotMatch(enabled, /<button type="button" disabled=""[^>]*>\s*SESLENDİR/);
  } finally { await server.close(); }
});
