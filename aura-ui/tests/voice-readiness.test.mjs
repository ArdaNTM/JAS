import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transcriptWake } from "../src/voice/transcriptWake.ts";

test("voice readiness and wake opt-in precede creating the remote session, and microphone capture follows", () => {
  const controller = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  const start = controller.slice(controller.indexOf("const start ="), controller.indexOf("const stop ="));
  assert.match(start, /wakeMode: false \| "sherpa" \| "transcript" = false/);
  const review = start.indexOf("await getVoiceReadiness()");
  const consent = start.indexOf('health.sherpa_onnx.available && wakeMode !== "sherpa"');
  const server = start.indexOf('postJson("/api/speech/sessions"');
  const mic = start.indexOf("getUserMedia(");
  assert.ok(review >= 0 && review < consent && consent < server && server < mic);
});

test("wake feedback comes from the current session's PCM reply, not the general SSE feed", () => {
  const controller = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  assert.doesNotMatch(controller, /event\.event === "SpeechWakeDetected"/);
  assert.match(controller, /if \(!isCurrentPcm\(\)\) return;\s+if \(result\.wake_detected\) \{\s+setWakeDetected\(true\);/);
  assert.match(controller, /if \(!isCurrentPcm\(\)\) return;\s+const text = readLocalVoiceTurn\(result\.transcript\)/);
});


test("local Hey AURA matches an exact standalone phrase, then one bounded draft", () => {
  const inactive = { armedUntil: 0, detected: false, draft: "" };
  for (const phrase of ["aura", "hey orada", "hey auraya", "hey aura sistemi kapat", "şarkıda hey aura diyor"]) {
    assert.deepEqual(transcriptWake(phrase, 0, 1000), inactive);
  }
  assert.deepEqual(transcriptWake(" HEY AURA! ", 0, 1000), { armedUntil: 13000, detected: true, draft: "" });
  assert.deepEqual(transcriptWake("Bugün nasılsın?", 13000, 12000), { ...inactive, draft: "Bugün nasılsın?" });
  assert.deepEqual(transcriptWake("Bugün nasılsın?", 13000, 13000), inactive);
  assert.deepEqual(transcriptWake("başka bir komut", 0, 12500), inactive);
});

test("continuous chat opt-in is separate from wake, local-ready, and revoked on stop", () => {
  const panel = readFileSync(new URL("../src/FullDuplexPanel.tsx", import.meta.url), "utf8");
  const controller = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  const conversation = panel.indexOf("function startConversation");
  const optIn = panel.slice(conversation, panel.indexOf("\n  return (", conversation));
  assert.match(optIn, /window\.confirm/);
  assert.match(optIn, /voice\.start\(false, true\)/);
  assert.match(controller, /autoConversation = false/);
  const localReady = controller.indexOf("health.local_conversation_available !== true");
  const start = controller.indexOf('postJson("/api/speech/sessions"');
  assert.ok(localReady >= 0 && localReady < start);
  assert.match(controller, /onTranscriptRef\.current\(text, false\)/);
  assert.match(controller, /speakingRef\.current.*conversationQuietUntil/);
  assert.match(controller, /conversationRef\.current = false;\s+setConversationActive\(false\);\s+window\.dispatchEvent/);
});

test("manual continuous interruption keeps the microphone session and drops stale playback", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const controller = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  const interrupt = controller.slice(controller.indexOf("const interruptAndListen"), controller.indexOf("  useEffect", controller.indexOf("const interruptAndListen")));
  assert.match(interrupt, /!conversationRef\.current \|\| !sessionIdRef\.current/);
  assert.match(interrupt, /manualPlaybackBlocked\.current = true/);
  assert.match(interrupt, /performance\.now\(\) \+ 350/);
  assert.match(interrupt, /await interrupt\(\)/);
  assert.doesNotMatch(interrupt, /stop\(|getUserMedia|executeDirective/);
  assert.match(controller, /data\.session_id !== id \|\| manualPlaybackBlocked\.current/);
  assert.match(controller, /playbackEpoch\.current === epoch && sessionIdRef\.current === id/);
  assert.match(controller, /if \(sessionIdRef\.current && data\.session_id === sessionIdRef\.current\) stopPlayer\(\)/);
  assert.match(app, /onClick=\{\(\) => void fullDuplex\.interruptAndListen\(\)\}>Kes ve dinle/);
});
