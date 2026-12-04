const sources = {
  workshop: ["Stüdyo denemesi cuma günü yapılacak.", "3B sahnenin kamera izni varsayılan olarak kapalı.", "Ses örneği kaydedilmeyecek."],
  review: ["Cuma günkü inceleme listesi hazır.", "Takvim ve ses önizlemeleri ayrı değerlendirilecek.", "Örnek sonuçlar çevrimdışı kalacak."],
} as const;
export type DemoSource = keyof typeof sources;
export type ResearchHit = { source: DemoSource; line: number; text: string };
export const researchDemoSources = ["workshop", "review"] as const;

export function researchQuery(raw: string) {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 64) throw new Error("1 ile 64 karakter arasında bir arama yaz.");
  return cleaned.toLocaleLowerCase("tr");
}
export function localResearchMatches(source: DemoSource, query: string): ResearchHit[] {
  if (!researchDemoSources.includes(source)) throw new Error("Örnek kaynak geçersiz.");
  const term = researchQuery(query);
  return sources[source].flatMap((text, index) => text.toLocaleLowerCase("tr").includes(term)
    ? [{ source, line: index + 1, text }] : []);
}

export async function runLocalResearchDemo(raw: string, signal: AbortSignal,
  run: (source: DemoSource, query: string, signal: AbortSignal) => Promise<ResearchHit[]>) {
  const query = researchQuery(raw);
  signal.throwIfAborted();
  const results = await Promise.all(researchDemoSources.map(source => run(source, query, signal)));
  signal.throwIfAborted();
  return results.flat();
}
