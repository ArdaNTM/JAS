import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { approximateWorkletDeliveryMs, observeConversationReply } from "../src/voice/conversationReplyTiming.ts";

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
    for (const workletDeliveryMs of [330, undefined]) {
      now = 1200;
      const acoustic = observeConversationReply(1005, () => now, sample => { record = sample; },
        { quietTailMs: 500, endFrameReceivedAt: 900, finalPcmDispatchedAt: 960, finalPcmReceivedAt: 1000, workletDeliveryMs });
      acoustic.delta("Evet.");
      acoustic.dispatch();
      now = 1230;
      acoustic.browserScheduled();
      const view = render(true, true);
      assert.match(view, /Son PCM paketinin alınmasından tanınan metne<\/dt><dd>100 ms/);
      assert.match(view, /Son PCM paketinin gönderim sırasındaki beklemesi<\/dt><dd>60 ms/);
      assert.match(view, /Son PCM isteği ve ses tanıma yanıtı<\/dt><dd>40 ms/);
      if (workletDeliveryMs === undefined) {
        assert.match(view, /ses paketi aktarımı hariç\)<\/dt><dd>830 ms/);
        assert.doesNotMatch(view, /Son ses paketinin tarayıcıya ulaşması/);
      } else {
        assert.match(view, /Son ses paketinin tarayıcıya ulaşması \(yaklaşık\)<\/dt><dd>330 ms/);
        assert.match(view, /Son sesli bloktan oynatma sırasına \(yaklaşık\)<\/dt><dd>1160 ms/);
      }
      assert.match(view, /İlk sesin duyulduğu anı ölçmez/);
    }
  } finally { globalThis.fetch = originalFetch; await server.close(); }
});

test("live conversation and current session fence the existing one-request streaming and TTS paths", () => {
  const source = file => readFileSync(new URL(file, import.meta.url), "utf8");
  const app = source("../src/App.tsx"), bridge = source("../src/AuraJarvisBridge.tsx"), voice = source("../src/voice/useFullDuplexAura.ts");
  assert.match(app, /origin === "live" && fullDuplex.sessionId/);
  assert.match(app, /visibleReplyProbeRef\.current !== probe/);
  assert.match(bridge, /const replyTiming = !localAcousticReplay && conversationOnly && replyProbe && onReplyTiming/);
  assert.match(bridge, /streamAssistantResponse[\s\S]+if \(cancelled \|\| confirmedFirstClipFailure\) return;\s*reply \+= delta;\s*replyTiming\?\.delta\(delta\)/);
  assert.match(bridge, /replyTiming\?\.cancel\(\);\s*abort\.abort\(\)/);
  assert.match(bridge, /if \(!localAcousticReplay && !reply\.trim\(\)\) throw[^\n]*\n\s*if \(!reachedLimit\) replyTiming\?\.completeText\(\);\s*else replyTiming\?\.limitText\(\)/);
  assert.match(bridge, /const accepted = await speakThroughSession[\s\S]*?mark, playbackOutcome,\s*firstSegment \? \(\) => \{ if \(speechEnabled\(\)\) replyTiming\?\.confirmSpeech\(\); \} : undefined,\s*replyProbe\?\.acousticCapture \? replyProbe\.replyId : undefined,\s*firstSegment && replyProbe\?\.acousticCapture \? outcome => \{[\s\S]*?if \(continuationDispatched\) return;\s*if \(outcome === "interrupted"\)[\s\S]*?cancelTurn\(\);[\s\S]*?abort\.abort\(\);\s*\}\s*\} : undefined,\s*replyProbe\?\.acousticCapture \? silentRetirement\.add : undefined,\s*firstSegment && replyProbe\?\.acousticCapture \? ms => \{\s*if \(speechEnabled\(\)\) replyTiming\?\.observeFirstGraphSignal\(ms\);\s*\} : undefined,\s*firstSegment && turnTrace \? stage => \{\s*if \(speechEnabled\(\)\) turnTrace\.mark\(stage\);\s*\} : undefined\);[\s\S]*?if \(!speechEnabled\(\)\) \{ mark\("interrupted"\); playbackOutcome\?\.\("cut"\); return; \}\s*if \(!accepted\) throw/);
  assert.match(bridge, /const firstSegment = !speechDispatched;\s*speechDispatched = true;/);
  assert.match(bridge, /const mute = \(\) => \{\s*muted = true;\s*voiceContext\?\.abandon\("cut"\);\s*speechAbort\.abort\(\);\s*playback\.cancel\(\)/);
  assert.match(voice, /if \(!id \|\| !text.trim\(\) \|\| \(expectedSessionId && id !== expectedSessionId\)\) return false/);
  assert.match(voice, /const result = await awaitLocalReplyAcknowledgement\([\s\S]*?const dispatch = postJson<[^>]*>\("\/api\/speech\/sessions\/speak"[\s\S]*?onDispatch\?\.\(\);\s*return dispatch;/);
  assert.match(voice, /const isCurrent = \(\) => sessionIdRef\.current === id && playbackEpoch\.current === generation/);
  assert.match(voice, /if \(!isCurrent\(\) \|\| revoked\) return false;\s*delivery\.current\.acknowledge\(requestId, \(\) => \{\s*(?:\/\/[^\n]*\n\s*)*revoke\(\);\s*reportUnscheduledClipFailure\(\);\s*\}\);\s*if \(earlyAdvance\) onClipObserved\?\.\("tts-ack"\);\s*replyContextClaims\.current\.acknowledge\(requestId\);\s*onAcknowledged\?\.\(\)/);
  assert.match(voice, /Promise\.race\(\[acknowledgement, scheduling\]\) : acknowledgement\)\)\s*&& isCurrent\(\)/);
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

test("capture worklet delivery stays separate and uses the running 16 kHz sample clock", () => {
  assert.equal(approximateWorkletDeliveryMs("running", 16000, 1.375, 16000), 375);
  assert.equal(approximateWorkletDeliveryMs("running", 16000, 0.992, 16000), 0);
  for (const bad of [
    ["suspended", 16000, 1.375, 16000], ["closed", 16000, 1.375, 16000],
    ["running", 48000, 1.375, 16000], ["running", 16000, 0.97, 16000],
    ["running", 16000, 6.001, 16000], ["running", 16000, Infinity, 16000],
    ["running", 16000, 1.375, 1599], ["running", 16000, 1.375, 16000.5],
    ["running", 16000, 1.375, "16000"], ["running", 16000, 1.375, undefined],
  ]) assert.equal(approximateWorkletDeliveryMs(...bad), undefined);
  const completed = lag => {
    let now = 1200, latest;
    const measure = observeConversationReply(1005, () => now, sample => latest = sample,
      { quietTailMs: 500, endFrameReceivedAt: 900, finalPcmReceivedAt: 1000, workletDeliveryMs: lag });
    measure.delta("Evet.");
    measure.dispatch();
    now = 1230;
    measure.browserScheduled();
    return latest.acoustic;
  };
  assert.deepEqual(completed(375), {
    quietTailMs: 500, finalFrameToTranscriptMs: 100, workletDeliveryMs: 375,
    transcriptToBrowserScheduleMs: 230, estimatedTailToScheduleMs: 1205,
  });
  assert.equal(completed(0).workletDeliveryMs, 0);
  for (const lag of [NaN, -1, Infinity, 5200, undefined]) {
    assert.equal("workletDeliveryMs" in completed(lag), false);
    assert.equal(completed(lag).estimatedTailToScheduleMs, 830);
  }
});

test("acoustic breakout is an exact partition, invariant across later text/audio and absent for bad clocks", () => {
  for (const dispatched of [900, 925, 999, 1000, 899, 1001, NaN, Infinity, undefined, "990"]) {
    let now = 1100, reported;
    const track = observeConversationReply(1000, () => now, sample => { reported=sample; }, {
      quietTailMs:500, endFrameReceivedAt:900, finalPcmDispatchedAt:dispatched, finalPcmReceivedAt:1000,
    });
    track.delta("Bir yanıt.");
    track.dispatch();
    now = 1275;
    track.browserScheduled();
    assert.equal(reported.acoustic.finalFrameToTranscriptMs,100);
    assert.equal(reported.acoustic.estimatedTailToScheduleMs,875);
    if (typeof dispatched === "number" && dispatched >= 900 && dispatched <= 1000) {
      assert.equal(reported.acoustic.finalFrameQueueMs,dispatched-900);
      assert.equal(reported.acoustic.finalPcmSentToTranscriptMs,1000-dispatched);
      assert.equal(reported.acoustic.finalFrameQueueMs+reported.acoustic.finalPcmSentToTranscriptMs,100);
    } else {
      assert.equal("finalFrameQueueMs" in reported.acoustic,false);
      assert.equal("finalPcmSentToTranscriptMs" in reported.acoustic,false);
    }
    track.cancel();
    assert.equal(reported,null);
  }
});

test("first browser evidence waits for exact audio ACK and accepted playback, regardless of their order", () => {
  for (const ackFirst of [true, false]) {
    let now = 1100, latest;
    const track = observeConversationReply(1000, () => now, sample => latest = sample,
      { quietTailMs: 500, endFrameReceivedAt: 900, finalPcmReceivedAt: 1000 });
    track.delta("İlk yanıt.");
    track.dispatch();
    now = 1200;
    track.browserScheduled({ eventAt: 1150, plannedLeadMs: 6, signalOffsetMs: 110 });
    assert.equal(latest.acoustic.qualifiedFirstPlayback, undefined);
    // A later clip cannot overwrite the exact first event or its waveform.
    now = 1300;
    track.browserScheduled({ eventAt: 1275, signalOffsetMs: 0 });
    if (ackFirst) track.confirmSpeech();
    else track.qualifyPlayback();
    assert.equal(latest.acoustic.qualifiedFirstPlayback, undefined);
    if (ackFirst) track.qualifyPlayback();
    else track.confirmSpeech();
    assert.deepEqual(latest.acoustic.qualifiedFirstPlayback, {
      requestToEventMs: 50, eventToScheduleMs: 50, signalOffsetMs: 110, plannedLeadMs: 6,
    });
    track.cancel();
    track.qualifyPlayback();
    assert.equal(latest, null);
  }
});

test("rejected, absent and cross-clock first audio evidence never qualifies", () => {
  for (const mode of ["cut", "malformed clock", "missing"]) {
    let now = 1100, latest;
    const track = observeConversationReply(1000, () => now, sample => latest = sample,
      { quietTailMs: 500, endFrameReceivedAt: 900, finalPcmReceivedAt: 1000 });
    track.delta("İlk yanıt.");
    track.dispatch();
    now = 1200;
    track.browserScheduled(mode === "missing" ? undefined : { eventAt: mode === "cut" ? 1150 : 1099 });
    if (mode === "cut") track.rejectPlayback();
    track.confirmSpeech();
    track.qualifyPlayback();
    assert.equal(latest.acoustic.qualifiedFirstPlayback, undefined);
  }
});
