import { MAX_IMAGE_BYTES, readPhotoHeader } from "../image/offlinePhoto.ts";
import { ORTHOGRAPHIC_VIEWS, estimateOrthographicEnvelope, type EnvelopeOutcome,
  type OrthographicViewId, type ViewMeasurement, type ViewMeasurements } from "./orthographicEnvelope.ts";

export type StillDimensions = Readonly<{ width: number; height: number }>;
export type StillSource = StillDimensions & Readonly<{ sourceIdentity: string }>;
export type StillSources = Partial<Record<OrthographicViewId, StillSource>>;
export type SourcedEnvelopeOutcome = EnvelopeOutcome | Readonly<{
  kind: "duplicate-source"; first: OrthographicViewId; repeated: OrthographicViewId;
}>;
export const STILL_FIELDS = ["x", "y", "width", "height", "refX", "refY", "refWidth"] as const;
export type StillRegion = Readonly<Record<typeof STILL_FIELDS[number], number>>;
export type StillRead =
  | { kind: "ready"; image: Blob; dimensions: StillDimensions; source: StillSource }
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
    const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    if (signal.aborted) return invalid();
    const sourceIdentity = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    const dimensions = { width: meta.width, height: meta.height };
    return { kind: "ready", image, dimensions, source: { ...dimensions, sourceIdentity } };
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


/** Exact imported PNG bytes are checked; a different encoding is not angle evidence. */
export function estimateSourcedOrthographicEnvelope(reference: number, inputs: ViewMeasurements,
  sources: StillSources): SourcedEnvelopeOutcome {
  const identities = new Map<string, OrthographicViewId>();
  for (const { id } of ORTHOGRAPHIC_VIEWS) {
    const source = sources[id];
    if (!source) continue;
    const first = identities.get(source.sourceIdentity);
    if (first) return { kind: "duplicate-source", first, repeated: id };
    identities.set(source.sourceIdentity, id);
  }
  return estimateOrthographicEnvelope(reference, inputs);
}

export type FrontOnlyObservation =
  | { kind: "source" | "reference" | "front" | "range" }
  | {
    kind: "front-observation";
    known: Readonly<{ referenceMm: number; sourcePixels: StillDimensions; spans: ViewMeasurement }>;
    approximate: Readonly<{ widthMm: number; heightMm: number; mmPerPixel: number }>;
    unknown: readonly ["back", "depth"];
  };

/** A single accepted, manually calibrated front PNG supports only in-plane spans. */
export function observeFrontOrthographicStill(referenceMm: number, spans: ViewMeasurement,
  source: StillSource | undefined): FrontOnlyObservation {
  const valid = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;
  if (!source) return { kind: "source" };
  if (!valid(referenceMm, 1, 1000)) return { kind: "reference" };
  if (!valid(spans.scalePx, 10, source.width) || !valid(spans.horizontalPx, 1, source.width) ||
      !valid(spans.verticalPx, 1, source.height)) return { kind: "front" };
  const mmPerPixel = referenceMm / spans.scalePx;
  const widthMm = spans.horizontalPx * mmPerPixel, heightMm = spans.verticalPx * mmPerPixel;
  if (!valid(widthMm, 1, 10_000) || !valid(heightMm, 1, 10_000)) return { kind: "range" };
  return {
    kind: "front-observation",
    known: { referenceMm, sourcePixels: { width: source.width, height: source.height }, spans: { ...spans } },
    approximate: { widthMm, heightMm, mmPerPixel },
    unknown: ["back", "depth"],
  };
}
