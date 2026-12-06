import type { LocalSource } from "./localDocumentComparison.ts";

export const MAX_PAIR_LINES = 240;
export const MAX_PAIR_CHANGES = 80;
const MAX_VISIBLE_LINE = 280;

type TextSpan = Readonly<{ start: number; end: number }>;
type Change = Readonly<{
  kind: "before" | "after"; line: number; text: string; shortened: boolean; changed?: TextSpan;
}>;

// Find the residual text between equal word/grapheme runs. This deliberately
// does not try to pair multiple removals and insertions or infer semantic edits.
function changedSpans(before: string, after: string): [TextSpan, TextSpan] | null {
  if (typeof Intl.Segmenter !== "function") return null;
  const segmenter = new Intl.Segmenter("tr", { granularity: "grapheme" });
  const units = (text: string) => {
    const result: { segment: string; index: number }[] = [];
    for (const { segment, index } of segmenter.segment(text)) {
      const current = result.at(-1);
      if (current && /^[\p{L}\p{M}\p{N}]+$/u.test(current.segment)
          && /^[\p{L}\p{M}\p{N}]+$/u.test(segment)) current.segment += segment;
      else result.push({ segment, index });
    }
    return result;
  };
  const a = units(before), b = units(after);
  let prefix = 0, suffix = 0;
  while (prefix < Math.min(a.length, b.length) && a[prefix].segment === b[prefix].segment) prefix++;
  while (suffix < Math.min(a.length, b.length) - prefix
      && a[a.length - suffix - 1].segment === b[b.length - suffix - 1].segment) suffix++;
  // Fully different lines already have clear whole-line labels.
  if (!prefix && !suffix) return null;
  return [
    { start: a[prefix]?.index ?? before.length, end: a[a.length - suffix]?.index ?? before.length },
    { start: b[prefix]?.index ?? after.length, end: b[b.length - suffix]?.index ?? after.length },
  ];
}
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
  let hunkStart = 0, hunkSize = 0;
  function closeHunk() {
    // When the display limit cuts a hunk, treat it as unpaired rather than
    // presenting a plausible but unsupported correspondence.
    if (hunkSize === 2 && hunkStart + 2 <= visible.length) {
      const left = visible[hunkStart], right = visible[hunkStart + 1];
      if (left.kind === "before" && right.kind === "after" && !left.shortened && !right.shortened) {
        const spans = changedSpans(left.text, right.text);
        if (spans) [left, right].forEach((change, index) => {
          const changed = spans[index];
          if (changed.start < changed.end) visible[hunkStart + index] = { ...change, changed };
        });
      }
    }
    hunkStart = visible.length;
    hunkSize = 0;
  }
  function record(kind: Change["kind"], line: number, full: string) {
    hunkSize++;
    if (kind === "before") removed++; else added++;
    if (visible.length >= MAX_PAIR_CHANGES) return;
    let end = Math.min(full.length, MAX_VISIBLE_LINE);
    if (/[\uDC00-\uDFFF]/u.test(full[end] ?? "")) end--;
    visible.push({ kind, line, text: full.slice(0, end), shortened: end < full.length });
  }
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { closeHunk(); i++; j++; continue; }
    if (i < a.length && (j === b.length || common[(i + 1) * width + j] >= common[i * width + j + 1])) {
      record("before", i + 1, a[i]); i++;
    } else {
      record("after", j + 1, b[j]); j++;
    }
  }
  closeHunk();
  return { before: removed, after: added, visible };
}
