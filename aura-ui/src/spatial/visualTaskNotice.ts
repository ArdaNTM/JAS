type Notice = "approval" | "succeeded" | "failed";
export const visualTaskNoticeText: Record<Notice, string> = {
  approval: "Bu görev Owner onayı bekliyor.",
  succeeded: "Bu görev için tamamlanma olayı alındı.",
  failed: "Bu görev için başarısızlık olayı alındı.",
};

/** Only fixed labels for the currently selected task; never reveal event text or IDs. */
export function visualTaskNotice(taskId: string | null, awaiting: boolean, events: readonly unknown[]): Notice | null {
  if (!taskId) return null;
  if (awaiting) return "approval";
  for (const raw of events.slice(-24).reverse()) {
    if (typeof raw !== "object" || raw === null) continue;
    const event = raw as { id?: unknown; event?: unknown; payload?: { task_id?: unknown } };
    if (typeof event.id !== "string" || !event.id || event.payload?.task_id !== taskId) continue;
    if (event.event === "TaskSucceeded") return "succeeded";
    if (event.event === "TaskFailed") return "failed";
  }
  return null;
}
