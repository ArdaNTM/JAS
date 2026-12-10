import type { AcousticTraceStage, AcousticTurnOutcome, AcousticTurnTrace } from "./acousticTurnTrace";

export const ACOUSTIC_TURN_FORMAT = "aura.yerel-akustik-tur.v1";
export const ACOUSTIC_TURN_EXPORT = "aura-yerel-ses-turu.json";

export const ACOUSTIC_TURN_STAGES = [
  ["model-request", "Yerel model isteği başlatıldı"],
  ["first-text", "İlk yanıt metni geldi"],
  ["model-terminal", "Modelin bitiş kaydı geldi"],
  ["tts-request", "İlk seslendirme isteği gönderildi"],
  ["audio-event", "İlk eşleşen ses olayı geldi"],
  ["tts-ack", "İlk eşleşen seslendirme isteği onaylandı"],
  ["audio-graph", "İlk ses tarayıcı grafiğine alındı"],
  ["first-end", "İlk ses tarayıcıda doğal olarak bitti"],
] as const;

const finiteDuration = (value: number) => Number.isFinite(value) && value >= 0 && value <= 600_000;

const OUTCOMES = {
  complete: "Yanıt tamamlandı",
  cut: "Sesli tur kesildi",
  "model-error": "Yerel model yanıtı tamamlanmadı",
  "audio-error": "Seslendirme veya oynatma tamamlanmadı",
  "text-limit": "Model yanıt sınırına ulaştı",
  "no-spoken-output": "Model bir yanıt verdi ama seslendirilecek metin çıkmadı",
} as const satisfies Record<AcousticTurnOutcome, string>;

export function traceOutcomeLabel(outcome: AcousticTurnOutcome) {
  return OUTCOMES[outcome];
}

export const ACOUSTIC_WAIT_STEPS = [
  ["capture-result", "Son paket → tanınan metin"],
  ["accept-request", "Tanınan metin → isteğin kabulü"],
  ["begin-model", "Kabul → model isteği"],
  ["read-model", "Model isteği → ilk metin"],
  ["select-spoken-text", "İlk metin → seslendirilecek metin"],
  ["receive-audio", "Seslendirme isteği → eşleşen ses olayı"],
  ["prepare-audio", "Ses olayı → tarayıcı grafiği"],
  ["unresolved-at-stop", "Son ölçülen aşama → turun durması"],
] as const;
type WaitStep = typeof ACOUSTIC_WAIT_STEPS[number][0];
type WaitSample = Readonly<{ step: WaitStep; elapsedMs: number }>;
const FIRST_GRAPH_PATH = [
  ["model-request", "begin-model"],
  ["first-text", "read-model"],
  ["tts-request", "select-spoken-text"],
  ["audio-event", "receive-audio"],
  ["audio-graph", "prepare-audio"],
] as const satisfies readonly [AcousticTraceStage, WaitStep][];

/**
 * Non-overlapping intervals, not a sum of all observed milestones. Model
 * terminal and HTTP ACK can happen on either side of AudioReady, while the
 * first-graph lane runs. Report them above, never count them twice here.
 */
export function acousticFirstGraphWait(trace: AcousticTurnTrace) {
  const values = new Map(trace.points.map(point => [point.stage, point.ms]));
  const rows: WaitSample[] = [
    { step: "capture-result", elapsedMs: trace.finalFrameToTranscriptMs },
    { step: "accept-request", elapsedMs: trace.finalPcmToAcceptedMs },
  ];
  let from = 0;
  let reachedGraph = false;
  for (const [milestone, step] of FIRST_GRAPH_PATH) {
    const elapsed = values.get(milestone);
    if (elapsed === undefined || !finiteDuration(elapsed) || elapsed < from) break;
    rows.push({ step, elapsedMs: elapsed - from });
    from = elapsed;
    reachedGraph = milestone === "audio-graph";
  }
  if (!reachedGraph && trace.outcome !== "complete" && trace.totalAfterCaptureMs > from) {
    // A cut/timeout wait has no second endpoint for the unfinished phase.
    // Label as unresolved instead of pretending it was all inference/TTS.
    rows.push({ step: "unresolved-at-stop", elapsedMs: trace.totalAfterCaptureMs - from });
  }
  const largest = rows.reduce<WaitSample | null>((winner, row) =>
    !winner || row.elapsedMs > winner.elapsedMs ? row : winner, null);
  return { rows, largest, reachedGraph };
}

/** Safe fixed shape, deliberately different from a completed timing receipt. */
export function exportAcousticTurnTrace(trace: AcousticTurnTrace) {
  const rounded = (ms: number) => Math.round(ms * 1_000) / 1_000;
  const wait = acousticFirstGraphWait(trace);
  return {
    format: ACOUSTIC_TURN_FORMAT,
    birim: "ms",
    kapsam: "Yalnız bu yerel sesli turun yazılım aşamaları.",
    cihaz_olcumu: false,
    sonuc: trace.outcome,
    sessizlik_esigi: trace.silenceThresholdMs,
    ...(trace.estimatedWorkletDeliveryMs === undefined ? {} : {
      son_paket_aktarimi_tahmin: rounded(trace.estimatedWorkletDeliveryMs),
    }),
    son_paketten_taninan_metne: rounded(trace.finalFrameToTranscriptMs),
    taninan_metinden_istek_kabulune: rounded(trace.finalPcmToAcceptedMs),
    istek_kabulunden_sona: rounded(trace.totalAfterCaptureMs),
    // No absent or unqualified marker is fabricated or backfilled.
    asamalar: trace.points.map(point => ({ ad: point.stage, kabulden_sonra: rounded(point.ms) })),
    ilk_grafik_bekleme_dagilimi: wait.rows.map(row => ({ ad: row.step, sure: rounded(row.elapsedMs) })),
    ilk_grafik_kabul_edildi: wait.reachedGraph,
    ...(trace.core === undefined ? {} : { yerel_cekirdek: {
      kabulden_modele: trace.core.admissionMs,
      ...(trace.core.modelCheckMs === undefined ? {} : { model_katalog_kontrolu: trace.core.modelCheckMs }),
      model_baslangicindan_ilk_metne: trace.core.providerToFirstTextMs,
    } }),
  };
}
