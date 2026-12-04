export type LocalPanelIntent = "agenda" | "system_status";

const agenda = new Set([
  "bugün ne yapacağım", "bugün ne yapacağım söyle", "bugünkü planım ne", "bugün planım ne",
  "günün planı", "günlük planımı göster", "ajandamı göster", "yerel takvimi göster",
]);
const status = new Set([
  "sistem durumu", "sistem durumunu göster", "aura durumunu göster",
  "çekirdek durumunu göster", "core durumunu göster",
]);

/** Exact phrases only: recognized requests navigate, never query or execute tools. */
export function parseLocalPanelIntent(raw: string): LocalPanelIntent | null {
  if (!raw || raw.length > 120 || /[\r\n]/.test(raw)) return null;
  const text = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[.!?]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:hey )?aura[ ,]+/, "").replace(/^lütfen /, "").replace(/,? lütfen$/, "");
  if (agenda.has(text)) return "agenda";
  if (status.has(text)) return "system_status";
  return null;
}
