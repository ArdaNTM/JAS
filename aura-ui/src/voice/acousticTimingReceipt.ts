import type { ConversationReplyTiming } from "./conversationReplyTiming";

const FORMAT = "aura.yerel-akustik-olcum.v1";
export const ACOUSTIC_TIMING_RECEIPT_FILENAME = "aura-ses-olcum.json";
const MAX_MS = 600_000;
const finiteMs = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_MS;
const rounded = (value: number) => Math.round(value * 1_000) / 1_000;
const close = (left: number, right: number) => Math.abs(left - right) < .001;

/** A static allowlist, not a serialization of session state or model output. */
export function acousticTimingReceipt(reply: ConversationReplyTiming | null) {
  const capture = reply?.acoustic;
  const first = capture?.qualifiedFirstPlayback;
  if (!reply || !capture || !first || reply.textLimited || !finiteMs(reply.completedTextMs)
    || !finiteMs(reply.firstTextMs) || !finiteMs(reply.firstSpeechDispatchMs)
    || !finiteMs(reply.firstSpeechResponseMs) || reply.firstSpeechDispatchMs < reply.firstTextMs
    || reply.firstSpeechResponseMs < reply.firstSpeechDispatchMs || reply.completedTextMs < reply.firstTextMs
    || !finiteMs(capture.finalFrameToTranscriptMs) || !finiteMs(capture.transcriptToBrowserScheduleMs)
    || !finiteMs(capture.estimatedTailToScheduleMs) || !finiteMs(first.requestToEventMs)
    || !finiteMs(first.eventToScheduleMs) || (capture.quietTailMs !== 500 && capture.quietTailMs !== 700)) return null;

  const worklet = capture.workletDeliveryMs;
  const frameQueue = capture.finalFrameQueueMs;
  const pcmRoundTrip = capture.finalPcmSentToTranscriptMs;
  const signalOffset = first.signalOffsetMs;
  const plannedLead = first.plannedLeadMs;
  const skippedLead = first.skippedLeadInMs;
  if ((worklet !== undefined && (!finiteMs(worklet) || worklet > 5_000))
    || ((frameQueue !== undefined || pcmRoundTrip !== undefined)
        && (!finiteMs(frameQueue) || !finiteMs(pcmRoundTrip) || !close(frameQueue + pcmRoundTrip, capture.finalFrameToTranscriptMs)))
    || (signalOffset !== undefined && (!finiteMs(signalOffset) || signalOffset > 8_000))
    || (skippedLead !== undefined && (!finiteMs(skippedLead) || skippedLead < 50 || skippedLead > 1_000
      || !finiteMs(signalOffset) || signalOffset - skippedLead < 39))
    || (plannedLead !== undefined && (!finiteMs(plannedLead) || plannedLead <= 0 || plannedLead > 16))
    || !close(capture.quietTailMs + (worklet ?? 0) + capture.finalFrameToTranscriptMs
      + capture.transcriptToBrowserScheduleMs, capture.estimatedTailToScheduleMs)
    || reply.firstSpeechDispatchMs + first.requestToEventMs + first.eventToScheduleMs
      > capture.transcriptToBrowserScheduleMs + .001) return null;

  return {
    bicim: FORMAT,
    birim: "ms",
    kapsam: "Bu oturumdaki son tamamlanmış yerel akustik yanıt. Yalnızca yazılım aşamaları.",
    cihaz_olcumu: false,
    son_sesli_blok_tahmini_aktarimi_iceriyor: worklet !== undefined,
    asamalar: {
      sessizlik_esigi: capture.quietTailMs,
      ...(worklet === undefined ? {} : { son_paketin_tarayıcıya_aktarımı: rounded(worklet) }),
      son_paketten_taninan_metne: rounded(capture.finalFrameToTranscriptMs),
      ...(frameQueue === undefined || pcmRoundTrip === undefined ? {} : {
        son_paketin_sira_beklemesi: rounded(frameQueue),
        son_pcm_isteginden_taninan_metne: rounded(pcmRoundTrip),
      }),
      istem_kabulunden_ilk_yanit_metnine: rounded(reply.firstTextMs),
      istem_kabulunden_ilk_seslendirme_istegine: rounded(reply.firstSpeechDispatchMs),
      ilk_istekten_ilk_ses_paketine: rounded(first.requestToEventMs),
      ilk_ses_paketinden_oynatma_kabulune: rounded(first.eventToScheduleMs),
      taninan_metinden_oynatma_kabulune: rounded(capture.transcriptToBrowserScheduleMs),
      son_sesli_bloktan_oynatma_kabulune_tahmin: rounded(capture.estimatedTailToScheduleMs),
      ...(signalOffset === undefined ? {} : { ilk_dosyada_belirgin_sinyalin_konumu: rounded(signalOffset) }),
      ...(skippedLead === undefined ? {} : { ilk_dosyada_atlanan_kesin_sessizlik: rounded(skippedLead) }),
      ...(plannedLead === undefined ? {} : { ses_saatinde_planlanan_baslangica_kalan: rounded(plannedLead) }),
    },
    ayri_olcum: {
      // The ACK may arrive before or after its live audio event; never add
      // this overlapping duration to the stage breakdown.
      ilk_istekten_sunucu_dogrulamasina: rounded(reply.firstSpeechResponseMs - reply.firstSpeechDispatchMs),
    },
  };
}

export function downloadAcousticTimingReceipt(receipt: NonNullable<ReturnType<typeof acousticTimingReceipt>>) {
  const file = new Blob([JSON.stringify(receipt, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(file);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = ACOUSTIC_TIMING_RECEIPT_FILENAME;
    document.body.appendChild(link);
    try { link.click(); }
    finally { link.remove(); }
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
