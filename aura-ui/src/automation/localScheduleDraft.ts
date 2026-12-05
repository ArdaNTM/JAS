export const DRAFT_TIME_ZONES = ["Europe/Berlin", "Europe/Istanbul", "UTC"] as const;
export type DraftFrequency = "daily" | "weekdays" | "weekly" | "once";
export type DraftJob = "daily-summary" | "disk-reminder";
export type ScheduleDraft = {
  job: DraftJob;
  frequency: DraftFrequency;
  zone: string;
  time: string;
  weekday?: number;
  date?: string;
};

const minute = 60_000, hour = 60 * minute, day = 24 * hour;
const MAX_DAYS = 35, MAX_RESULTS = 5;
const split = [ "year", "month", "day", "hour", "minute" ] as const;

function asLocalClock(when: number, format: Intl.DateTimeFormat): number {
  const values = new Map(format.formatToParts(when).map(part => [part.type, Number(part.value)]));
  const [year, month, dayOfMonth, h, m] = split.map(key => values.get(key) ?? NaN);
  return Date.UTC(year, month - 1, dayOfMonth, h, m);
}

function localInstants(wall: number, format: Intl.DateTimeFormat): number[] {
  // Probe offsets around the prospective local time. Each accepted instant is
  // validated by a round trip, so a spring gap cannot silently shift a run.
  const possible = new Set<number>();
  for (let h = -36; h <= 36; h += 6) {
    const probe = wall + h * hour;
    const guess = wall - (asLocalClock(probe, format) - probe);
    if (asLocalClock(guess, format) === wall) possible.add(guess);
  }
  return [...possible].sort((a, b) => a - b);
}

export function previewScheduleDraft(draft: ScheduleDraft, referenceMs: number) {
  if (draft.job !== "daily-summary" && draft.job !== "disk-reminder") throw new Error("Bir kural örneği seç.");
  if (!DRAFT_TIME_ZONES.some(zone => zone === draft.zone)) throw new Error("Desteklenen bir saat dilimini seç.");
  const clock = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(draft.time);
  if (!clock) throw new Error("Saati 08:30 biçiminde gir.");
  if (!["daily", "weekdays", "weekly", "once"].includes(draft.frequency)) throw new Error("Tekrar biçimi geçersiz.");
  const weekday = draft.weekday ?? -1;
  if (draft.frequency === "weekly" && (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)) {
    throw new Error("Haftalık kural için gün seç.");
  }
  if (!Number.isFinite(referenceMs) || referenceMs < Date.UTC(2000, 0, 1) || referenceMs >= Date.UTC(2099, 0, 1)) {
    throw new Error("Önizleme için bilgisayar saati geçersiz.");
  }
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: draft.zone, calendar: "gregory", numberingSystem: "latn", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const nowLocal = asLocalClock(referenceMs, format);
  const localMidnight = Math.floor(nowLocal / day) * day;
  const timeMs = Number(clock[1]) * hour + Number(clock[2]) * minute;
  const dates: { atUtc: string; local: string; repeatedHour: boolean }[] = [];
  const skippedLocal: string[] = [];
  if (draft.frequency === "once") {
    const input = draft.date ?? "";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(input) ? Date.parse(input + "T00:00:00Z") : NaN;
    if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== input
        || date < localMidnight || date >= localMidnight + MAX_DAYS * day) {
      throw new Error("Bugün ile önümüzdeki 34 gün arasında geçerli bir tarih seç.");
    }
    const wall = date + timeMs;
    const label = input + " " + draft.time;
    const choices = localInstants(wall, format);
    if (!choices.length) skippedLocal.push(label);
    else if (choices[0] <= referenceMs) throw new Error("Tek seferlik hatırlatma gelecekte olmalı.");
    else dates.push({ atUtc: new Date(choices[0]).toISOString(), local: label, repeatedHour: choices.length > 1 });
    return { kind: "preview-only" as const, zone: draft.zone, dates, skippedLocal };
  }
  for (let delta = 0; delta < MAX_DAYS && dates.length < MAX_RESULTS; delta++) {
    const date = localMidnight + delta * day;
    const d = new Date(date).getUTCDay();
    if (draft.frequency === "weekly" && d !== weekday || draft.frequency === "weekdays" && (d === 0 || d === 6)) continue;
    const wall = date + timeMs;
    const label = new Date(wall).toISOString().slice(0, 16).replace("T", " ");
    const choices = localInstants(wall, format);
    if (!choices.length) {
      if (wall > nowLocal) skippedLocal.push(label);
      continue;
    }
    // A repeated wall clock means one occurrence. Do not retry at its later
    // occurrence if the earlier one is already at or before the reference.
    if (choices[0] <= referenceMs) continue;
    dates.push({ atUtc: new Date(choices[0]).toISOString(), local: label, repeatedHour: choices.length > 1 });
  }
  return { kind: "preview-only" as const, zone: draft.zone, dates, skippedLocal };
}

export type ScheduleSimulationDecision = "would-run" | "duplicate" | "paused";
export type ScheduleSimulationStep =
  | { kind: "occurrence"; atUtc: string; local: string; decision: ScheduleSimulationDecision }
  | { kind: "pause" };

/** Replay a small synthetic sequence, never a timer or notification runner. */
export function simulateScheduleDraft(
  preview: ReturnType<typeof previewScheduleDraft>,
  pauseAfterFirst: boolean,
): ScheduleSimulationStep[] {
  const [first, ...later] = preview.dates.slice(0, MAX_RESULTS);
  if (!first) return [];

  const steps: ScheduleSimulationStep[] = [];
  const seen = new Set<string>();
  let paused = false;
  function simulateOccurrence(date: typeof first) {
    // Recurrence belongs to a single configured rule; dedup by its local clock.
    const decision = paused ? "paused" : seen.has(date.local) ? "duplicate" : "would-run";
    if (decision === "would-run") seen.add(date.local);
    steps.push({ kind: "occurrence", atUtc: date.atUtc, local: date.local, decision });
  }

  simulateOccurrence(first);
  simulateOccurrence(first); // Example re-delivery of the very same occurrence.
  if (pauseAfterFirst) {
    paused = true;
    steps.push({ kind: "pause" });
    simulateOccurrence(first); // A pause takes precedence even over re-delivery.
  }
  later.forEach(simulateOccurrence);
  return steps;
}
