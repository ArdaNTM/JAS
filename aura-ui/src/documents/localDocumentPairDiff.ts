import type { LocalSource } from "./localDocumentComparison.ts";

export const MAX_PAIR_LINES = 240;
export const MAX_PAIR_CHANGES = 80;
const MAX_VISIBLE_LINE = 280;

type Change = Readonly<{ kind: "before" | "after"; line: number; text: string; shortened: boolean }>;
export type PairDiff = Readonly<{
  before: number; after: number; visible: readonly Change[];
}>;

export function eligiblePairSource(source: LocalSource) {
  return /\.(txt|md|markdown)$/i.test(source.preview.name);
}

/** Compare the existing safe line views; no file reopening, normalization or write. */
export function compareDocumentPair(before: LocalSource, after: LocalSource): PairDiff {
  if (before.id === after.id || !eligiblePairSource(before) || !eligiblePairSource(after)) {
    throw new Error("Önce ve sonra için iki farklı TXT veya Markdown belgesi seç.");
  }
  const a = before.preview.sourceLines, b = after.preview.sourceLines;
  if (before.preview.lineLimitReached || after.preview.lineLimitReached
      || a.length > MAX_PAIR_LINES || b.length > MAX_PAIR_LINES) {
    throw new Error("Satır karşılaştırması için her belge en fazla 240 satır olmalı.");
  }

  // Bounded longest common subsequence; a tie advances the earlier file
  // first so repeated lines have a stable interpretation.
  const width = b.length + 1;
  const common = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const here = i * width + j;
      common[here] = a[i] === b[j] ? 1 + common[here + width + 1]
        : Math.max(common[here + width], common[here + 1]);
    }
  }
  let removed = 0, added = 0, i = 0, j = 0;
  const visible: Change[] = [];
  function record(kind: Change["kind"], line: number, full: string) {
    if (kind === "before") removed++; else added++;
    if (visible.length >= MAX_PAIR_CHANGES) return;
    let end = Math.min(full.length, MAX_VISIBLE_LINE);
    if (/[\uDC00-\uDFFF]/u.test(full[end] ?? "")) end--;
    visible.push({ kind, line, text: full.slice(0, end), shortened: end < full.length });
  }
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; continue; }
    if (i < a.length && (j === b.length || common[(i + 1) * width + j] >= common[i * width + j + 1])) {
      record("before", i + 1, a[i]); i++;
    } else {
      record("after", j + 1, b[j]); j++;
    }
  }
  return { before: removed, after: added, visible };
}
