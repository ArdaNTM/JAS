import { adjustPhoto, type PhotoAdjustments } from "./offlinePhoto.ts";

export type PhotoComparisonView = "edited" | "difference" | "clipping" | "split";
export type PhotoDifferenceStats = Readonly<{ visible: number; changed: number; peak: number }>;
export type PhotoClippingStats = Readonly<{ shadow: number; highlight: number; mixed: number }>;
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

/** New channel clipping only; disjoint pixel classes, independent of perceptual exposure. */
export function measureNewPhotoClipping(original: Uint8ClampedArray, edited: Uint8ClampedArray) {
  if (original.length !== edited.length || original.length % 4 !== 0 || original.length > MAX_EDGE * MAX_EDGE * 4) return null;
  const overlay = new Uint8ClampedArray(original.length);
  let shadow = 0, highlight = 0, mixed = 0;
  for (let i = 0; i < original.length; i += 4) {
    if (!original[i + 3]) continue;
    let low = false, high = false;
    for (let channel = i; channel < i + 3; channel++) {
      low ||= edited[channel] === 0 && original[channel] !== 0;
      high ||= edited[channel] === 255 && original[channel] !== 255;
    }
    if (!low && !high) continue;
    if (low && high) { mixed++; overlay[i] = 231; overlay[i + 1] = 103; overlay[i + 2] = 226; }
    else if (low) { shadow++; overlay[i] = 88; overlay[i + 1] = 158; overlay[i + 2] = 255; }
    else { highlight++; overlay[i] = 255; overlay[i + 1] = 195; overlay[i + 2] = 72; }
    overlay[i + 3] = original[i + 3];
  }
  return { overlay, clipping: { shadow, highlight, mixed } } as const;
}

/** One color pipeline for actual preview and export; the optional mask is display-only. */
function drawView(canvas: HTMLCanvasElement, source: ImageData, settings: PhotoAdjustments,
  view: PhotoComparisonView, splitPercent: number, color: typeof adjustPhoto,
  leftColor?: (source: ImageData) => ReturnType<typeof adjustPhoto>) {
  const { width, height } = source;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
      || width > MAX_EDGE || height > MAX_EDGE || source.data.length !== width * height * 4
      || (view === "split" && (!Number.isInteger(splitPercent) || splitPercent < 0 || splitPercent > 100))) return null;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const edited = color(source.data, settings, source);
  const difference = view === "difference" ? measurePhotoDifference(source.data, edited) : null;
  const clipping = view === "clipping" ? measureNewPhotoClipping(source.data, edited) : null;
  const output = context.createImageData(width, height);
  output.data.set(difference?.overlay ?? clipping?.overlay ?? edited);
  if (view === "split") {
    // Both sides use the same decoded, bounded pixel grid. Replace the left
    // columns, including source alpha, rather than compositing over the edit.
    const leftBytes = Math.round(width * splitPercent / 100) * 4;
    if (leftBytes > 0) {
      const left = leftColor?.(source) ?? source.data;
      for (let row = 0; row < height; row++) {
        const start = row * width * 4;
        output.data.set(left.subarray(start, start + leftBytes), start);
      }
    }
  }
  context.putImageData(output, 0, 0);
  return { stats: difference?.stats ?? null, clipping: clipping?.clipping ?? null };
}

export function drawPhotoComparison(canvas: HTMLCanvasElement, source: ImageData, settings: PhotoAdjustments,
  view: PhotoComparisonView, splitPercent = 50) {
  return drawView(canvas, source, settings, view, splitPercent, adjustPhoto);
}

type Raster = { source: ImageData; settings: PhotoAdjustments; pixels: ReturnType<typeof adjustPhoto> };
export type PhotoComparisonReference = Readonly<{ source: ImageData; settings: PhotoAdjustments }>;

/** At most two bounded, display-only rasters per mounted studio, neither exported. */
export function createPhotoComparisonRenderer() {
  let edited: Raster | null = null, pinned: Raster | null = null;
  const clear = () => { edited = null; pinned = null; };
  return {
    clear,
    draw(canvas: HTMLCanvasElement, source: ImageData, settings: PhotoAdjustments, view: PhotoComparisonView,
      splitPercent: number, reference?: PhotoComparisonReference | null) {
      if (view !== "split") {
        clear();
        return drawPhotoComparison(canvas, source, settings, view);
      }
      const baseline = reference?.source === source ? reference.settings : null;
      if (edited?.source !== source || edited?.settings !== settings) edited = null;
      if (pinned?.source !== source || pinned?.settings !== baseline) pinned = null;
      return drawView(canvas, source, settings, view, splitPercent, (data, current, dimensions) => {
        if (edited) return edited.pixels;
        const pixels = pinned?.settings === settings ? pinned.pixels : adjustPhoto(data, current, dimensions);
        edited = { source, settings, pixels };
        return pixels;
      }, baseline ? image => {
        if (pinned) return pinned.pixels;
        const pixels = baseline === settings && edited ? edited.pixels : adjustPhoto(image.data, baseline, image);
        pinned = { source, settings: baseline, pixels };
        return pixels;
      } : undefined);
    },
  };
}

export function encodeEditedPhoto(
  source: ImageData, settings: PhotoAdjustments, emit: (blob: Blob | null) => void,
  newCanvas = () => document.createElement("canvas"),
): boolean {
  const canvas = newCanvas();
  // Never reuse the preview canvas: it may display a mask or part of the unedited source.
  if (!drawPhotoComparison(canvas, source, settings, "edited")) return false;
  canvas.toBlob(emit, "image/png");
  return true;
}
