export type HologramAction = "split" | "assemble" | "reset" | "pause-animation" | "resume-animation" | "show-flow" | "hide-flow" | "zoom-in" | "zoom-out" | "rotate-left" | "rotate-right";
export type HologramSubject = "motor" | "room" | "house" | "character" | null;
export type HologramIntent = { action: HologramAction; subject: HologramSubject };

const subjects: Readonly<Record<string, HologramSubject>> = {
  motoru: "motor", "motor modelini": "motor", "porsche motorunu": "motor",
  odayı: "room", "odayi": "room", "ofisi": "room", "stüdyoyu": "room",
  evi: "house", karakteri: "character", robotu: "character", modeli: null, sahneyi: null,
};
const actions: ReadonlyArray<[RegExp, HologramAction]> = [
  [/^(?:yak[ıi]nlaşt[ıi]r|biraz yak[ıi]nlaşt[ıi]r|yak[ıi]nlaşt[ıi]r[ıi]r m[ıi]s[ıi]n)$/, "zoom-in"],
  [/^(?:uzaklaşt[ıi]r|biraz uzaklaşt[ıi]r|uzaklaşt[ıi]r[ıi]r m[ıi]s[ıi]n)$/, "zoom-out"],
  [/^(?:sola döndür|sola çevir|sola döndürür müsün)$/, "rotate-left"],
  [/^(?:sağa döndür|sağa çevir|sağa döndürür müsün)$/, "rotate-right"],
  [/^(?:parçalarına ay[ıi]r|parçala|parçalar[ıi] ay[ıi]r|parçalar[ıi]n[ıi] ay[ıi]r|parçalarına ayırır mısın)$/, "split"],
  [/^(?:birleştir|parçalar[ıi] birleştir|parçalar[ıi]n[ıi] birleştir|eski haline getir|yeniden birleştir)$/, "assemble"],
  [/^(?:görünümü s[ıi]f[ıi]rla|kameray[ıi] s[ıi]f[ıi]rla|başlangıç görünümüne dön)$/, "reset"],
  [/^(?:animasyonu durdur|animasyonu duraklat|hareketi durdur|motor animasyonunu durdur|motor animasyonunu duraklat)$/, "pause-animation"],
  [/^(?:animasyonu sürdür|animasyona devam et|motor animasyonunu sürdür|motor animasyonuna devam et)$/, "resume-animation"],
  [/^(?:ak[ıi]ş[ıi] göster|enerji ak[ıi]ş[ıi]n[ıi] göster|motorun enerji ak[ıi]ş[ıi]n[ıi] göster)$/, "show-flow"],
  [/^(?:ak[ıi]ş[ıi] gizle|enerji ak[ıi]ş[ıi]n[ıi] gizle|motorun enerji ak[ıi]ş[ıi]n[ıi] gizle)$/, "hide-flow"],
];

export function parseHologramIntent(raw: string): HologramIntent | null {
  if (raw.length > 180 || /[\n\r]/.test(raw)) return null;
  let text = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[.!?]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:hey )?aura[ ,]+/, "").replace(/^lütfen /, "").replace(/,? lütfen$/, "");
  let subject: HologramSubject = null;
  for (const [prefix, kind] of Object.entries(subjects)) {
    if (text.startsWith(prefix + " ")) {
      subject = kind;
      text = text.slice(prefix.length + 1);
      break;
    }
  }
  for (const [pattern, action] of actions) {
    if (pattern.test(text)) return { action, subject };
  }
  return null;
}

const subjectsByModel: Readonly<Record<string, HologramSubject>> = {
  "motor-v1": "motor", "room-v1": "room", "house-v1": "house", "character-v1": "character",
};
const motorActions = new Set<HologramAction>(["pause-animation", "resume-animation", "show-flow", "hide-flow"]);

export function hologramIntentStatus(intent: HologramIntent, modelId: string | null) {
  if (!modelId) return "no-scene" as const;
  if (intent.subject !== null && subjectsByModel[modelId] !== intent.subject) return "wrong-scene" as const;
  if (motorActions.has(intent.action) && modelId !== "motor-v1") return "requires-engine" as const;
  return "ready" as const;
}
