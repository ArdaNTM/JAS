import { MAX_IMAGE_BYTES, readPhotoHeader } from "../image/offlinePhoto.ts";
import { estimateOrthographicEnvelope, ORTHOGRAPHIC_VIEWS, type EnvelopeOutcome, type OrthographicViewId,
  type ReferenceChecks, type ViewMeasurement, type ViewMeasurements } from "./orthographicEnvelope.ts";

export type StillDimensions = Readonly<{ width: number; height: number }>;
export type StillSource = StillDimensions & Readonly<{ fingerprint: string | null; pixelFingerprint: string | null }>;
export type StillSources = Partial<Record<OrthographicViewId, StillSource>>;
type SourceOutcome = { kind: "duplicate-still"; first: OrthographicViewId; repeated: OrthographicViewId }
  | { kind: "duplicate-still-pixels"; first: OrthographicViewId; repeated: OrthographicViewId }
  | { kind: "still-comparison-unavailable" };

export function estimateOrthographicInputs(referenceMm: number, views: ViewMeasurements,
  referenceChecks: ReferenceChecks, sources: StillSources): EnvelopeOutcome | SourceOutcome {
  const selected = ORTHOGRAPHIC_VIEWS.flatMap(({ id }) => {
    const source = sources[id];
    return source ? [{ id, source }] : [];
  });
  const files = new Map<string, OrthographicViewId>();
  const pixels = new Map<string, OrthographicViewId>();
  for (const { id, source } of selected) {
    if (!source.fingerprint) continue;
    const first = files.get(source.fingerprint);
    if (first) return { kind: "duplicate-still", first, repeated: id };
    files.set(source.fingerprint, id);
  }
  for (const { id, source } of selected) {
    if (!source.pixelFingerprint) continue;
    const key = `${source.width}:${source.height}:${source.pixelFingerprint}`;
    const first = pixels.get(key);
    if (first) return { kind: "duplicate-still-pixels", first, repeated: id };
    pixels.set(key, id);
  }
  if (selected.length > 1 && selected.some(({ source }) => !source.fingerprint || !source.pixelFingerprint)) {
    return { kind: "still-comparison-unavailable" };
  }
  return estimateOrthographicEnvelope(referenceMm, views, referenceChecks);
}

async function stillFingerprint(bytes: ArrayBuffer): Promise<string | null> {
  try {
    const digest = await globalThis.crypto?.subtle?.digest("SHA-256", bytes);
    return digest ? Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") : null;
  } catch { return null; }
}

// Compare the decoded picture at its original size, not the compressed PNG or a thumbnail.
async function decodedPixelFingerprint(bitmap: StillDimensions, signal: AbortSignal): Promise<string | null> {
  if (signal.aborted || !globalThis.crypto?.subtle || !globalThis.document) return null;
  let canvas: HTMLCanvasElement | undefined;
  try {
    canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
    if (!context) return null;
    context.drawImage(bitmap as ImageBitmap, 0, 0);
    const digests: string[] = [];
    // Bound each temporary read and yield during hashing so a stale image can be cancelled.
    for (let y = 0; y < bitmap.height; y += 64) {
      if (signal.aborted) return null;
      const height = Math.min(64, bitmap.height - y);
      const rgba = context.getImageData(0, y, bitmap.width, height).data;
      if (rgba.length !== bitmap.width * height * 4) return null;
      const bytes = new Uint8Array(rgba);
      // RGB in entirely transparent pixels does not affect the visible image.
      for (let i = 0; i < bytes.length; i += 4) {
        if (bytes[i + 3] === 0) bytes.fill(0, i, i + 3);
      }
      const digest = await stillFingerprint(bytes.buffer);
      if (!digest) return null;
      digests.push(digest);
    }
    if (signal.aborted) return null;
    return await stillFingerprint(new TextEncoder().encode(`rgba-srgb-v1:${bitmap.width}:${bitmap.height}:${digests.join(":")}`).buffer);
  } catch { return null; }
  finally {
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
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
    let pixelFingerprint: string | null;
    try {
      if (signal.aborted || bitmap.width !== meta.width || bitmap.height !== meta.height) return invalid();
      pixelFingerprint = await decodedPixelFingerprint(bitmap, signal);
    } finally { bitmap.close(); }
    if (signal.aborted) return invalid();
    const fingerprint = await stillFingerprint(bytes);
    if (signal.aborted) return invalid();
    return { kind: "ready", image, source: { width: meta.width, height: meta.height, fingerprint, pixelFingerprint } };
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
