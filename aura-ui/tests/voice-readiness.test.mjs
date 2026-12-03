import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("voice readiness and wake opt-in precede creating the remote session, and microphone capture follows", () => {
  const controller = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  const start = controller.slice(controller.indexOf("const start ="), controller.indexOf("const stop ="));
  assert.match(start, /allowWake = false/);
  const review = start.indexOf("await getVoiceReadiness()");
  const consent = start.indexOf("health.sherpa_onnx.available && !allowWake");
  const server = start.indexOf('postJson("/api/speech/sessions"');
  const mic = start.indexOf("getUserMedia(");
  assert.ok(review >= 0 && review < consent && consent < server && server < mic);
  assert.match(controller, /session && data.session_id === session && pcmModeRef.current/);
});
