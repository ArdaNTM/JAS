import type { LocalSource } from "./localDocumentComparison.ts";

const MAX_CONTEXT_CHARS = 1400;

/** Return the exact matched source neighborhood, never an adjacent document or a synthesized answer. */
export function localCitationContext(sources: readonly LocalSource[], sourceId: number, number: number) {
  const source = sources.find(item => item.id === sourceId);
  if (!source || !Number.isSafeInteger(number) || number < 1 || number > source.preview.sourceLines.length) return null;
  const start = Math.max(1, number - 1);
  const end = Math.min(source.preview.sourceLines.length, number + 1);
  return {
    name: source.preview.name,
    limited: source.preview.lineLimitReached,
    rows: Array.from({ length: end - start + 1 }, (_, index) => {
      const row = start + index;
      const text = source.preview.sourceLines[row - 1];
      let cut = Math.min(text.length, MAX_CONTEXT_CHARS);
      if (/[\uDC00-\uDFFF]/u.test(text[cut] ?? "")) cut--;
      return {
        number: row, citation: source.citations?.[row - 1] ?? "Satır " + row,
        text: text.slice(0, cut), shortened: cut < text.length, matched: number === row,
      };
    }),
  };
}
