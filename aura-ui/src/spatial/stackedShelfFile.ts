import { compileStackedShelfWidths, type StackedShelf } from "./stackedShelfBrief.ts";

const FORMAT = "aura-katli-duvar-rafi";
export const MAX_STACKED_SHELF_FILE_BYTES = 1024;

export function saveStackedShelfFile(draft: StackedShelf): Blob | null {
  const widths = draft.levels.map(part => part.width);
  if (!compileStackedShelfWidths(widths)) return null;
  return new Blob([JSON.stringify({ format: FORMAT, version: 1, unit: "mm", widths })],
    { type: "application/json" });
}

/** Read one explicitly selected local file. Only authored geometry inputs may cross the boundary. */
export async function readStackedShelfFile(file: Blob): Promise<StackedShelf | null> {
  const size = file.size;
  if (!Number.isSafeInteger(size) || size < 2 || size > MAX_STACKED_SHELF_FILE_BYTES) return null;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== size) return null;
    const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const fields = Object.keys(data);
    if (fields.length !== 4 || !["format", "version", "unit", "widths"].every(key => Object.hasOwn(data, key))) return null;
    const value = data as Record<string, unknown>;
    if (value.format !== FORMAT || value.version !== 1 || value.unit !== "mm" || !Array.isArray(value.widths)) return null;
    return compileStackedShelfWidths(value.widths);
  } catch { return null; }
}
