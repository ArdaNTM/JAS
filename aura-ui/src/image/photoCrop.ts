export type PhotoCrop = Readonly<{ left: number; top: number; width: number; height: number }>;
type Dimensions = Readonly<{ width: number; height: number }>;
export type CropInput = Record<keyof PhotoCrop, string>;

export function validatePhotoCrop(input: CropInput, source: Dimensions): PhotoCrop | null {
  const values = [input.left, input.top, input.width, input.height];
  if (!values.every(value => /^[0-9]{1,4}$/.test(value))) return null;
  const [left, top, width, height] = values.map(Number);
  if (!Number.isSafeInteger(source.width) || !Number.isSafeInteger(source.height)
    || source.width < 1 || source.width > 1280 || source.height < 1 || source.height > 1280
    || width < 1 || height < 1 || left + width > source.width || top + height > source.height) return null;
  return { left, top, width, height };
}

export function clipPhotoPixels(pixels: Uint8ClampedArray, source: Dimensions, crop: PhotoCrop) {
  const bounds = validatePhotoCrop({ left: String(crop.left), top: String(crop.top),
    width: String(crop.width), height: String(crop.height) }, source);
  if (!bounds || pixels.length !== source.width * source.height * 4) return null;
  const { left, top, width, height } = bounds;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = ((y + top) * source.width + left) * 4;
    data.set(pixels.subarray(start, start + width * 4), y * width * 4);
  }
  return { data, width, height };
}

export function movePhotoCrop(input: CropInput, source: Dimensions, direction: "left" | "right" | "up" | "down", step: 1 | 10): CropInput {
  const crop = validatePhotoCrop(input, source);
  if (!crop || (step !== 1 && step !== 10)) return input;
  const dx = direction === "left" ? -step : direction === "right" ? step : 0;
  const dy = direction === "up" ? -step : direction === "down" ? step : 0;
  const left = Math.max(0, Math.min(source.width - crop.width, crop.left + dx));
  const top = Math.max(0, Math.min(source.height - crop.height, crop.top + dy));
  if (left === crop.left && top === crop.top) return input;
  return { ...input, left: String(left), top: String(top) };
}

export function photoCropOverlay(crop: PhotoCrop, source: Dimensions) {
  return {
    left: `${100 * crop.left / source.width}%`,
    top: `${100 * crop.top / source.height}%`,
    width: `${100 * crop.width / source.width}%`,
    height: `${100 * crop.height / source.height}%`,
  };
}

export type TransparentCropResult =
  | { kind: "draft"; crop: CropInput }
  | { kind: "empty" | "unchanged" | "margin-full" | "invalid" };

export function parseTransparentCropMargin(input: string): number | null {
  const value = Number(input);
  return /^\d{1,3}$/u.test(input) && value <= 128 ? value : null;
}

/** Retain every nonzero-alpha source pixel, including faint antialiasing. */
export function transparentPhotoCrop(source: Dimensions & { data: Uint8ClampedArray }, margin = 0): TransparentCropResult {
  const { width, height, data } = source;
  if (!Number.isInteger(margin) || margin < 0 || margin > 128
      || !validatePhotoCrop({ left: "0", top: "0", width: String(width), height: String(height) }, source)
      || data.length !== width * height * 4) return { kind: "invalid" };
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return { kind: "empty" };
  if (minX === 0 && minY === 0 && maxX === width - 1 && maxY === height - 1) return { kind: "unchanged" };
  minX = Math.max(0, minX - margin);
  minY = Math.max(0, minY - margin);
  maxX = Math.min(width - 1, maxX + margin);
  maxY = Math.min(height - 1, maxY + margin);
  if (minX === 0 && minY === 0 && maxX === width - 1 && maxY === height - 1) return { kind: "margin-full" };
  return { kind: "draft", crop: {
    left: String(minX), top: String(minY), width: String(maxX - minX + 1), height: String(maxY - minY + 1),
  } };
}
