import { adjustPhoto, type PhotoAdjustments } from "./offlinePhoto.ts";
import { orientPhotoPixels, type PhotoOrientation } from "./photoOrientation.ts";
import { clipPhotoPixels, type PhotoCrop } from "./photoCrop.ts";

export function drawPhotoCopy(canvas: HTMLCanvasElement, source: ImageData, settings: PhotoAdjustments, crop: PhotoCrop | null, orientation: PhotoOrientation = 0) {
  const pixels = adjustPhoto(source.data, settings, source);
  const clipped = crop ? clipPhotoPixels(pixels, source, crop) : { width: source.width, height: source.height, data: pixels };
  if (!clipped) return false;
  const output = orientPhotoPixels(clipped, orientation);
  canvas.width = output.width;
  canvas.height = output.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const next = ctx.createImageData(output.width, output.height);
  next.data.set(output.data);
  ctx.putImageData(next, 0, 0);
  return true;
}
