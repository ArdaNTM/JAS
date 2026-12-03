export type VoiceNotice = { key: string; text: string };
export const approvalNotice = "AURA: bir görev yerel Owner onayı bekliyor.";
const notices = {
  TaskSucceeded: "AURA: arka plan görevi tamamlandı.",
  TaskFailed: "AURA: arka plan görevi tamamlanamadı.",
} as const;

export function taskVoiceNotice(event: {
  event?: string; id?: string; timestamp?: string; payload?: Record<string, unknown>;
}, taskId: string | null, enabledSince: number, now: number): VoiceNotice | null {
  const name = event.event;
  if (!taskId || event.payload?.task_id !== taskId || !event.id
    || (name !== "TaskSucceeded" && name !== "TaskFailed")) return null;
  const eventTime = Date.parse(event.timestamp ?? "");
  if (!Number.isFinite(eventTime) || eventTime < enabledSince
    || eventTime > now + 5_000 || now - eventTime > 60_000) return null;
  // At most one terminal message per task. Ignore all payload text.
  return { key: "terminal:" + taskId, text: notices[name] };
}

export function isVoiceQuietHour(hour: number) {
  return hour >= 22 || hour < 8;
}


export type OperationalNotice = { code: "service_failed" | "capability_unavailable"; at: number };
const operationalPhrases = {
  service_failed: "AURA: bir yerel servis hata bildirdi. Sistem panelini incele.",
  capability_unavailable: "AURA: bir yerel yetenek kullanılamıyor. Sistem panelini incele.",
} as const;

export function parseOperationalNotice(code: unknown, timestamp: unknown): OperationalNotice | null {
  if (code !== "service_failed" && code !== "capability_unavailable") return null;
  if (typeof timestamp !== "string") return null;
  const at = Date.parse(timestamp);
  return Number.isFinite(at) ? { code, at } : null;
}

export function operationalVoiceNotice(notice: OperationalNotice | null, enabledAt: number, now: number): VoiceNotice | null {
  if (!notice || notice.at < enabledAt || notice.at > now + 5_000 || now - notice.at > 15_000) return null;
  return { key: "operational:" + notice.code + ":" + Math.floor(notice.at / 60_000),
    text: operationalPhrases[notice.code] };
}
