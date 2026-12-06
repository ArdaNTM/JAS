import { COMPOSER_TEXT_LIMIT } from "./reviewTranscript.ts";

const MAX_TOKENS = 256;
const tokenPattern = /[\p{L}\p{M}\p{N}]+|\s+|[^\p{L}\p{M}\p{N}\s]+/gu;
export type ReviewedEdit = Readonly<{ start: number; end: number; detected: string; edited: string }>;

function tokenize(text: string) {
  return Array.from(text.matchAll(tokenPattern), match => ({ text: match[0], at: match.index }));
}

/** Exact local diff: neither Turkish case, whitespace nor normalization is silently changed. */
export function reviewedWordEdits(original: string, draft: string): ReviewedEdit[] | null {
  if (original === draft) return [];
  if (original.length > COMPOSER_TEXT_LIMIT || draft.length > COMPOSER_TEXT_LIMIT) return null;
  const left = tokenize(original), right = tokenize(draft);
  if (left.length > MAX_TOKENS || right.length > MAX_TOKENS) return null;
  const cols = right.length + 1;
  const links = new Uint16Array((left.length + 1) * cols);
  for (let a = left.length - 1; a >= 0; a--) {
    for (let b = right.length - 1; b >= 0; b--) {
      links[a * cols + b] = left[a].text === right[b].text ? links[(a + 1) * cols + b + 1] + 1
        : Math.max(links[(a + 1) * cols + b], links[a * cols + b + 1]);
    }
  }
  const edits: ReviewedEdit[] = [];
  let a = 0, b = 0, x = 0, y = 0;
  function flush() {
    const start = right[y]?.at ?? draft.length;
    const end = right[b]?.at ?? draft.length;
    const detected = original.slice(left[x]?.at ?? original.length, left[a]?.at ?? original.length);
    const edited = draft.slice(start, end);
    if (detected !== edited) edits.push({ start, end, detected, edited });
  }
  while (a < left.length && b < right.length) {
    if (left[a].text === right[b].text) {
      flush(); x = ++a; y = ++b;
    } else if (links[(a + 1) * cols + b] >= links[a * cols + b + 1]) a++;
    else b++;
  }
  a = left.length; b = right.length; flush();
  return edits;
}

/** Never apply an old range to a later draft or truncate a different correction. */
export function restoreReviewedEdit(current: string, snapshot: string, edit: ReviewedEdit): string {
  if (!matchesEdit(current, snapshot, edit)) return current;
  const next = current.slice(0, edit.start) + edit.detected + current.slice(edit.end);
  return next.length <= COMPOSER_TEXT_LIMIT ? next : current;
}

function matchesEdit(current: string, snapshot: string, edit: ReviewedEdit): boolean {
  return current === snapshot && Number.isInteger(edit.start) && Number.isInteger(edit.end)
    && edit.start >= 0 && edit.end >= edit.start && edit.end <= current.length
    && current.slice(edit.start, edit.end) === edit.edited;
}

type ReviewEditor = Pick<HTMLTextAreaElement, "value" | "focus" | "setSelectionRange">;
const textareaText = (text: string) => text.replace(/\r\n?/gu, "\n");

/** Focus an exact reviewed range without editing it. Deleted spans become a caret. */
export function focusReviewedEdit(editor: ReviewEditor | null, current: string, snapshot: string, edit: ReviewedEdit): void {
  if (!editor || !matchesEdit(current, snapshot, edit) || editor.value !== textareaText(current)) return;
  // HTML textarea offsets count normalized line endings and UTF-16 code units.
  const start = textareaText(current.slice(0, edit.start)).length;
  const end = textareaText(current.slice(0, edit.end)).length;
  editor.focus();
  editor.setSelectionRange(start, end);
}
