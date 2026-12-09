import assert from "node:assert/strict";
import test from "node:test";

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
