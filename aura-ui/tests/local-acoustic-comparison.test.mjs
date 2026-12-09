import assert from "node:assert/strict";
import test from "node:test";

import { acousticTimingReceipt } from "../src/voice/acousticTimingReceipt.ts";
import {
  MAX_ACOUSTIC_RECEIPT_BYTES, LocalAcousticFileError, acousticMs, compareLocalAcousticSamples,
  readLocalAcousticSample, ESTIMATE, QUIET, WORKLET, RECOGNITION, TEXT_TO_REQUEST, RECOGNIZED_TO_ACCEPT,
} from "../src/voice/localAcousticComparison.ts";

const ACK = "ilk_istekten_sunucu_dogrulamasina";
const LEAD = "ses_saatinde_planlanan_baslangica_kalan";
const SIGNAL = "ilk_dosyada_belirgin_sinyalin_konumu";
const SKIP = "ilk_dosyada_atlanan_kesin_sessizlik";
const SCHEDULER = "ilk_ses_paketinden_oynatma_kabulune";
const ELAPSED = "taninan_metinden_oynatma_kabulune";
const EVENT = "ilk_istekten_ilk_ses_paketine";
const PCM = "son_pcm_isteginden_taninan_metne";
const QUEUE = "son_paketin_sira_beklemesi";
const TEXT = "istem_kabulunden_ilk_yanit_metnine";
const REQUEST = "istem_kabulunden_ilk_seslendirme_istegine";

const encode = value => new TextEncoder().encode(value);
const exported = (data) => JSON.stringify(data, null, 2) + "\n";
const load = raw => readLocalAcousticSample(encode(exported(raw)));
function receipt({ quiet = 500, transfer = 40, recognize = 70, elapsed = 189, signal = 100.227 } = {}) {
  const valid = acousticTimingReceipt({
    firstTextMs: 20, firstSpeechDispatchMs: 45, firstSpeechResponseMs: 155, completedTextMs: 110,
    acoustic: {
      quietTailMs: quiet, workletDeliveryMs: transfer, finalFrameToTranscriptMs: recognize,
      finalFrameQueueMs: 5, finalPcmSentToTranscriptMs: recognize - 5,
      transcriptToBrowserScheduleMs: elapsed,
      estimatedTailToScheduleMs: quiet + (transfer ?? 0) + recognize + elapsed,
      qualifiedFirstPlayback: {
        requestToEventMs: Math.min(80, elapsed - 45 - 40), eventToScheduleMs: 40, plannedLeadMs: 5, signalOffsetMs: signal,
      },
    },
  });
  assert.ok(valid);
  return valid;
}
const sample = receipt();
function withoutTransfer(raw) {
  const copy = structuredClone(raw);
  copy.son_sesli_blok_tahmini_aktarimi_iceriyor = false;
  copy.asamalar[ESTIMATE] -= copy.asamalar[WORKLET];
  delete copy.asamalar[WORKLET];
  return copy;
}
function assertRejects(raw, kind) {
  assert.throws(() => readLocalAcousticSample(raw), error => error instanceof LocalAcousticFileError && error.kind === kind);
}

test("actual timing exporter values round-trip as bounded integer microseconds with no raw receipt retained", () => {
  const values = load(sample);
  assert.deepEqual(Object.keys(values), ["stages", "transferIncluded"]);
  assert.equal(values.transferIncluded, true);
  assert.equal(values.stages[ESTIMATE], 799_000);
  assert.equal(values.stages[QUIET], 500_000);
  assert.equal(values.stages[WORKLET], 40_000);
  assert.equal(values.stages[RECOGNITION], 70_000);
  assert.equal(values.stages[SIGNAL], 100_227);
  assert.equal(values.stages[ACK], 110_000);
  assert.equal(Object.is(values.stages[ESTIMATE], Number.NaN), false);
  assert.deepEqual(values, readLocalAcousticSample(encode(exported(sample).replaceAll("\n", "\r\n"))));
  assert.equal(load(withoutTransfer(sample)).transferIncluded, false);
});

test("rejects partial, oversized, malformed or noncanonical bytes and duplicate original or escaped keys", () => {
  for (const raw of [new Uint8Array(), new Uint8Array(MAX_ACOUSTIC_RECEIPT_BYTES + 1)]) assertRejects(raw, "size");
  assertRejects(Uint8Array.from([0xc3, 0x28]), "encoding");
  for (const raw of [
    exported(sample).slice(0, -8), JSON.stringify(sample), "\ufeff" + exported(sample),
    exported(sample).replace('"birim": "ms",', '"birim": "s",\n  "birim": "ms",'),
    exported(sample).replace('"sessizlik_esigi": 500,', '"sessizlik_esi\\u0067i": 700,\n    "sessizlik_esigi": 500,'),
    exported(sample).replace('"sessizlik_esigi": 500,', '"sessizlik_esigi": 5e2,'),
    exported(sample).replace('"sessizlik_esigi": 500,', '"sessizlik_esigi": Infinity,'),
    exported(sample).replace('"sessizlik_esigi": 500,', '"sessizlik_esigi": -0,'),
    exported(sample).replace('"bicim":', '"__proto__": {},\n  "bicim":'),
    'null\n', '[]\n', exported(sample) + '{}\n',
  ]) assertRejects(encode(raw), "format");
});

test("wrong evidence class, unknown context, and unrelated keys do not become trusted durations", () => {
  for (const change of [
    { cihaz_olcumu: true }, { cihaz_olcumu: 0 }, { birim: "s" },
    { kapsam: "Bu bir mikrofon ölçümüdür." }, { bicim: "aura.yerel-akustik-olcum.v2" },
    { dosya_yolu: "gosterilmeyecek" }, { son_sesli_blok_tahmini_aktarimi_iceriyor: "true" },
  ]) assertRejects(encode(exported({ ...sample, ...change })), "format");
  for (const shape of [
    { asamalar: [] }, { asamalar: null },
    { asamalar: { ...sample.asamalar, transcription: "gosterilmeyecek" } },
    { ayri_olcum: {} }, { ayri_olcum: { ...sample.ayri_olcum, ekstra: 1 } },
  ]) assertRejects(encode(exported({ ...sample, ...shape })), "stages");
});

test("contradictory exporter metadata, numbers and nested stage sums cannot qualify", () => {
  assertRejects(encode(exported({ ...sample, son_sesli_blok_tahmini_aktarimi_iceriyor: false })), "stages");
  for (const [key, value] of [
    [QUIET, 600], [WORKLET, 5_000.001], [ESTIMATE, 798.996],
    [QUEUE, 5.004], [PCM, 63], [TEXT, 45.001], [REQUEST, 19.999],
    [EVENT, 149.004], [SCHEDULER, 109.004], [REQUEST, 90], [ELAPSED, "189"],
    [LEAD, 0], [LEAD, 16.001], [SIGNAL, 8000.001],
    [SKIP, 49.999], [SKIP, 62], [RECOGNITION, 70.0001],
    [RECOGNITION, -0.001], [RECOGNITION, 600_000.001],
  ]) assertRejects(encode(exported({ ...sample, asamalar: { ...sample.asamalar, [key]: value } })), "stages");
  const noPcm = structuredClone(sample);
  delete noPcm.asamalar[PCM];
  assertRejects(encode(exported(noPcm)), "stages");
  const rounded = load({ ...sample, asamalar: { ...sample.asamalar, [ESTIMATE]: 799.003, [QUEUE]: 5.003 } });
  assert.equal(rounded.stages[ESTIMATE], 799_003);
});

function row(comparison, stage) {
  return comparison.categories.flatMap(group => group.rows).find(item => item.key === stage);
}
test("a same-basis comparison is directional and separate measures stay separate", () => {
  const before = load(sample);
  const after = load(receipt({ recognize: 42, elapsed: 134, signal: 0 }));
  const comparison = compareLocalAcousticSamples(before, after);
  assert.equal(comparison.compatibility, "same");
  assert.equal(comparison.indistinguishable, false);
  assert.equal(row(comparison, ESTIMATE).difference, -83_000);
  assert.equal(row(comparison, RECOGNITION).difference, -28_000);
  assert.equal(row(comparison, SIGNAL).difference, -100_227);
  assert.deepEqual(comparison.categories[2].rows.map(item => item.key), [SIGNAL, LEAD, ACK]);
  assert.equal(acousticMs(row(comparison, SIGNAL).difference, true), "−100,227 ms");
  assert.equal(acousticMs(5_001, true), "+5,001 ms");
  assert.equal(acousticMs(0, true), "0 ms");
  assert.equal(acousticMs(undefined, true), "Ölçülmedi");
});

test("bounds comparison to the same silence and capture basis; keeps partial records singular", () => {
  const before = load(sample);
  for (const [change, compatible] of [[receipt({ quiet: 700 }), "quiet"], [withoutTransfer(sample), "transfer"]]) {
    const view = compareLocalAcousticSamples(before, load(change));
    assert.equal(view.compatibility, compatible);
    assert.ok(view.categories.every(group => group.rows.every(item => item.difference === undefined)));
  }
  assert.equal(compareLocalAcousticSamples(null, null).categories.length, 0);
  assert.equal(compareLocalAcousticSamples(null, before).compatibility, "one");
  assert.equal(row(compareLocalAcousticSamples(null, before), ESTIMATE).first, undefined);
  const clipped = { ...sample, asamalar: { ...sample.asamalar, [SKIP]: 50 } };
  const duplicate = compareLocalAcousticSamples(before, load(clipped));
  assert.equal(duplicate.indistinguishable, true, "adding only optional fields does not prove a separate observation");
  assert.equal(row(duplicate, SKIP).difference, undefined);
  const changedEstimate = receipt({ elapsed: 134 });
  delete changedEstimate.asamalar[LEAD];
  const noLead = compareLocalAcousticSamples(before, load(changedEstimate));
  assert.equal(noLead.indistinguishable, false);
  assert.equal(row(noLead, LEAD).first, 5000);
  assert.equal(row(noLead, LEAD).second, undefined);
  assert.equal(row(noLead, LEAD).difference, undefined);
});


test("disjoint attributed stages close the recognized-text timeline without overlapping ACK or changing receipt bytes", () => {
  const valid = load(sample);
  assert.equal(valid.stages[RECOGNIZED_TO_ACCEPT], 24_000);
  assert.equal(valid.stages[TEXT_TO_REQUEST], 25_000);
  assert.equal(valid.stages[ELAPSED], valid.stages[RECOGNIZED_TO_ACCEPT] + valid.stages[TEXT]
    + valid.stages[TEXT_TO_REQUEST] + valid.stages[EVENT] + valid.stages[SCHEDULER]);
  assert.equal(Object.hasOwn(sample.asamalar, RECOGNIZED_TO_ACCEPT), false);
  assert.equal(Object.hasOwn(sample.asamalar, TEXT_TO_REQUEST), false);
  const clipped = structuredClone(sample);
  clipped.asamalar[REQUEST] = 69.003;
  assert.equal(load(clipped).stages[RECOGNIZED_TO_ACCEPT], 0);
  clipped.asamalar[REQUEST] = 69.004;
  assertRejects(encode(exported(clipped)), "stages");
  const extraClaim = structuredClone(sample);
  extraClaim.asamalar[TEXT_TO_REQUEST] = 25;
  assertRejects(encode(exported(extraClaim)), "stages");
});
