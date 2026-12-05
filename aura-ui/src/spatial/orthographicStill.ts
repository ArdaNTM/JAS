import { MAX_IMAGE_BYTES, readPhotoHeader } from "../image/offlinePhoto.ts";
import type { ViewMeasurement } from "./orthographicEnvelope.ts";

export type StillDimensions = Readonly<{ width: number; height: number }>;
export const STILL_FIELDS = ["x", "y", "width", "height", "refX", "refY", "refWidth"] as const;
export type StillRegion = Readonly<Record<typeof STILL_FIELDS[number], number>>;
export type StillRead =
  | { kind: "ready"; image: Blob; dimensions: StillDimensions }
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
      return { kind: "ready", image, dimensions: { width: meta.width, height: meta.height } };
    } finally { bitmap.close(); }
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
