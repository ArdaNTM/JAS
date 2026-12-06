export type HudCaptureSession = { token: string; until: number; remaining: number };

export function activeHudCaptureSession(session: HudCaptureSession | null, now: number): HudCaptureSession | null {
  return session && session.remaining > 0 && session.until > now ? session : null;
}

export class HudRequestFailure extends Error {}

export function hudRequestError(status: number): HudRequestFailure {
  if (status === 403) return new HudRequestFailure("Bu işleme izin verilmedi.");
  if (status === 503) return new HudRequestFailure("AURA Çekirdeği bu işlemi şu anda yapamıyor.");
  return new HudRequestFailure("İşlem tamamlanamadı. Yeniden deneyebilirsin.");
}

const taskStates: Readonly<Record<string, string>> = {
  pending: "Bekliyor", ready: "Başlamaya hazır", running: "Sürüyor", compensating: "Geri alma işlemi sürüyor",
  succeeded: "Tamamlandı", failed: "Başarısız", cancelled: "İptal edildi", timed_out: "Süre doldu", blocked: "Engellendi",
};
const alertReasons: Readonly<Record<string, string>> = {
  overdue: "Son tarih geçti", dependency: "Başka bir görev bekleniyor",
};

export function describeHudBriefingRows(rows: readonly unknown[]): string {
  const known = (labels: Readonly<Record<string, string>>, value: string) =>
    Object.hasOwn(labels, value) ? labels[value] : undefined;
  return rows.slice(0, 12).flatMap(value => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    if (typeof row.goal !== "string" || typeof row.state !== "string") return [];
    const state = known(taskStates, row.state) ?? "Görev durumu bilinmiyor";
    const reason = typeof row.reason === "string" && row.reason !== row.state
      ? known(alertReasons, row.reason) ?? known(taskStates, row.reason) ?? "Uyarı nedeni bilinmiyor" : "";
    return [[row.goal.slice(0, 240), state, reason].filter(Boolean).join(" · ")];
  }).join("\n") || "Kayıt yok.";
}
