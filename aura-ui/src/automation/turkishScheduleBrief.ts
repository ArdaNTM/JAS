import { DRAFT_TIME_ZONES, type ScheduleDraft } from "./localScheduleDraft.ts";

export const MAX_SCHEDULE_BRIEF_LENGTH = 120;

const quickBrief = /^(bugün|yarın|her gün|her sabah|hafta içi)(?: saat)? ([01]\d|2[0-3]):([0-5]\d)(?:'?(?:da|de|ta|te))? (günlük özeti|disk alanını kontrol etmeyi) hatırlat$/u;

export type ScheduleBriefResult =
  | { kind: "ready"; draft: ScheduleDraft }
  | { kind: "unsupported" | "choose-zone" | "invalid-clock" };

export function parseTurkishScheduleBrief(input: string, zone: string, referenceMs: number): ScheduleBriefResult {
  if (input.length > MAX_SCHEDULE_BRIEF_LENGTH || /[\r\n]/.test(input)) return { kind: "unsupported" };
  const clean = input.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[’‘]/g, "'").replace(/[.!]$/, "").replace(/\s+/gu, " ");
  const match = quickBrief.exec(clean);
  if (!match) return { kind: "unsupported" };
  if (!DRAFT_TIME_ZONES.some(candidate => candidate === zone)) return { kind: "choose-zone" };
  const [, when, h, m, subject] = match;
  const job = subject === "günlük özeti" ? "daily-summary" : "disk-reminder";
  const time = h + ":" + m;
  if (when === "hafta içi") return { kind: "ready", draft: { job, zone, time, frequency: "weekdays" } };
  if (when === "her gün" || when === "her sabah") {
    if (when === "her sabah" && Number(h) >= 12) return { kind: "unsupported" };
    return { kind: "ready", draft: { job, zone, time, frequency: "daily" } };
  }

  if (!Number.isFinite(referenceMs) || referenceMs < Date.UTC(2000, 0, 1) || referenceMs >= Date.UTC(2099, 0, 1)) {
    return { kind: "invalid-clock" };
  }
  const fields = new Map(new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(referenceMs).map(part => [part.type, Number(part.value)]));
  // Advance the civil calendar date rather than adding 24 hours to the live instant.
  const day = Date.UTC(fields.get("year")!, fields.get("month")! - 1, fields.get("day")! + Number(when === "yarın"));
  const date = new Date(day).toISOString().slice(0, 10);
  return { kind: "ready", draft: { job, zone, time, frequency: "once", date } };
}
