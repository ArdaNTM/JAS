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
