export const liveVoiceFailureMessages = {
  live_voice_model_unverified: "Onaylı yerel sohbet modeli bulunamadı veya değişti. Başka model kullanılmadı.",
  live_voice_busy: "Yerel model meşgul. Kısa bir süre sonra Hey AURA diyerek tekrar konuşabilirsin.",
  live_voice_first_text_timeout: "Yerel model zamanında yanıt vermedi. Hey AURA diyerek tekrar deneyebilirsin.",
  live_voice_stalled: "Yerel model yanıtı sürdüremedi. Hey AURA diyerek tekrar deneyebilirsin.",
  live_voice_total_timeout: "Yerel model yanıtı zamanında tamamlayamadı.",
} as const;

export type LiveVoiceFailure = keyof typeof liveVoiceFailureMessages;

export function isLiveVoiceFailure(value: unknown): value is LiveVoiceFailure {
  return typeof value === "string" && Object.hasOwn(liveVoiceFailureMessages, value);
}

export const liveVoiceModelProfileLabels = {
  verify_each_turn: "Sesli sohbet için ayrı model seçili. Yerelde kurulu olduğu her istekte denetlenir.",
  invalid_selection: "Ayrı model seçimi eksik veya geçersiz. Başka model kullanılmaz.",
} as const;

export const liveVoicePrewarmLabels = {
  disabled: "Kapalı.",
  not_requested: "Yakın zamanda doğrulanmış istek yok.",
  pending: "Yerel modelin ön yükleme yanıtı bekleniyor.",
  acknowledged: "Model yükleme isteğini onayladı. Modelin hâlâ bellekte olduğu doğrulanmadı.",
  unavailable: "Yerel model ön yüklemeyi doğrulamadı.",
  preempted: "Ön yükleme durduruldu.",
} as const;

export const liveVoiceOutcomeLabels = {
  complete: "Model metni tamamladı",
  token_limit: "Model metni sınırda kesti",
  busy: "Model meşgul",
  model_unverified: "Onaylı yerel sohbet modeli doğrulanamadı",
  first_text_timeout: "İlk metin süresi doldu",
  stalled: "Metin akışı kesildi",
  total_timeout: "Toplam metin süresi doldu",
  disconnected: "İstemci bağlantısı kapandı",
  provider_error: "Model yanıtı alınamadı",
} as const;

export type VoiceDurationSummary = {
  samples: number;
  median_ms: number | null;
  p95_ms: number | null;
};

const piperWorkerLabels = {
  cold: "Türkçe ses işlemi henüz hazır değil.",
  ready: "Türkçe ses işlemi yerelde hazır. Oynatma doğrulanmadı.",
  restarting: "Kesilen yanıttan sonra Türkçe ses yeniden hazırlanıyor.",
  timeout: "Türkçe sesin yeniden hazırlanması zaman aşımına uğradı.",
  unconfirmed: "Türkçe ses işleminin durumu doğrulanamadı.",
} as const;

const piperReadLabels = {
  provider_busy: "Ses işlemi meşgul olduğu için bu kontrolde durum okunmadı.",
  read_timeout: "Ses işleminin durum bilgisi zamanında alınamadı.",
  verification_failed: "Türkçe sesin durum bilgisi doğrulanamadı.",
} as const;

export type LocalPiperContinuity = {
  state: keyof typeof piperWorkerLabels;
  recovery_enabled: boolean | null;
  read: "observed" | keyof typeof piperReadLabels;
};

export function describeLocalPiperContinuity(sample: LocalPiperContinuity): string {
  if (sample?.read === "observed" && typeof sample.recovery_enabled === "boolean"
      && Object.hasOwn(piperWorkerLabels, sample.state)) return piperWorkerLabels[sample.state];
  if (sample && Object.hasOwn(piperReadLabels, sample.read)) {
    return piperReadLabels[sample.read as keyof typeof piperReadLabels];
  }
  return piperWorkerLabels.unconfirmed;
}

export type LiveVoiceDiagnostics = {
  prewarm: keyof typeof liveVoicePrewarmLabels;
  local_model_profile?: keyof typeof liveVoiceModelProfileLabels;
  piper_continuity?: LocalPiperContinuity;
  turns: {
    active: boolean;
    waiting: boolean;
    outcomes: Record<keyof typeof liveVoiceOutcomeLabels, number>;
    admission: VoiceDurationSummary;
    model_catalog_check?: { accepted: VoiceDurationSummary; refused: VoiceDurationSummary };
    provider_to_visible_text: VoiceDurationSummary;
    completed_provider_to_cleanup: VoiceDurationSummary;
    sample_limit: number;
    ollama_reported: { load: VoiceDurationSummary; prompt: VoiceDurationSummary; generation: VoiceDurationSummary };
  } | null;
};

type DataRow = Record<string, unknown>;
function row(value: unknown): DataRow | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as DataRow : null;
}

function known<const Names extends Record<string, string>>(names: Names, input: unknown): input is Extract<keyof Names, string> {
  return typeof input === "string" && Object.hasOwn(names, input);
}

function boundedInteger(value: unknown, min: number, max: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
}

function durationRow(input: unknown, sampleLimit: number): VoiceDurationSummary | null {
  const value = row(input);
  if (!value || !boundedInteger(value.samples, 0, sampleLimit)) return null;
  const { samples, median_ms, p95_ms } = value;
  if (samples === 0) return median_ms === null && p95_ms === null ? { samples, median_ms: null, p95_ms: null } : null;
  return boundedInteger(median_ms, 0, 120_000) && boundedInteger(p95_ms, median_ms, 120_000)
    ? { samples, median_ms, p95_ms } : null;
}

function piperRow(input: unknown): LocalPiperContinuity | undefined {
  const value = row(input);
  if (!value || !known(piperWorkerLabels, value.state)) return;
  if (value.read === "observed" && typeof value.recovery_enabled === "boolean") {
    return { state: value.state, read: value.read, recovery_enabled: value.recovery_enabled };
  }
  if (known(piperReadLabels, value.read) && value.recovery_enabled === null) {
    return { state: "unconfirmed", read: value.read, recovery_enabled: null };
  }
}

function turnRow(input: unknown): LiveVoiceDiagnostics["turns"] | undefined {
  if (input === null) return null;
  const value = row(input);
  if (!value || typeof value.active !== "boolean" || typeof value.waiting !== "boolean"
      || !boundedInteger(value.sample_limit, 1, 128)) return;
  const limit = value.sample_limit;
  const admission = durationRow(value.admission, limit);
  const firstText = durationRow(value.provider_to_visible_text, limit);
  const cleanup = durationRow(value.completed_provider_to_cleanup, limit);
  const reported = row(value.ollama_reported);
  const load = durationRow(reported?.load, limit);
  const prompt = durationRow(reported?.prompt, limit);
  const generation = durationRow(reported?.generation, limit);
  const counts = row(value.outcomes);
  if (!counts || !admission || !firstText || !cleanup || !load || !prompt || !generation) return;
  const outcomes = {} as NonNullable<LiveVoiceDiagnostics["turns"]>["outcomes"];
  for (const status of Object.keys(liveVoiceOutcomeLabels) as (keyof typeof liveVoiceOutcomeLabels)[]) {
    const count = counts[status];
    // Older Core builds did not report every outcome. An absent count is
    // omitted by the UI; malformed present counts cannot look like success.
    if (count === undefined && !Object.hasOwn(counts, status)) outcomes[status] = 0;
    else if (boundedInteger(count, 0, Number.MAX_SAFE_INTEGER)) outcomes[status] = count;
    else return;
  }
  const modelCatalog = row(value.model_catalog_check);
  const accepted = durationRow(modelCatalog?.accepted, limit);
  const refused = durationRow(modelCatalog?.refused, limit);
  return {
    active: value.active, waiting: value.waiting, sample_limit: limit, outcomes,
    admission, provider_to_visible_text: firstText, completed_provider_to_cleanup: cleanup,
    ollama_reported: { load, prompt, generation },
    ...(accepted && refused ? { model_catalog_check: { accepted, refused } } : {}),
  };
}

/** Do not retain or present raw provider/model fields from a loopback response. */
export function readLiveVoiceDiagnostics(input: unknown): LiveVoiceDiagnostics {
  const value = row(input);
  if (!value || !known(liveVoicePrewarmLabels, value.prewarm)) throw Error("Yerel ses ölçümü geçersiz.");
  const turns = turnRow(value.turns);
  if (turns === undefined) throw Error("Yerel ses ölçümü geçersiz.");
  const piper = piperRow(value.piper_continuity);
  return { prewarm: value.prewarm, turns,
    ...(known(liveVoiceModelProfileLabels, value.local_model_profile) ? { local_model_profile: value.local_model_profile } : {}),
    ...(piper ? { piper_continuity: piper } : {}),
  };
}
