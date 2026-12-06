import { reviewContourPlate, type ContourPlate } from "./localContourPlate.ts";

const HISTORY_LIMIT = 12;
const text = (value: number) => String(value / 100).replace(".", ",");
export const contourPointsText = (plate: ContourPlate) => plate.points.map(p => p.map(text).join("; ")).join("\n");
export const contourDepthText = (plate: ContourPlate) => text(plate.thickness);

export type ContourRevision = Readonly<{ current: ContourPlate; past: readonly ContourPlate[]; future: readonly ContourPlate[] }>;
export type ContourVertexReview =
  Readonly<{ kind: "ready"; base: ContourRevision; plate: ContourPlate; index: number }> |
  Readonly<{ kind: "invalid" | "unchanged" }>;

export const startContourRevision = (current: ContourPlate): ContourRevision => ({ current, past: [], future: [] });

export function reviewContourVertex(base: ContourRevision, index: number, x: string, y: string): ContourVertexReview {
  if (!Number.isInteger(index) || index < 0 || index >= base.current.points.length ||
      x.length > 7 || y.length > 7 || /[^0-9.,\-−]/u.test(x + y)) return { kind: "invalid" };
  const rows = contourPointsText(base.current).split("\n");
  rows[index] = `${x}; ${y}`;
  const result = reviewContourPlate(rows.join("\n"), contourDepthText(base.current));
  // A move may not silently reverse the ordered corner references.
  if (result.kind !== "ready" || result.plate.points.some((p, i) =>
    i !== index && p.some((v, j) => v !== base.current.points[i][j]))) return { kind: "invalid" };
  const candidate = result.plate.points[index];
  if (candidate.every((v, i) => v === base.current.points[index][i])) return { kind: "unchanged" };
  return { kind: "ready", base, plate: result.plate, index };
}

export function applyContourVertex(current: ContourRevision, preview: ContourVertexReview): ContourRevision {
  return preview.kind === "ready" && preview.base === current
    ? { current: preview.plate, past: [...current.past, current.current].slice(-HISTORY_LIMIT), future: [] }
    : current;
}

export function stepContourRevision(current: ContourRevision, direction: "undo" | "redo"): ContourRevision {
  const { past, future } = current;
  if (direction === "undo" && past.length) {
    return { current: past[past.length - 1], past: past.slice(0, -1), future: [current.current, ...future] };
  }
  if (direction === "redo" && future.length) {
    return { current: future[0], past: [...past, current.current].slice(-HISTORY_LIMIT), future: future.slice(1) };
  }
  return current;
}
