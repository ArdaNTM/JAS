import type { VoiceSessionState } from "../voice/sessionState";

export type AstralSignalMode = VoiceSessionState | "offline" | "wake" | "arming" | "checking" | "limited" | "recognizing" | "acoustic_stopped";
export const astralSignals = {
  idle: { label: "Hazır", mark: "rest", description: "AURA yeni bir istek bekliyor." },
  checking: { label: "Çekirdek bağlantısı kontrol ediliyor", mark: "checking", description: "İlk bağlantı kontrolü henüz sonuçlanmadı. Mikrofonun durumu bu işaretten anlaşılmaz." },
  arming: { label: "Mikrofon hazırlanıyor", mark: "arming", description: "Mikrofon açılışı sürüyor; dinleme henüz doğrulanmadı. Açılışı iptal edebilirsin." },
  wake: { label: "Uyandırma sözü bekleniyor", mark: "wake", description: "Mikrofon bu oturum için açık. AURA, ses ayarlarında belirtilen uyandırma sözünü bekliyor." },
  listening: { label: "Dinliyor", mark: "listen", description: "Etkin sesli oturum komutunu alıyor." },
  processing: { label: "İşliyor", mark: "work", description: "AURA isteğin üzerinde çalışıyor." },
  responding: { label: "Yanıt hazırlıyor", mark: "work", description: "AURA yanıtı hazırlıyor; henüz konuşmuyor." },
  speaking: { label: "Konuşuyor", mark: "speak", description: "AURA yanıtı seslendiriyor." },
  awaiting_approval: { label: "Onay bekliyor", mark: "review", description: "Devam etmek için ayrı bir onay gerekiyor." },
  offline: { label: "Çekirdek çevrimdışı", mark: "offline", description: "Çekirdek bağlantısı yok. Bu, mikrofonun kapalı olduğunu göstermez." },
  error: { label: "Hata", mark: "offline", description: "Bir işlem tamamlanamadı. Görünen uyarıyı kontrol et." },
  limited: { label: "Çekirdek sınırlı çalışıyor", mark: "limited", description: "Çekirdeğe ulaşıldı ancak bazı hizmetleri kullanılamıyor. Mikrofonun durumu ayrı gösterilir." },
  recognizing: { label: "Sesi metne çeviriyor", mark: "recognizing", description: "AURA biten kaydı yerelde metne çeviriyor. Mikrofon açık kalır, ancak bu işlem bitene kadar yeni bir kayıt alınmaz." },
  acoustic_stopped: { label: "Akustik sohbet durdu", mark: "acoustic-stop", description: "Bu akustik oturumun mikrofonu bırakıldı. Aynı oturum yeniden başlamaz; ses ayarlarından yeni bir oturum başlatabilirsin." },
} as const satisfies Record<AstralSignalMode, {label: string; mark: string; description: string}>;

export const astralSignalPaths = {
  rest: "M76 128h8",
  checking: "M74 127v-2h3m6 0h3v2m0 4v2h-3m-6 0h-3v-2",
  arming: "M75 124h10m-9 0 4 5 4-5m-8 10 4-5 4 5m-9 0h10",
  wake: "m76 130 4-4 4 4",
  listen: "M75 132v-3m5 3v-8m5 8v-5",
  work: "M75 130h2m2 0h2m2 0h2",
  speak: "M76 131v-4h2l3-3v10l-3-3Zm8-4q3 2 0 4",
  review: "M76 129v-2a4 4 0 0 1 8 0v2m-9 0h10v5H75Z",
  "acoustic-stop": "M76 126h8v6h-8Zm-2 0v6m12-6v6",
  recognizing: "M74 126h4m-4 3h7m-7 3h4m5-6v6",
  limited: "M74 129h4m4-3h4m-4 6h4",
  offline: "m77 126 6 6m0-6-6 6",
} as const;
