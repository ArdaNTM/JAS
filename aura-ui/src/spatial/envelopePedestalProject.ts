import { MOCKUP_AXES, type EnvelopeMockup } from "./envelopeMockup.ts";
import { reviewPedestalPlacement, newPedestalHistory, type PedestalHistory } from "./envelopePedestalHistory.ts";
import type { Placement } from "./envelopePedestal.ts";

const FORMAT = "aura-temsili-kutu-kaide";
const MAX_BYTES = 1024;
const PLACEMENT_KEYS = ["width", "depth", "x", "z", "lift"] as const;
const shape = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function savePedestalRevision(draft: EnvelopeMockup, history: PedestalHistory): Blob | null {
  if (!history.current) return null;
  const { width, height, depth } = draft.dimensionsMm;
  const placement = Object.fromEntries(PLACEMENT_KEYS.map(key => [key, history.current!.placement[key]]));
  return new Blob([JSON.stringify({ format: FORMAT, version: 1, unit: "mm", box: { width, height, depth }, placement })],
    { type: "application/json" });
}

type ReadResult = { kind: "ready"; history: PedestalHistory } | { kind: "invalid" | "different-box" };

export async function readPedestalRevision(file: Blob, draft: EnvelopeMockup): Promise<ReadResult> {
  const invalid = { kind: "invalid" } as const;
  if (file.size < 2 || file.size > MAX_BYTES) return invalid;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size || bytes.byteLength > MAX_BYTES) return invalid;
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!shape(value, ["format", "version", "unit", "box", "placement"])
      || value.format !== FORMAT || value.version !== 1 || value.unit !== "mm"
      || !shape(value.box, MOCKUP_AXES) || !shape(value.placement, PLACEMENT_KEYS)) return invalid;
    const { box, placement } = value;
    if (!MOCKUP_AXES.every(key => typeof box[key] === "number" && box[key] >= 1 && box[key] <= 10000
      && Math.round(box[key] * 1000) / 1000 === box[key])
      || !PLACEMENT_KEYS.every(key => typeof placement[key] === "number" && Number.isFinite(placement[key]))) return invalid;
    if (!MOCKUP_AXES.every(key => box[key] === draft.dimensionsMm[key])) return { kind: "different-box" };
    const history = reviewPedestalPlacement(draft, newPedestalHistory(), placement as Placement);
    return history ? { kind: "ready", history } : invalid;
  } catch { return invalid; }
}
