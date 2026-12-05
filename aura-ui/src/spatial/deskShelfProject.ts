import { designDeskShelf, reviewDeskShelfDimensions, SHELF_FIELDS, type DeskShelf, type ShelfEdit } from "./deskShelf.ts";
import type { GeometryRevisionHistory } from "./geometryRevisionHistory.ts";

const FORMAT = "aura-temsili-masa-rafi";
export const MAX_SHELF_PROJECT_BYTES = 1024;
type ShelfHistory = GeometryRevisionHistory<DeskShelf>;
export type ShelfProjectPreview = Readonly<{ base: ShelfHistory; geometry: DeskShelf }>;

const shape = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

function validDimensions(value: unknown): value is ShelfEdit {
  return shape(value, SHELF_FIELDS) && SHELF_FIELDS.every(key => {
    const n = value[key];
    return typeof n === "number" && Number.isFinite(n) && Math.round(n * 1000) / 1000 === n;
  });
}

/** Only the current reviewed parameters travel. Metadata, history and mesh data do not. */
export function saveDeskShelfProject(history: ShelfHistory): Blob | null {
  const dimensions = history.current?.dimensions;
  if (!validDimensions(dimensions) || !designDeskShelf(dimensions)) return null;
  const snapshot = Object.fromEntries(SHELF_FIELDS.map(field => [field, dimensions[field]]));
  return new Blob([JSON.stringify({ format: FORMAT, version: 1, unit: "mm", dimensions: snapshot })],
    { type: "application/json" });
}

export async function previewDeskShelfProject(file: Blob, base: ShelfHistory): Promise<ShelfProjectPreview | null> {
  if (file.size < 2 || file.size > MAX_SHELF_PROJECT_BYTES) return null;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size || bytes.byteLength > MAX_SHELF_PROJECT_BYTES) return null;
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!shape(value, ["format", "version", "unit", "dimensions"]) || value.format !== FORMAT
      || value.version !== 1 || value.unit !== "mm" || !validDimensions(value.dimensions)) return null;
    const geometry = designDeskShelf(value.dimensions);
    return geometry && Object.freeze({ base, geometry });
  } catch { return null; }
}

export function applyDeskShelfProject(history: ShelfHistory, preview: ShelfProjectPreview): ShelfHistory | null {
  return history === preview.base ? reviewDeskShelfDimensions(history, preview.geometry.dimensions) : null;
}
