export function microphoneErrorTr(cause: unknown): string {
  const name = cause instanceof Error ? cause.name : null;
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Mikrofon izni verilmedi. Tarayıcı ayarlarını kontrol edip yeniden dene.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "Kullanılabilir mikrofon bulunamadı.";
    case "NotReadableError":
    case "TrackStartError":
      return "Mikrofon açılamadı. Başka bir uygulama kullanıyor olabilir.";
    default:
      return "Mikrofona erişilemedi. Bağlantıyı ve mikrofon iznini kontrol edip yeniden dene.";
  }
}

export function transcriptionErrorTr(cause: unknown): string {
  const code = cause && typeof cause === "object" && "code" in cause ? cause.code : null;
  switch (code) {
    case "stt_model_load_failed":
      return "Yerel ses tanıma modeli yüklenemedi. Model ayarını ve kullanılabilir belleği kontrol et.";
    case "stt_dependency_unavailable":
      return "Yerel ses tanıma kullanılamıyor. AURA Core kurulumunu kontrol et.";
    case "unauthorized":
    case "forbidden":
      return "Ses tanıma için oturum iznin doğrulanamadı. Oturumunu kontrol et.";
    default:
      return "Ses metne dönüştürülemedi. Yeniden denemek için Mikrofon’a bas.";
  }
}
