import assert from "node:assert/strict";
import test from "node:test";

import { observeConversationReply } from "../src/voice/conversationReplyTiming.ts";
import { acousticTimingReceipt } from "../src/voice/acousticTimingReceipt.ts";

const acoustic = {
  quietTailMs: 500, workletDeliveryMs: 40, finalFrameToTranscriptMs: 70,
  finalFrameQueueMs: 5, finalPcmSentToTranscriptMs: 65,
  transcriptToBrowserScheduleMs: 189, estimatedTailToScheduleMs: 799,
  qualifiedFirstPlayback: { requestToEventMs: 80, eventToScheduleMs: 40, plannedLeadMs: 5, signalOffsetMs: 100 },
};
const sample = {
  firstTextMs: 20, firstSpeechDispatchMs: 45, firstSpeechResponseMs: 155, completedTextMs: 110,
  acoustic,
};

test("a qualified receipt copies only named stages and never conflates audio ACK and browser schedule", () => {
  const withPrivateExtras = {
    ...sample, transcript: "saklı konuşma", id: "saklı oturum", audio_base64: "saklı ses", url: "http://localhost",
    acoustic: { ...acoustic, assetPath: "saklı dosya", qualifiedFirstPlayback: {
      ...acoustic.qualifiedFirstPlayback, model: "saklı model",
    } },
  };
  const receipt = acousticTimingReceipt(withPrivateExtras);
  assert.equal(receipt.cihaz_olcumu, false);
  assert.equal(receipt.son_sesli_blok_tahmini_aktarimi_iceriyor, true);
  assert.equal(receipt.ayri_olcum.ilk_istekten_sunucu_dogrulamasina, 110);
  assert.equal(receipt.asamalar.son_sesli_bloktan_oynatma_kabulune_tahmin, 799);
  assert.equal(receipt.asamalar.ilk_istekten_ilk_ses_paketine, 80);
  assert.equal(receipt.asamalar.ilk_ses_paketinden_oynatma_kabulune, 40);
  assert.equal(JSON.stringify(receipt).includes("saklı"), false);
  assert.equal(JSON.stringify(receipt).includes("localhost"), false);
});

test("incomplete, limited, unmatched, non-finite and out-of-scope evidence cannot download", () => {
  for (const rejected of [
    null, { ...sample, textLimited: true }, { ...sample, completedTextMs: null },
    { ...sample, firstSpeechResponseMs: 1 }, { ...sample, firstTextMs: Infinity },
    // The audio-only subtotal fits but the whole exact clock chain does not.
    { ...sample, firstSpeechDispatchMs: 70 },
    { ...sample, acoustic: { ...acoustic, qualifiedFirstPlayback: undefined } },
    { ...sample, acoustic: { ...acoustic, finalFrameQueueMs: undefined } },
    { ...sample, acoustic: { ...acoustic, estimatedTailToScheduleMs: 33 } },
    { ...sample, acoustic: { ...acoustic, quietTailMs: 200 } },
    { ...sample, acoustic: { ...acoustic, qualifiedFirstPlayback: { ...acoustic.qualifiedFirstPlayback, requestToEventMs: -2 } } },
  ]) assert.equal(acousticTimingReceipt(rejected), null);
  const optional = acousticTimingReceipt({
    ...sample, acoustic: { ...acoustic, workletDeliveryMs: undefined, estimatedTailToScheduleMs: 759 },
  });
  assert.equal(optional.son_sesli_blok_tahmini_aktarimi_iceriyor, false);
  assert.equal("son_paketin_tarayıcıya_aktarımı" in optional.asamalar, false);
});

function simulateFirstClip(exact = true) {
  let now = 100;
  let latest;
  const tracker = observeConversationReply(100, () => now, timing => { latest = timing; }, {
    quietTailMs: 500, endFrameReceivedAt: 15, finalPcmDispatchedAt: 20, finalPcmReceivedAt: 90,
  });
  const reach = (value, fn) => { now = value; fn(); };
  reach(120, () => tracker.delta("Bu örnek hiçbir zaman tanılamada tutulmaz."));
  reach(130, tracker.dispatch);
  reach(200, () => tracker.browserScheduled({
    eventAt: 195, ...(exact ? { exactAcoustic: true } : {}),
    signalOffsetMs: 100, plannedLeadMs: 5, skippedLeadInMs: 50,
  }));
  return { tracker, reach, latest: () => latest };
}

test("only exact ACK plus a natural first end observes the first graph independently", () => {
  for (const ackFirst of [true, false]) {
    const { tracker, reach, latest } = simulateFirstClip();
    const [first, second] = ackFirst
      ? [tracker.confirmSpeech, tracker.observeFirstPlaybackEnd]
      : [tracker.observeFirstPlaybackEnd, tracker.confirmSpeech];
    assert.equal(latest().acoustic.observedFirstPlayback, undefined);
    reach(210, first);
    assert.equal(latest().acoustic.observedFirstPlayback, undefined);
    reach(220, second);
    assert.deepEqual(latest().acoustic.observedFirstPlayback, {
      requestToEventMs: 65, eventToScheduleMs: 5, signalOffsetMs: 100, plannedLeadMs: 5, skippedLeadInMs: 50,
    });
    assert.equal(latest().acoustic.estimatedTailToScheduleMs, 685);
    assert.equal(acousticTimingReceipt(latest()), null);
    assert.ok(!JSON.stringify(latest()).includes("Bu örnek"));
    reach(230, tracker.completeText);
    tracker.rejectPlayback();
    tracker.cancel();
    assert.equal(latest().acoustic.observedFirstPlayback.signalOffsetMs, 100);
    assert.equal(acousticTimingReceipt(latest()), null);
    tracker.qualifyPlayback();
    assert.equal(acousticTimingReceipt(latest()), null);
  }
});

test("cancelled, rejected, and not negotiated first clips cannot leave independent measurements", () => {
  for (const mode of ["cut", "failed", "legacy"]) {
    const { tracker, reach, latest } = simulateFirstClip(mode !== "legacy");
    if (mode === "cut") tracker.cancel();
    if (mode === "failed") tracker.rejectPlayback();
    reach(210, tracker.confirmSpeech);
    reach(230, tracker.observeFirstPlaybackEnd);
    assert.equal(latest()?.acoustic.observedFirstPlayback, undefined);
    assert.equal(acousticTimingReceipt(latest()), null);
  }
});

test("graph-local onset is scoped independently and never exported as physical latency", () => {
  const { tracker, reach, latest } = simulateFirstClip();
  reach(205, () => tracker.observeFirstGraphSignal(Number.NaN));
  reach(207, () => tracker.observeFirstGraphSignal(50));
  reach(208, () => tracker.observeFirstGraphSignal(999));
  reach(210, tracker.confirmSpeech);
  reach(220, tracker.observeFirstPlaybackEnd);
  assert.equal(latest().acoustic.observedFirstPlayback.graphSignalMs, 50);
  reach(230, tracker.completeText);
  tracker.qualifyPlayback();
  const receipt = acousticTimingReceipt(latest());
  assert.equal(receipt.cihaz_olcumu, false);
  assert.ok(!JSON.stringify(receipt).includes('graphSignal'));
  tracker.cancel();
  assert.equal(latest().acoustic.observedFirstPlayback.graphSignalMs, 50);
  assert.equal(acousticTimingReceipt(latest()), null);
});
