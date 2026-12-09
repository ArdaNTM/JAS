import assert from "node:assert/strict";
import test from "node:test";

import { acousticTimingReceipt } from "../src/voice/acousticTimingReceipt.ts";
import { ESTIMATE, TEXT_TO_REQUEST, RECOGNIZED_TO_ACCEPT, readLocalAcousticSample } from "../src/voice/localAcousticComparison.ts";
import {
  ACOUSTIC_UPPER_TAIL_MIN, LocalRepeatError, localRepeatGroup, localRepeatSideBySide, roundRepeatMicros,
  localAcousticRepeatReport,
} from "../src/voice/localAcousticRepeats.ts";

const ACK = "ilk_istekten_sunucu_dogrulamasina";
const LEAD = "ses_saatinde_planlanan_baslangica_kalan";
const SIGNAL = "ilk_dosyada_belirgin_sinyalin_konumu";
const SKIP = "ilk_dosyada_atlanan_kesin_sessizlik";
const encoding = new TextEncoder();
const parse = report => readLocalAcousticSample(encoding.encode(JSON.stringify(report, null, 2) + "\n"));

function receipt({ index = 0, quiet = 500, transfer = 40, noTransfer = false, offset = 100.227 } = {}) {
  const values = {
    quietTailMs: quiet, workletDeliveryMs: noTransfer ? undefined : transfer, finalFrameToTranscriptMs: 70,
    finalFrameQueueMs: 5, finalPcmSentToTranscriptMs: 65,
    transcriptToBrowserScheduleMs: 189 + index, estimatedTailToScheduleMs: quiet + (noTransfer ? 0 : transfer) + 70 + 189 + index,
    qualifiedFirstPlayback: { requestToEventMs: 80, eventToScheduleMs: 40, plannedLeadMs: 5, signalOffsetMs: offset },
  };
  const out = acousticTimingReceipt({ firstTextMs: 20, firstSpeechDispatchMs: 45, firstSpeechResponseMs: 155 + index,
    completedTextMs: 110, acoustic: values });
  assert.ok(out);
  return out;
}
const fixtures = (...indices) => indices.map(index => parse(receipt({ index })));
const summarize = (...indices) => localRepeatGroup(fixtures(...indices));
const row = (view, key) => view.categories.flatMap(group => group.rows).find(item => item.stage === key);
const reject = (list, issue) => assert.throws(() => localRepeatGroup(list), error =>
  error instanceof LocalRepeatError && error.issue === issue);

test("two through twenty independently selected software observations use median and observed range", () => {
  const out = summarize(10, 0, 5, 1);
  assert.deepEqual(out.basis, [500_000, true]);
  assert.equal(out.count, 4);
  assert.deepEqual(out.stages.get(ESTIMATE), { count: 4, median: 802_000, low: 799_000, high: 809_000 });
  assert.deepEqual(out.stages.get(ACK), { count: 4, median: 113_000, low: 110_000, high: 120_000 });
  assert.deepEqual(out.stages.get(SIGNAL), { count: 4, median: 100_227, low: 100_227, high: 100_227 });
  assert.deepEqual(out.stages.get(TEXT_TO_REQUEST), { count: 4, median: 25_000, low: 25_000, high: 25_000 });
  assert.deepEqual(out.stages.get(RECOGNIZED_TO_ACCEPT), { count: 4, median: 27_000, low: 24_000, high: 34_000 });
  reject([], "count");
  reject(fixtures(1), "count");
  reject(fixtures(...Array.from({ length: 21 }, (_, i) => i)), "count");
});

test("supports nearest rank only with twenty observed values per stage, not total file count", () => {
  const reports = Array.from({ length: ACOUSTIC_UPPER_TAIL_MIN }, (_, index) => {
    const report = receipt({ index, offset: 100 + index });
    if (index === 0) delete report.asamalar[LEAD];
    return parse(report);
  });
  const result = localRepeatGroup(reports.reverse());
  assert.equal(result.stages.get(ESTIMATE).p95, 817_000);
  assert.equal(result.stages.get(ESTIMATE).high, 818_000);
  assert.equal(result.stages.get(SIGNAL).p95, 118_000);
  assert.equal(result.stages.get(LEAD).count, 19);
  assert.equal(result.stages.get(LEAD).p95, undefined);
  assert.equal(result.stages.get(SKIP), undefined);
  assert.equal(localRepeatGroup(reports.slice(1)).stages.get(ESTIMATE).p95, undefined);
});

test("refuses duplicate measurements within groups even if optional diagnostics differ", () => {
  const first = receipt({ index: 4 });
  const second = structuredClone(first);
  delete second.asamalar[LEAD];
  second.asamalar[SKIP] = 50;
  reject([parse(first), parse(second)], "duplicate");
  reject(fixtures(1, 2, 1), "duplicate");
  const different = receipt({ index: 4 });
  different.ayri_olcum[ACK] += 1;
  assert.equal(localRepeatGroup([parse(first), parse(different)]).count, 2);
});

test("refuses mixed capture basis within groups instead of silently dropping selected files", () => {
  const first = parse(receipt({ index: 0 }));
  reject([first, parse(receipt({ index: 1, quiet: 700 }))], "basis");
  reject([first, parse(receipt({ index: 1, noTransfer: true }))], "basis");
  assert.equal(localRepeatGroup([first, parse(receipt({ index: 1, transfer: 0 }))]).count, 2);
});

test("keeps all ranges visible yet suppresses cross-group deltas for reused evidence or incomparable groups", () => {
  const cold = summarize(5, 10);
  const duplicate = localRepeatSideBySide(cold, summarize(3, 10));
  assert.equal(duplicate.relation, "duplicate");
  assert.equal(row(duplicate, ESTIMATE).difference, undefined);
  assert.equal(row(duplicate, ESTIMATE).second.count, 2);
  const warm = localRepeatGroup([parse(receipt({ quiet: 700, index: 3 })), parse(receipt({ quiet: 700, index: 8 }))]);
  assert.equal(localRepeatSideBySide(cold, warm).relation, "basis");
  assert.equal(row(localRepeatSideBySide(cold, warm), ESTIMATE).difference, undefined);
  assert.equal(localRepeatSideBySide(null, null).categories.length, 0);
  assert.equal(localRepeatSideBySide(null, warm).relation, "single");
  assert.equal(row(localRepeatSideBySide(null, warm), ESTIMATE).first, undefined);
});

test("shows delta only for complete coverage, and separates overlapping ACK even when measurements differ", () => {
  const cold = summarize(5, 10);
  const missing = receipt({ index: 1 });
  delete missing.asamalar[LEAD];
  const warm = localRepeatGroup([parse(missing), ...fixtures(2, 3)]);
  const result = localRepeatSideBySide(cold, warm);
  assert.equal(result.relation, "comparable");
  assert.equal(row(result, ESTIMATE).difference, -5_500);
  assert.equal(row(result, LEAD).first.count, 2);
  assert.equal(row(result, LEAD).second.count, 2);
  assert.equal(row(result, LEAD).difference, undefined, "2/2 and 2/3 are not equal complete coverage");
  assert.equal(row(result, ACK).difference, -5_500);
  assert.equal(result.categories.at(-1).title, "Toplama eklenmeyen ayrı ölçümler");
  assert.equal(roundRepeatMicros(-.5), -1);
  assert.equal(roundRepeatMicros(.5), 1);
  assert.equal(roundRepeatMicros(0), 0);
});

test("dominant delay examines independent parts per observation rather than overlapped stages or median sums", () => {
  const slowReply = receipt({ index: 530 }); // total long, response chain beats the quiet tail and worklet
  slowReply.ayri_olcum[ACK] = 9000; // overlapping ACK cannot win independent attribution
  const tie = receipt({ index: 311 }); // response chain exactly the same 500ms as quiet
  const recognition = receipt({ index: 2 });
  recognition.asamalar.son_paketten_taninan_metne = 850;
  recognition.asamalar.son_pcm_isteginden_taninan_metne = 845;
  recognition.asamalar[ESTIMATE] += 780;
  const group = localRepeatGroup([parse(slowReply), parse(tie), parse(recognition), ...fixtures(0, 1)]);
  assert.equal(group.longest.ties, 1);
  assert.deepEqual(group.longest.parts.map(row => [row.stage, row.observations]), [
    ["sessizlik_esigi", 2], ["son_paketten_taninan_metne", 1], ["taninan_metinden_oynatma_kabulune", 1],
  ]);
  assert.equal(group.stages.get(ACK).high, 9_000_000);
});

test("exported software-only summary contains aggregate stage fields but never raw samples or fingerprints", () => {
  const cold = summarize(0, 1);
  const warm = summarize(50, 52);
  const report = localAcousticRepeatReport(cold, warm);
  assert.deepEqual(Object.keys(report), ["bicim", "birim", "cihaz_olcumu", "kapsam", "soguk", "sicak", "karsilastirma", "ortanca_farklari"]);
  assert.equal(report.cihaz_olcumu, false);
  assert.equal(report.karsilastirma, "ortak-dayanak");
  const total = report.soguk.asamalar.find(row => row.asama === ESTIMATE);
  assert.deepEqual(total, { asama: ESTIMATE, gozlem: 2, ortanca: 799.5, en_dusuk: 799, en_yuksek: 800 });
  assert.equal(report.ortanca_farklari.find(row => row.asama === ESTIMATE).ortanca_farki, 50.5);
  assert.doesNotMatch(JSON.stringify(report), /fingerprint|url|dosya_yolu|kimlik|transcript|audio_base64/iu);
  assert.equal(localAcousticRepeatReport(null, null), null);
  const duplicate = localAcousticRepeatReport(cold, summarize(1, 50));
  assert.equal(duplicate.karsilastirma, "yinelenen-olcum");
  assert.deepEqual(duplicate.ortanca_farklari, []);
  assert.equal(duplicate.soguk.sayi, 2);
  const one = localAcousticRepeatReport(null, warm);
  assert.equal(one.karsilastirma, "tek-grup");
  assert.equal(one.soguk, null);
  assert.equal(one.sicak.sayi, 2);
});
