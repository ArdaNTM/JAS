import { adjustPhoto, type PhotoAdjustments } from "./offlinePhoto.ts";
import { clipPhotoPixels, type PhotoCrop } from "./photoCrop.ts";

export function drawPhotoCopy(canvas: HTMLCanvasElement, source: ImageData, settings: PhotoAdjustments, crop: PhotoCrop | null) {
  const pixels = adjustPhoto(source.data, settings, source);
  const clipped = crop ? clipPhotoPixels(pixels, source, crop) : { width: source.width, height: source.height, data: pixels };
  if (!clipped) return false;
  canvas.width = clipped.width;
  canvas.height = clipped.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const next = ctx.createImageData(clipped.width, clipped.height);
  next.data.set(clipped.data);
  ctx.putImageData(next, 0, 0);
  return true;
}
