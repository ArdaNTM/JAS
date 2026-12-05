import { quarantineReviewStages, type SourceComparison } from "./quarantineReviewStages.ts";

export function quarantineReviewChecklist(expected: string, comparison: SourceComparison, proposedTests: number): string | null {
  if (!/^[a-f0-9]{64}$/.test(expected) || !Number.isSafeInteger(proposedTests)
    || proposedTests < 0 || proposedTests > 1000 || comparison === "checking") return null;
  const stages = quarantineReviewStages(comparison, proposedTests);
  return [
    "AURA · İmzasız karantina inceleme notu",
    "Bu dosya onay, imza, kaynak güvenliği veya test sonucu değildir.",
    "",
    "Beklenen SHA-256: " + expected,
    ...stages.map(stage => stage.label + ": " + stage.detail),
    "",
    "[ ] Kaynağın kökenini ve lisansını bağımsız olarak kontrol et.",
    "[ ] İlgili testler için bağımsız çalıştırma kanıtını incele.",
    "[ ] Owner kararını ayrı yetkili akışta ver.",
    "",
  ].join("\n");
}
