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
    provider_to_visible_text: VoiceDurationSummary;
    completed_provider_to_cleanup: VoiceDurationSummary;
    sample_limit: number;
    ollama_reported: { load: VoiceDurationSummary; prompt: VoiceDurationSummary; generation: VoiceDurationSummary };
  } | null;
};
