export type HudAction = "evolution" | "panel" | "visualization" | "screen" | "briefing" | "session";
export class HudHttpError extends Error {
  readonly status: number;
  constructor(status: number) { super("HUD request failed"); this.status = status; }
}

const actions: Record<HudAction, string> = {
  evolution: "Kendini geliştirme durumu değiştirilemedi.",
  panel: "Görsel paneli açılamadı.",
  visualization: "Görselleştirme paneli açılamadı.",
  screen: "Ekran okunamadı.",
  briefing: "Günün planı ve uyarılar açılamadı.",
  session: "Ekran okuma oturumu açılamadı.",
};
export function hudActionError(action: HudAction, cause: unknown): string {
  const hint = cause instanceof HudHttpError && (cause.status === 401 || cause.status === 403)
    ? " Bu işlem için izin verilemedi." : cause instanceof HudHttpError && cause.status === 503
    ? " İlgili AURA hizmeti şu anda kullanılamıyor." : " Yeniden deneyebilirsin.";
  return actions[action] + hint;
}
export function hudPanelLabel(kind: string): string {
  if (kind.startsWith("vision")) return "Ekran incelemesi";
  switch (kind) {
    case "game": return "Oyun stüdyosu";
    case "hologram": return "3B hologram";
    case "briefing": return "Gün özeti";
    case "object": return "Görsel nesne";
    default: return "AURA paneli";
  }
}
