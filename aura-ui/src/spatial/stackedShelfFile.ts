import { compileStackedShelfWidths, type StackedShelf } from "./stackedShelfBrief.ts";
import type { GeometryRevisionHistory } from "./geometryRevisionHistory.ts";

const FORMAT = "aura-katli-duvar-rafi";
export const MAX_STACKED_SHELF_FILE_BYTES = 1024;
const MAX_REVISIONS = 13; // same bound as the in-memory current revision plus up to twelve edits
type ShelfHistory = GeometryRevisionHistory<StackedShelf>;
export type StackedShelfFile =
  | { version: 1; draft: StackedShelf }
  | { version: 2; history: ShelfHistory & { current: StackedShelf } };
const widthsOf = (draft: StackedShelf) => draft.levels.map(part => part.width);

function encode(value: object) {
  const blob = new Blob([JSON.stringify(value)], { type: "application/json" });
  return blob.size > MAX_STACKED_SHELF_FILE_BYTES ? null : blob;
}

export function saveStackedShelfFile(draft: StackedShelf): Blob | null {
  const widths = widthsOf(draft);
  if (!compileStackedShelfWidths(widths)) return null;
  return encode({ format: FORMAT, version: 1, unit: "mm", widths });
}

export function saveStackedShelfHistoryFile(history: ShelfHistory): Blob | null {
  if (!history.current || history.past.length + history.future.length + 1 > MAX_REVISIONS) return null;
  const revisions = [...history.past, history.current, ...history.future].map(widthsOf);
  const cursor = history.past.length;
  if (!compileRevisionSet(revisions, cursor)) return null;
  return encode({ format: FORMAT, version: 2, unit: "mm", revisions, cursor });
}

function compileRevisionSet(revisions: unknown, cursor: unknown) {
  if (!Array.isArray(revisions) || revisions.length < 1 || revisions.length > MAX_REVISIONS ||
      typeof cursor !== "number" || !Number.isInteger(cursor) || cursor < 0 || cursor >= revisions.length) return null;
  const validated: StackedShelf[] = [];
  let previous: readonly number[] | null = null;
  for (const widths of revisions) {
    if (!Array.isArray(widths)) return null;
    const draft = compileStackedShelfWidths(widths);
    if (!draft || (previous?.length === widths.length && previous.every((width, i) => width === widths[i]))) return null;
    validated.push(draft);
    previous = widths;
  }
  return Object.freeze({
    past: Object.freeze(validated.slice(0, cursor)),
    current: validated[cursor],
    future: Object.freeze(validated.slice(cursor + 1)),
  });
}

function exactKeys(value: object, keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

/** Read one explicitly selected local file. Only authored geometry inputs may cross the boundary. */
export async function readStackedShelfProjectFile(file: Blob): Promise<StackedShelfFile | null> {
  const size = file.size;
  if (!Number.isSafeInteger(size) || size < 2 || size > MAX_STACKED_SHELF_FILE_BYTES) return null;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== size) return null;
    const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const value = data as Record<string, unknown>;
    if (value.format !== FORMAT || value.unit !== "mm") return null;
    if (value.version === 1 && exactKeys(value, ["format", "version", "unit", "widths"]) && Array.isArray(value.widths)) {
      const draft = compileStackedShelfWidths(value.widths);
      return draft ? { version: 1, draft } : null;
    }
    if (value.version === 2 && exactKeys(value, ["format", "version", "unit", "revisions", "cursor"])) {
      const history = compileRevisionSet(value.revisions, value.cursor);
      return history ? { version: 2, history } : null;
    }
    return null;
  } catch { return null; }
}

export async function readStackedShelfFile(file: Blob): Promise<StackedShelf | null> {
  const accepted = await readStackedShelfProjectFile(file);
  return accepted?.version === 1 ? accepted.draft : null;
}
