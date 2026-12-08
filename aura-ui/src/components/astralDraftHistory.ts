export type DraftSelection = Readonly<{
  start: number;
  end: number;
  direction: "forward" | "backward" | "none";
}>;
export type DraftSnapshot = Readonly<{ value: string; selection: DraftSelection }>;
export type DraftHistoryStep = "undo" | "redo";

type Edit = {
  before: DraftSnapshot;
  after: DraftSnapshot;
  kind: string;
  time: number;
};

const MAX_EDITS = 32;
// Bound copied text per editor, independently of the visible draft limit.
const MAX_CODE_UNITS = 128_000;
const GROUP_INTERVAL_MS = 700;
const GROUPABLE = new Set(["insertText", "deleteContentBackward", "deleteContentForward"]);

function sameCaret(a: DraftSelection, b: DraftSelection) {
  return a.start === a.end && b.start === b.end && a.start === b.start;
}

/** Separate undo timelines for the two drafts. No clipboard access or persistence. */
export class AstralDraftHistory {
  #past: Edit[] = [];
  #future: Edit[] = [];
  #current: string;
  #groupInterrupted = true;
  constructor(value: string) { this.#current = value; }

  get current() { return this.#current; }
  get available() { return { undo: this.#past.length > 0, redo: this.#future.length > 0 }; }

  reset(value: string) {
    this.#past = [];
    this.#future = [];
    this.#current = value;
    this.pauseGrouping();
  }

  pauseGrouping() { this.#groupInterrupted = true; }

  record(before: DraftSnapshot, after: DraftSnapshot, kind: string, time: number) {
    if (before.value !== this.#current) this.reset(before.value);
    this.#current = after.value;
    if (before.value === after.value) {
      this.pauseGrouping();
      return;
    }
    const last = this.#past.at(-1);
    const group = !this.#groupInterrupted && !this.#future.length && !!last && last.kind === kind
      && GROUPABLE.has(kind) && !Number.isNaN(time) && time >= last.time && time - last.time <= GROUP_INTERVAL_MS
      && sameCaret(last.after.selection, before.selection)
      && after.selection.start === after.selection.end;
    this.#future = [];
    if (group && last) {
      last.after = after;
      last.time = time;
    } else {
      this.#past.push({ before, after, kind, time });
    }
    this.#groupInterrupted = before.selection.start !== before.selection.end;
    let size = this.#past.reduce((total, edit) => total + edit.before.value.length + edit.after.value.length, 0);
    while (this.#past.length > 1 && (this.#past.length > MAX_EDITS || size > MAX_CODE_UNITS)) {
      const dropped = this.#past.shift()!;
      size -= dropped.before.value.length + dropped.after.value.length;
    }
  }

  step(direction: DraftHistoryStep, value: string): DraftSnapshot | null {
    if (value !== this.#current) {
      this.reset(value);
      return null;
    }
    this.pauseGrouping();
    const from = direction === "undo" ? this.#past : this.#future;
    const to = direction === "undo" ? this.#future : this.#past;
    const edit = from.pop();
    if (!edit) return null;
    to.push(edit);
    const snapshot = direction === "undo" ? edit.before : edit.after;
    this.#current = snapshot.value;
    return snapshot;
  }
}

export function historyInputType(type: string): DraftHistoryStep | null {
  return type === "historyUndo" ? "undo" : type === "historyRedo" ? "redo" : null;
}

export function historyKey(event: Readonly<{
  key: string;
  keyCode: number;
  isComposing: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}>): DraftHistoryStep | null {
  if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey === event.metaKey) return null;
  switch (event.key.toLowerCase()) {
    case "z": return event.shiftKey ? "redo" : "undo";
    case "y": return event.ctrlKey && !event.shiftKey ? "redo" : null;
    default: return null;
  }
}
