import { adjustPhoto, type PhotoAdjustments } from "./offlinePhoto.ts";

type View = "edited" | "difference";
export type PhotoDifferenceStats = Readonly<{ visible: number; changed: number; peak: number }>;
const MAX_EDGE = 1280;

/** Same-coordinate RGB difference attenuated by source alpha. Not a color-perception metric. */
export function measurePhotoDifference(original: Uint8ClampedArray, edited: Uint8ClampedArray) {
  if (original.length !== edited.length || original.length % 4 !== 0 || original.length > MAX_EDGE * MAX_EDGE * 4) return null;
  const overlay = new Uint8ClampedArray(original.length);
  let visible = 0, changed = 0, peak = 0;
  for (let i = 0; i < original.length; i += 4) {
    const alpha = original[i + 3];
    if (!alpha) continue;
    visible++;
    const difference = Math.round(Math.max(
      Math.abs(original[i] - edited[i]),
      Math.abs(original[i + 1] - edited[i + 1]),
      Math.abs(original[i + 2] - edited[i + 2]),
    ) * alpha / 255);
    if (!difference) continue;
    changed++;
    peak = Math.max(peak, difference);
    overlay[i] = 34; overlay[i + 1] = 211; overlay[i + 2] = 238; overlay[i + 3] = difference;
  }
  return { overlay, stats: { visible, changed, peak } } as const;
}

/** One color pipeline for actual preview and export; the optional mask is display-only. */
export function drawPhotoComparison(canvas: HTMLCanvasElement, source: ImageData, settings: PhotoAdjustments, view: View) {
  const { width, height } = source;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
      || width > MAX_EDGE || height > MAX_EDGE || source.data.length !== width * height * 4) return null;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const edited = adjustPhoto(source.data, settings, source);
  const difference = view === "difference" ? measurePhotoDifference(source.data, edited) : null;
  const output = context.createImageData(width, height);
  output.data.set(difference?.overlay ?? edited);
  context.putImageData(output, 0, 0);
  return { stats: difference?.stats ?? null };
}

export function encodeEditedPhoto(
  source: ImageData, settings: PhotoAdjustments, emit: (blob: Blob | null) => void,
  newCanvas = () => document.createElement("canvas"),
): boolean {
  const canvas = newCanvas();
  // Never reuse the preview canvas: it may display the comparison mask.
  if (!drawPhotoComparison(canvas, source, settings, "edited")) return false;
  canvas.toBlob(emit, "image/png");
  return true;
}
