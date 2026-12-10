import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { conversationCaptureTiming } from "../src/voice/conversationCaptureTiming.ts";

test("full-duplex STT partitions a completed segment using browser monotonic timestamps", () => {
  assert.deepEqual(conversationCaptureTiming(100, 968, 1008, 2018), {
    endDetectionMs: 868,
    recordingFinalizeMs: 40,
    localRecognitionRoundTripMs: 1010,
    totalMs: 1918,
  });
  assert.equal(conversationCaptureTiming(0, 0, 0, 0)?.totalMs, 0);
  for (const sequence of [
    [100, 99, 500, 600], [0, 1, 0, 2], [0, 1, 2, 1], [0, 1, 2, NaN], [0, 1, Infinity, Infinity], [-1, 1, 1, 1],
  ]) assert.equal(conversationCaptureTiming(...sequence), null);
});

test("capture path binds the sample to the real recorder, local request and accepted nonempty transcript", () => {
  const hook = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
  assert.match(hook, /const recorder = recorderRef\.current;\s*recordingEndRef\.current = \{ recorder, lastVoiceAt: lastVoiceAtRef\.current, stoppedAt: now \};\s*recorder\.stop\(\)/);
  assert.match(hook, /if \(sessionIdRef\.current !== id \|\| recorderRef\.current !== recorder\) return;/);
  assert.match(hook, /submittedAt = performance\.now\(\);\s*return postJson<\{ transcript: string \}>\("\/api\/speech\/sessions\/audio"/);
  assert.match(hook, /if \(value\) \{\s*if \(submittedAt !== null\) \{\s*setCaptureTiming\(conversationCaptureTiming\(end\.lastVoiceAt, end\.stoppedAt, submittedAt, performance\.now\(\)\)\)/);
  assert.match(hook, /recordingEndRef\.current = null;\s*setCaptureTiming\(null\);\s*streamRef\.current\?\.getTracks\(\)/);
});

test("real full-duplex panel renders only accepted current-session timing with Turkish boundaries", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/FullDuplexPanel.tsx");
    const timing = conversationCaptureTiming(0, 850, 880, 1500);
    const render = (active, captureTiming, browserAudioScheduling, deliveryAudioPreparationMs) => renderToStaticMarkup(createElement(Panel, {
      goal: "",
      voice: { active, captureTiming, browserAudioScheduling, deliveryAudioPreparationMs, conversationActive: true, notices: [], message: "Mikrofon dinliyor." },
    }));
    assert.match(render(true, timing), /Son başarılı ses tanıma ölçümü/);
    const markup = render(true, timing);
    assert.match(markup, /Konuşma sonunu algılama<\/dt><dd>850 ms/);
    assert.match(markup, /Kaydı kapatma ve hazırlama<\/dt><dd>30 ms/);
    assert.match(markup, /Yerel ses tanıma isteği ve yanıtı<\/dt><dd>620 ms/);
    assert.match(markup, /Son algılanan sesten metne<\/dt><dd>1500 ms/);
    assert.match(markup, /ilk sesini içermez/);
    assert.doesNotMatch(render(false, timing), /Son başarılı ses tanıma ölçümü/);
    assert.doesNotMatch(render(true, null), /Son başarılı ses tanıma ölçümü/);
    const playback = { waitForPreviousMs: 70, prepareBufferMs: 8, scheduleBufferMs: 0 };
    const accepted = render(true, null, playback, 6);
    assert.match(accepted, /Gelen ses verisini hazırlama<\/dt><dd>6 ms/);
    assert.doesNotMatch(render(true, null, playback), /Gelen ses verisini hazırlama/);
    assert.match(accepted, /Oynatma kuyruğunda bekleme<\/dt><dd>70 ms/);
    assert.match(accepted, /Ses tamponunu hazırlama ve çözme<\/dt><dd>8 ms/);
    assert.match(accepted, /Hazır sesi tarayıcıya verme<\/dt><dd>0 ms/);
    assert.match(accepted, /Hoparlörden ilk duyulan sesi veya tüm yanıt süresini ölçmez/);
    assert.doesNotMatch(render(false, null, playback), /Son ses parçasının tarayıcıdaki hazırlık süreleri/);
    assert.doesNotMatch(render(true, null), /Son ses parçasının tarayıcıdaki hazırlık süreleri/);
    const hook = readFileSync(new URL("../src/voice/useFullDuplexAura.ts", import.meta.url), "utf8");
    assert.match(hook, /playbackEpoch\.current \+= 1;\s*replyContextClaims\.current\.clear\(reason\);\s*replyTickets\.current\.clear\(\);\s*setBrowserAudioScheduling\(null\)/);
    assert.match(hook, /playback\.enqueue\(audio, timing => \{\s*if \(!isCurrent\(\) \|\| !replyTickets\.current\.schedule\(ticket\)\) return;\s*actuallyScheduled = true;\s*measurement\?\.observeClip\?\.\("audio-graph"\);\s*setBrowserAudioScheduling\(timing\)/);
    assert.equal([...hook.matchAll(/if \(actuallyScheduled\) acousticEchoUntil\.current = performance\.now\(\) \+ 450;/gu)].length, 2,
      "normal and failed queue settle apply an echo tail only to genuinely scheduled audio");
  } finally { await server.close(); }
});
