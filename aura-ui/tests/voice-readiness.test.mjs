import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transcriptWake } from "../src/voice/transcriptWake.ts";

test("legacy and negotiated acoustic start both check exact readiness before microphone capture", () => {
  const controller = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  const start = controller.slice(controller.indexOf("const start ="), controller.indexOf("const stop ="));
  assert.match(start, /wakeMode: false \| "sherpa" \| "transcript" = false/);
  const review = start.indexOf("await getVoiceReadiness()");
  const consent = start.indexOf('health.sherpa_onnx.available && wakeMode !== "sherpa"');
  const server = start.indexOf('"/api/speech/sessions",');
  const mic = start.indexOf("getUserMedia(");
  assert.ok(review >= 0 && review < consent && consent < server && server < mic);
  assert.match(start,/const health = acousticConversation \? null : await getVoiceReadiness\(\)/);
  assert.match(start.slice(server,mic),/acknowledged\.session_id !== id \|\| acknowledged\.acoustic_chat !== true/);
  assert.match(start.slice(server,mic),/acknowledged\.acoustic_start_ready === undefined[\s\S]*?await getVoiceReadiness\(\)[\s\S]*?legacy\.sherpa_onnx\.wake_phrase !== "Hey AURA"/);
  assert.match(start.slice(server,mic),/else if \(acknowledged\.acoustic_start_ready !== 1 \|\| acknowledged\.state !== "listening"\s*\|\| acknowledged\.pcm_batch_max !== 3\)/);
});

test("wake feedback comes from the current session's PCM reply, not the general SSE feed", () => {
  const controller = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  assert.doesNotMatch(controller, /event\.event === "SpeechWakeDetected"/);
  assert.match(controller, /const currentCapture = \(\) => !pcmRetired && sessionIdRef\.current === id && pcmModeRef\.current/);
  assert.match(controller, /const belongsToCapture = \(\) => currentCapture\(\)\s*&& \(!acousticConversation \|\| epoch === acousticCutEpoch\.current\)/);
  assert.match(controller, /await postJson<AcousticPcmResult>\("\/api\/speech\/sessions\/pcm"[\s\S]*?if \(!belongsToCapture\(\)\) return;\s*const checked = acousticConversation \? checkedSinglePcm/);
  assert.match(controller, /await postJson<unknown>\("\/api\/speech\/sessions\/pcm-batch"[\s\S]*?if \(!belongsToCapture\(\)\) return;\s*const checked = checkedPcmBatch[\s\S]*?if \(!belongsToCapture\(\)\) return;\s*await deliverFrame/);
  const delivery = controller.slice(controller.indexOf("async function deliverFrame"), controller.indexOf("const transport ="));
  assert.match(delivery, /if \(result\.wake_detected === true\) \{\s*wakeAccepted = true;\s*setWakeDetected\(true\);/);
  assert.match(controller, /if \(frame\.end\) \{\s+const reviewed = wakeAccepted \? readLocalVoiceTurn\(result\.transcript\) : "";/);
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
  const optIn = panel.slice(panel.indexOf("function startConversation"), panel.indexOf("  return ("));
  assert.match(optIn, /window\.confirm/);
  assert.match(optIn, /voice\.start\(false, true\)/);
  assert.match(optIn, /if \(confirmedHeadset\) void voice\.start\(false, true, true\);/);
  assert.ok(optIn.indexOf("window.confirm") < optIn.indexOf("voice.start("));
  assert.match(controller, /autoConversation = false/);
  const localReady = controller.indexOf("health.local_conversation_available !== true");
  const start = controller.indexOf('"/api/speech/sessions",');
  assert.ok(localReady >= 0 && localReady < start);
  assert.match(controller, /onTranscriptRef\.current\(reviewed, false\)/);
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
  assert.match(controller, /event\.event === "SpeechAudioStop"[\s\S]*?if \(!sessionIdRef\.current \|\| data\.session_id !== sessionIdRef\.current\) return;[\s\S]*?if \(locallyAppliedInterrupts\.current\.has\(data\.interrupt_request_id, performance\.now\(\)\)\) return;\s*if \("target_speech_request_id" in data\)[\s\S]*?return;\s*\}\s*stopPlayer\(\)/);
  assert.match(controller, /const target = scoped \? replyTickets\.current\.target\(id, performance\.now\(\)\) : null;[\s\S]*?stopPlayer\(\);[\s\S]*?if \(!id \|\| \(scoped && !target\)\) return;/);
  assert.match(app, /data-astral-voice-cut\s+onClick=\{event => cutWithAstralFocus\(\{source:event.currentTarget, trusted:event.isTrusted\}, \(\) => \{\s+void fullDuplex\.interruptAndListen\(\);/);
});

test("unavailable local model is reported in Turkish without changing degraded control flow", () => {
  const bridge = readFileSync(new URL("../src/AuraJarvisBridge.tsx", import.meta.url), "utf8");
  const controller = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  assert.doesNotMatch(bridge + controller, /LLM OFFLINE \/ DEGRADED/);
  assert.match(bridge, /if \(result\.degraded\)[\s\S]*?publishStatus\("error", "Yerel dil modeli kullanılamıyor\.", true\);/);
  assert.match(bridge, /degraded \? "Yerel dil modeli kullanılamıyor\."/);
  assert.match(bridge, /publishStatus\("error", message, degraded\)/);
  assert.equal((controller.match(/if \(reply\.degraded\) throw new Error\("Yerel dil modeli kullanılamıyor\."\)/g) ?? []).length, 2);
});

test("Turkish acoustic presenter names Hey AURA and shows the separate runtime privacy hold", () => {
  const panel = readFileSync(new URL("../src/FullDuplexPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /asr_language === "tr-TR"[\s\S]*?Uyandırma sözü: Hey AURA/);
  assert.match(panel, /reason === "runtime_privacy_review_required"[\s\S]*?gizlilik incelemesi tamamlanmadı/);
  assert.match(panel, /Hey AURA ile yerel Türkçe ses tanımayı onaylıyorum\. Metin yalnız incelemeye açılır/);
  assert.match(panel, /Ayrı Sherpa profili yapılandırılmış; Türkçe akış profili değil/);
});
