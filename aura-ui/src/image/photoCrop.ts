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
