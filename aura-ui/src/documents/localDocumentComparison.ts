import { findLocalLines, MAX_LOCAL_TEXT_BYTES, type LocalSearchMode, type LocalTextPreview } from "./localTextPreview.ts";

export const MAX_COMPARISON_SOURCES = 4;
export const MAX_COMPARISON_BYTES = 512 * 1024;
export const MAX_MATCHES_PER_SOURCE = 5;

export const LOCAL_COMPARISON_MODES = ["phrase", "allWords", "ranked"] as const;
export type LocalComparisonMode = typeof LOCAL_COMPARISON_MODES[number];

export type LocalSource = { id: number; bytes: number; preview: LocalTextPreview; citations?: readonly string[] };

export function addLocalSource(sources: readonly LocalSource[], source: LocalSource): readonly LocalSource[] {
  if (sources.some(item => item.id === source.id)) return sources;
  if (!Number.isSafeInteger(source.bytes) || source.bytes <= 0 || source.bytes > MAX_LOCAL_TEXT_BYTES) {
    throw new Error("Belge boyutu geçersiz.");
  }
  if (sources.length >= MAX_COMPARISON_SOURCES) throw new Error("Karşılaştırmaya en fazla 4 belge eklenebilir.");
  if (sources.reduce((total, item) => total + item.bytes, source.bytes) > MAX_COMPARISON_BYTES) {
    throw new Error("Karşılaştırmada toplam dizin girdisi 512 KB’ı aşamaz.");
  }
  return [...sources, source];
}

export function removeLocalSource(sources: readonly LocalSource[], id: number): readonly LocalSource[] {
  return sources.filter(source => source.id !== id);
}

/** null explicitly means all current sources; an empty selection means none.
 * Do not substitute or silently continue if any reviewed source went away. */
export function scopeLocalSources(sources: readonly LocalSource[], selection: number | readonly number[] | null) {
  if (selection === null) return { sources, missing: false };
  const expected = new Set(typeof selection === "number" ? [selection] : selection);
  const scoped = sources.filter(source => expected.has(source.id));
  const missing = scoped.length !== expected.size;
  return { sources: missing ? [] : scoped, missing };
}

export function compareLocalSources(
  sources: readonly LocalSource[], query: string, mode: LocalSearchMode = "phrase",
) {
  if (!query.trim()) return [];
  return sources.map(({ id, preview, citations }) => ({
    id, name: preview.name, limited: preview.lineLimitReached,
    lines: findLocalLines(preview, query, mode).slice(0, MAX_MATCHES_PER_SOURCE)
      .map(line => ({ ...line, citation: citations?.[line.number - 1] ?? "Satır " + line.number })),
  }));
}
