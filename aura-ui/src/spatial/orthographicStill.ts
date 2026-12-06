import { MAX_IMAGE_BYTES, readPhotoHeader } from "../image/offlinePhoto.ts";
import { estimateOrthographicEnvelope, ORTHOGRAPHIC_VIEWS, type EnvelopeOutcome, type OrthographicViewId,
  type ReferenceChecks, type ViewMeasurement, type ViewMeasurements } from "./orthographicEnvelope.ts";

export type StillDimensions = Readonly<{ width: number; height: number }>;
export type StillSource = StillDimensions & Readonly<{ fingerprint: string | null }>;
export type StillSources = Partial<Record<OrthographicViewId, StillSource>>;
type SourceOutcome = { kind: "duplicate-still"; first: OrthographicViewId; repeated: OrthographicViewId }
  | { kind: "still-comparison-unavailable" };

export function estimateOrthographicInputs(referenceMm: number, views: ViewMeasurements,
  referenceChecks: ReferenceChecks, sources: StillSources): EnvelopeOutcome | SourceOutcome {
  const seen = new Map<string, OrthographicViewId>();
  let total = 0, unverified = false;
  for (const { id } of ORTHOGRAPHIC_VIEWS) {
    const source = sources[id];
    if (!source) continue;
    total++;
    if (!source.fingerprint) { unverified = true; continue; }
    const first = seen.get(source.fingerprint);
    if (first) return { kind: "duplicate-still", first, repeated: id };
    seen.set(source.fingerprint, id);
  }
  if (total > 1 && unverified) return { kind: "still-comparison-unavailable" };
  return estimateOrthographicEnvelope(referenceMm, views, referenceChecks);
}

async function stillFingerprint(bytes: ArrayBuffer): Promise<string | null> {
  try {
    const digest = await globalThis.crypto?.subtle?.digest("SHA-256", bytes);
    return digest ? Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") : null;
  } catch { return null; }
}
export const STILL_FIELDS = ["x", "y", "width", "height", "refX", "refY", "refWidth"] as const;
export type StillRegion = Readonly<Record<typeof STILL_FIELDS[number], number>>;
export type StillRead =
  | { kind: "ready"; image: Blob; source: StillSource }
  | { kind: "invalid" | "cancelled" };

export async function readOrthographicStill(
  file: Pick<File, "size" | "arrayBuffer">, signal: AbortSignal,
  decode?: (image: Blob) => Promise<StillDimensions & { close(): void }>,
): Promise<StillRead> {
  const invalid = (): StillRead => ({ kind: signal.aborted ? "cancelled" : "invalid" });
  if (signal.aborted || file.size < 24 || file.size > MAX_IMAGE_BYTES) return invalid();
  try {
    const bytes = await file.arrayBuffer();
    if (signal.aborted || bytes.byteLength !== file.size) return invalid();
    const meta = readPhotoHeader(new Uint8Array(bytes));
    if (meta.mime !== "image/png") return invalid();
    const image = new Blob([bytes], { type: "image/png" });
    const decodeBitmap = decode ?? globalThis.createImageBitmap;
    if (!decodeBitmap) return invalid();
    const bitmap = await decodeBitmap(image);
    try {
      if (signal.aborted || bitmap.width !== meta.width || bitmap.height !== meta.height) return invalid();
    } finally { bitmap.close(); }
    const fingerprint = await stillFingerprint(bytes);
    if (signal.aborted) return invalid();
    return { kind: "ready", image, source: { width: meta.width, height: meta.height, fingerprint } };
  } catch { return invalid(); }
}

export function measureStillRegion(image: StillDimensions, region: StillRegion): ViewMeasurement | null {
  const { x, y, width, height, refX, refY, refWidth } = region;
  if (![image.width, image.height, ...STILL_FIELDS.map(field => region[field])].every(Number.isSafeInteger)
      || image.width < 1 || image.height < 1 || image.width > 4096 || image.height > 4096
      || image.width * image.height > 8_000_000
      || x < 0 || y < 0 || width < 1 || height < 1 || x + width > image.width || y + height > image.height
      || refX < 0 || refY < 0 || refY >= image.height || refWidth < 10 || refX + refWidth > image.width) return null;
  return { scalePx: refWidth, horizontalPx: width, verticalPx: height };
}
