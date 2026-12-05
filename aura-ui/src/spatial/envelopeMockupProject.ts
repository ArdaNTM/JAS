import { createEnvelopeMockup, MOCKUP_AXES, type EnvelopeMockup } from "./envelopeMockup.ts";
import type { Envelope } from "./orthographicEnvelope.ts";

export const MOCKUP_PROJECT_MAX_BYTES = 1024;
const format = "aura-temsili-kutu";
const exactKeys = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

function exactDimensions(dimensions: unknown): EnvelopeMockup | null {
  if (!exactKeys(dimensions, MOCKUP_AXES) || !MOCKUP_AXES.every(axis => {
    const value = dimensions[axis];
    return typeof value === "number" && Number.isFinite(value) && Math.round(value * 1000) / 1000 === value;
  })) return null;
  return createEnvelopeMockup(dimensions as Envelope);
}

export function saveEnvelopeMockupProject(draft: EnvelopeMockup): Blob {
  const valid = exactDimensions(draft.dimensionsMm);
  if (!valid) throw new Error("Taslak boyutları geçersiz.");
  return new Blob([JSON.stringify({ format, version: 1, unit: "mm", dimensions: valid.dimensionsMm })],
    { type: "application/json" });
}

export async function readEnvelopeMockupProject(file: Blob): Promise<EnvelopeMockup | null> {
  if (file.size < 2 || file.size > MOCKUP_PROJECT_MAX_BYTES) return null;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size || bytes.byteLength > MOCKUP_PROJECT_MAX_BYTES) return null;
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!exactKeys(value, ["format", "version", "unit", "dimensions"])
      || value.format !== format || value.version !== 1 || value.unit !== "mm") return null;
    return exactDimensions(value.dimensions);
  } catch { return null; }
}
