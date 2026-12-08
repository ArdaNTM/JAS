import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { observeConversationReply } from "../src/voice/conversationReplyTiming.ts";

const row = (firstTextMs, completedTextMs = null, firstSpeechDispatchMs = null, firstSpeechResponseMs = null) =>
  ({ firstTextMs, completedTextMs, firstSpeechDispatchMs, firstSpeechResponseMs });

test("records real milestones in order and once; invalid or stale events are ignored", () => {
  let now = 100;
  const report = [];
  const track = observeConversationReply(100, () => now, sample => report.push(sample));
  track.delta("   ");
  track.completeText();
  track.dispatch();
  track.confirmSpeech();
  now = 90;
  track.delta("Eski saat");
  assert.deepEqual(report, []);
  now = 350;
  track.delta(" Merhaba");
  track.delta(" dünya ");
  now = 370;
  track.dispatch(); // Speech may begin before text completes.
  now = 340;
  track.completeText();
  assert.deepEqual(report, [row(250), row(250, null, 270)]);
  now = 390;
  track.completeText();
  now = 530;
  track.dispatch();
  now = 500;
  track.confirmSpeech(); // Still after the first actual dispatch, accepted once.
  now = 600;
  track.dispatch();
  track.completeText();
  track.confirmSpeech();
  track.confirmSpeech();
  track.cancel();
  track.delta("Geç yanıt");
  track.completeText();
  track.dispatch();
  track.confirmSpeech();
  track.cancel();
  assert.deepEqual(report, [row(250), row(250, null, 270), row(250, 290, 270), row(250, 290, 270, 400), null]);
});

test("production NDJSON receives heartbeat and partial text; production panel labels dispatch honestly", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  const originalFetch = globalThis.fetch;
  try {
    const { streamAssistantResponse } = await server.ssrLoadModule("/src/api/client.ts");
    const { default: Panel } = await server.ssrLoadModule("/src/FullDuplexPanel.tsx");
    let requests = 0;
    globalThis.fetch = async (url, options) => {
      requests++;
      assert.match(url, /\/api\/assistant\/respond\/stream$/);
      assert.equal(JSON.parse(options.body).conversation_only, true);
      assert.equal("live_voice" in JSON.parse(options.body), false);
      return new Response('{"status":"waiting"}\n{"delta":"   "}\n{"delta":"Merhaba"}\n{"delta":" Abdullah"}\n{"done":true}\n');
    };
    let now = 500;
    let record = null;
    const track = observeConversationReply(100, () => now, row => { record = row; });
    await streamAssistantResponse("Merhaba", null, track.delta, new AbortController().signal, [], true);
    assert.deepEqual(record, row(400));
    assert.equal(requests, 1);
    const render = (active, conversationActive) => renderToStaticMarkup(createElement(Panel, {
      goal: "", replyTiming: record, voice: { active, conversationActive, notices: [], message: "Mikrofon dinliyor." },
    }));
    assert.match(render(true, true), /Tanıma sonrası ilk yanıt metni<\/dt><dd>400 ms/);
    assert.doesNotMatch(render(true, true), /ilk seslendirme isteği/);
    now = 800;
    track.completeText();
    assert.match(render(true, true), /İlk metinden yanıtın tamamlanmasına<\/dt><dd>300 ms/);
    now = 900;
    track.dispatch();
    assert.doesNotMatch(render(true, true), /yerel sunucu yanıtı/); // Pending/failed request is not a response.
    now = 1150;
    track.confirmSpeech();
    assert.match(render(true, true), /İlk seslendirme isteği ile yerel sunucu yanıtı arası<\/dt><dd>250 ms/);
    assert.match(render(true, true), /Tanıma sonrası ilk seslendirme isteği<\/dt><dd>800 ms/);
    assert.match(render(true, true), /mikrofon ve hoparlör donanımını ölçmez/);
    assert.doesNotMatch(render(true, false), /ilk yanıt metni/);
    assert.doesNotMatch(render(false, true), /ilk yanıt metni/);
    globalThis.fetch = async () => new Response('{"delta":"Yarım metin"}\n');
    const interrupted = observeConversationReply(100, () => now, sample => { record = sample; });
    await assert.rejects(async () => {
      await streamAssistantResponse("Merhaba", null, interrupted.delta, undefined, [], true);
      interrupted.completeText();
    }, /yanıtı tamamlanmadan/);
    assert.deepEqual(record, row(1050));
    assert.doesNotMatch(render(true, true), /yanıtın tamamlanmasına|yerel sunucu yanıtı/);
  } finally { globalThis.fetch = originalFetch; await server.close(); }
});

test("live conversation and current session fence the existing one-request streaming and TTS paths", () => {
  const source = file => readFileSync(new URL(file, import.meta.url), "utf8");
  const app = source("../src/App.tsx"), bridge = source("../src/AuraJarvisBridge.tsx"), voice = source("../src/voice/useFullDuplexAura.ts");
  assert.match(app, /origin === "live" && fullDuplex.sessionId/);
  assert.match(app, /visibleReplyProbeRef\.current !== probe/);
  assert.match(bridge, /streamAssistantResponse[\s\S]+if \(cancelled\) return;\s*reply \+= delta;\s*replyTiming\?\.delta\(delta\)/);
  assert.match(bridge, /replyTiming\?\.cancel\(\);\s*abort\.abort\(\)/);
  assert.match(bridge, /if \(!reply\.trim\(\)\) throw[^\n]*\n\s*if \(!reachedLimit\) replyTiming\?\.completeText\(\);\s*else replyTiming\?\.limitText\(\)/);
  assert.match(bridge, /const accepted = await speakThroughSession[\s\S]*?if \(!speechEnabled\(\)\) \{ mark\("interrupted"\); playbackOutcome\?\.\("cut"\); return; \}\s*if \(!accepted\) throw[^\n]*\n\s*replyTiming\?\.confirmSpeech\(\)/);
  assert.match(bridge, /const mute = \(\) => \{\s*muted = true;\s*voiceContext\?\.abandon\("cut"\);\s*speechAbort\.abort\(\);\s*playback\.cancel\(\)/);
  assert.match(voice, /if \(!id \|\| !text.trim\(\) \|\| \(expectedSessionId && id !== expectedSessionId\)\) return false/);
  assert.match(voice, /const result = await awaitLocalReplyAcknowledgement\([\s\S]*?const dispatch = postJson<[^>]*>\("\/api\/speech\/sessions\/speak"[\s\S]*?onDispatch\?\.\(\);\s*return dispatch;[\s\S]*?return sessionIdRef\.current === id && playbackEpoch\.current === generation/);
});


test("acoustic estimate adds the PCM silence exactly and accepts scheduling independently of HTTP ACK", () => {
  let now = 1200;
  let latest;
  const capture = { quietTailMs: 500, endFrameReceivedAt: 900, finalPcmReceivedAt: 1000 };
  const measure = observeConversationReply(1005, () => now, row => { latest = row; }, capture);
  // A scheduler callback unrelated to a dispatched reply cannot populate it.
  measure.browserScheduled();
  measure.delta("Evet.");
  measure.browserScheduled();
  assert.equal(latest.acoustic.estimatedTailToScheduleMs, null);
  measure.dispatch();
  now = 1230;
  measure.browserScheduled(); // SSE audio can arrive before HTTP ACK.
  assert.deepEqual(latest.acoustic, {
    quietTailMs: 500, finalFrameToTranscriptMs: 100,
    transcriptToBrowserScheduleMs: 230, estimatedTailToScheduleMs: 830,
  });
  assert.equal(latest.firstSpeechResponseMs, null);
  now = 1300;
  measure.confirmSpeech();
  measure.browserScheduled();
  assert.equal(latest.firstSpeechResponseMs, 295);
  assert.equal(latest.acoustic.estimatedTailToScheduleMs, 830);
  measure.cancel();
  measure.browserScheduled();
  assert.equal(latest, null);
  const stale = observeConversationReply(1005, () => now, row => { latest = row; },
    { ...capture, finalPcmReceivedAt: 1006 });
  stale.delta("Hayır.");
  assert.equal(latest.acoustic, undefined);
});
