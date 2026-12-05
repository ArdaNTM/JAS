import { previewScheduleDraft, type DraftJob, type ScheduleDraft } from "./localScheduleDraft.ts";

type Occurrence = ReturnType<typeof previewScheduleDraft>["dates"][number];
type Clock = {
  now(): number;
  later(callback: () => void, delay: number): () => void;
};

const defaultClock: Clock = {
  now: Date.now,
  later(callback, delay) {
    const timer = setTimeout(callback, delay);
    return () => clearTimeout(timer);
  },
};

export type ReminderNotice = { job: DraftJob; occurrence: Occurrence };
const MAX_POLL_MS = 60_000;
const LATE_GRACE_MS = 90_000;

// One rule runs only in the open application. No persistence or operating
// system notifications; a due occurrence only updates the HUD.
export function startSessionReminder(draft: ScheduleDraft, callbacks: {
  next(occurrence: Occurrence): void;
  deliver(notice: ReminderNotice): void;
  unavailable(): void;
  completed?(): void;
}, clock = defaultClock): () => void {
  const rule = { ...draft };
  let target = previewScheduleDraft(rule, clock.now()).dates[0];
  if (!target) throw new Error("Bu kural için yaklaşan bir saat bulunamadı.");
  let cancelTimer: (() => void) | undefined;
  let stopped = false;

  function stop() {
    stopped = true;
    cancelTimer?.();
    cancelTimer = undefined;
  }

  function tick() {
    if (stopped) return;
    cancelTimer = undefined;
    const now = clock.now();
    const due = Date.parse(target.atUtc);
    if (!Number.isFinite(now)) {
      stop();
      callbacks.unavailable();
      return;
    }
    if (now >= due) {
      // Advance the rule before delivery so a fall-back clock change cannot
      // repeat an occurrence. If the machine slept, skip stale reminders.
      const current = target;
      if (rule.frequency === "once") {
        stop();
        callbacks.completed?.();
        if (now - due <= LATE_GRACE_MS) callbacks.deliver({ job: rule.job, occurrence: current });
        return;
      }
      try {
        const following = previewScheduleDraft(rule, Math.max(now, due)).dates[0];
        if (!following) throw new Error();
        target = following;
      } catch {
        stop();
        callbacks.unavailable();
        return;
      }
      callbacks.next(target);
      if (!stopped && now - due <= LATE_GRACE_MS) callbacks.deliver({ job: rule.job, occurrence: current });
    }
    if (!stopped) {
      const remaining = Date.parse(target.atUtc) - now;
      cancelTimer = clock.later(tick, Math.min(MAX_POLL_MS, Math.max(100, remaining)));
    }
  }

  callbacks.next(target);
  tick();
  return stop;
}
