const TITLES = {
  PlanStepStarted: "Plan adımı başladı",
  PlanStepCompleted: "Plan adımı sonuçlandı",
  TaskSucceeded: "Görev tamamlandı",
  TaskFailed: "Görev tamamlanamadı",
} as const;
const STATES = {
  succeeded: "Başarılı", failed: "Başarısız", cancelled: "İptal edildi",
  skipped: "Atlandı", running: "Çalışıyor", pending: "Bekliyor",
} as const;

export type TaskEvent = {
  id: string;
  event: keyof typeof TITLES;
  task_id: string;
  timestamp: string;
  data: { task_id: string; state?: keyof typeof STATES };
};

const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

/** Keep only the real Core live_api projection needed for local status. */
export function projectTaskEvent(value: unknown, taskId: string): TaskEvent | null {
  if (!object(value) || value.source !== "agent_executor" || value.task_id !== taskId
      || typeof value.event !== "string" || !Object.hasOwn(TITLES, value.event)
      || typeof value.id !== "string" || !value.id || value.id.length > 128
      || typeof value.timestamp !== "string" || value.timestamp.length > 64 || !Number.isFinite(Date.parse(value.timestamp))
      || !object(value.data) || value.data.task_id !== taskId) return null;
  const state = value.data.state;
  const data: TaskEvent["data"] = { task_id: taskId };
  if (typeof state === "string" && Object.hasOwn(STATES, state)) data.state = state as keyof typeof STATES;
  return { id: value.id, event: value.event as keyof typeof TITLES, task_id: taskId, timestamp: value.timestamp, data };
}

export function readTaskEventFrame(frame: unknown, taskId: string): TaskEvent | null {
  if (typeof frame !== "string" || frame.length > 4096) return null;
  try { return projectTaskEvent(JSON.parse(frame), taskId); }
  catch { return null; }
}

export function taskEventLabel(event: TaskEvent): string {
  return TITLES[event.event] + (event.data.state ? " · " + STATES[event.data.state] : "");
}
