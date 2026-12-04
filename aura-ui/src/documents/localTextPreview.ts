export const MAX_LOCAL_TEXT_BYTES = 256 * 1024;
const MAX_LINES = 1200;
const MAX_LINE_DISPLAY = 700;
export const MAX_SEARCH_RESULTS = 40;

export type LocalLine = { number: number; text: string; shortened: boolean; startsMidLine?: boolean };
export type LocalTextPreview = {
  name: string;
  lines: LocalLine[];
  lineLimitReached: boolean;
  // Only for the lifetime of the selected document in this panel.
  sourceLines: readonly string[];
};
export type LocalSearchMode = "phrase" | "allWords";

export function supportsLocalText(name: string) {
  return /\.(txt|md|markdown|csv|tsv)$/i.test(name);
}

export const cleanLocalDisplay = (value: string) => value.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "");

export function decodeLocalText(bytes: Uint8Array): string {
  if (!bytes.length || bytes.length > MAX_LOCAL_TEXT_BYTES) throw new Error("En fazla 256 KB boyutunda dolu bir dosya seç.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Dosya UTF-8 metin olarak okunamadı.");
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) throw new Error("Bu dosya güvenli düz metin olarak okunamadı.");
  return text.replace(/\r\n?/g, "\n");
}

export function previewLocalText(name: string, bytes: Uint8Array): LocalTextPreview {
  if (!supportsLocalText(name)) throw new Error("TXT, Markdown, CSV veya TSV seç.");
  const text = decodeLocalText(bytes);
  return previewLocalSourceLines(name, text.split("\n"));
}

// Also used by the local DOCX text extractor with ordered source paragraphs.
export function previewLocalSourceLines(name: string, raw: readonly string[]): LocalTextPreview {
  const sourceLines = raw.slice(0, MAX_LINES).map(cleanLocalDisplay);
  return {
    sourceLines,
    name: cleanLocalDisplay(name.replace(/[/\\]/g, "_")).slice(0, 100),
    lines: sourceLines.map((value, i) => ({
      number: i + 1, text: value.slice(0, MAX_LINE_DISPLAY), shortened: value.length > MAX_LINE_DISPLAY,
    })),
    lineLimitReached: raw.length > MAX_LINES,
  };
}

export const foldLocalText = (text: string) => text.normalize("NFC").toLocaleLowerCase("tr-TR");

function words(text: string): string[] {
  return text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

export function findLocalLines(
  preview: LocalTextPreview, query: string, mode: LocalSearchMode = "phrase",
): LocalLine[] {
  const key = foldLocalText(query.trim().slice(0, 100));
  if (!key) return preview.lines.slice(0, MAX_SEARCH_RESULTS);
  const terms = mode === "allWords" ? [...new Set(words(key))] : [];
  if (mode === "allWords" && !terms.length) return [];

  const results: LocalLine[] = [];
  for (const [i, source] of preview.sourceLines.entries()) {
    const original = source.normalize("NFC");
    const text = foldLocalText(original);
    let at = text.indexOf(key);
    if (mode === "allWords") {
      const firstTerm = new Map<string, number>();
      for (const token of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
        if (terms.includes(token[0]) && !firstTerm.has(token[0])) firstTerm.set(token[0], token.index);
        if (firstTerm.size === terms.length) break;
      }
      if (firstTerm.size !== terms.length) continue;
      if (at < 0) at = Math.min(...firstTerm.values());
    }
    if (at < 0) continue;
    // Show nearby source, even if a match starts beyond the initial preview.
    let start = at > MAX_LINE_DISPLAY - key.length ? Math.max(0, at - 90) : 0;
    let end = Math.min(original.length, start + MAX_LINE_DISPLAY);
    if (start && /[\uDC00-\uDFFF]/u.test(original[start] ?? "")) start++;
    if (/[\uDC00-\uDFFF]/u.test(original[end] ?? "")) end--;
    results.push({ number: i + 1, text: original.slice(start, end), shortened: end < original.length, startsMidLine: start > 0 });
    if (results.length >= MAX_SEARCH_RESULTS) break;
  }
  return results;
}
