export type SourceComparison = "not-checked" | "checking" | "match" | "mismatch" | "unavailable";

const sourceLabels: Readonly<Record<SourceComparison, string>> = {
  "not-checked": "Seçilen dosya henüz karşılaştırılmadı.",
  checking: "Seçilen dosyanın özeti hesaplanıyor.",
  match: "Seçilen dosyanın SHA-256 özeti eşleşti.",
  mismatch: "Seçilen dosyanın SHA-256 özeti eşleşmedi.",
  unavailable: "Yerel özet karşılaştırması tamamlanamadı.",
};

/** A local digest outcome cannot promote any downstream review stage. */
export function quarantineReviewStages(comparison: SourceComparison, proposedTests: number) {
  return [
    { id: "proposal", label: "Karantina taslağı", detail: "Bekleyen taslak ve kaynak özeti panelde mevcut." },
    { id: "source", label: "Yerel kaynak eşleşmesi", detail: sourceLabels[comparison] },
    { id: "tests", label: "Bağımsız doğrulama", detail: `${proposedTests} test önerildi. Test sonucu veya bağımsız kanıt bu panelde yok.` },
    { id: "owner", label: "Owner onayı", detail: "Bekliyor. Bu panel onay vermez veya aracı etkinleştirmez." },
  ] as const;
}
