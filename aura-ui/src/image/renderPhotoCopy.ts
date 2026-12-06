import { adjustPhoto, type PhotoAdjustments } from "./offlinePhoto.ts";
import { orientPhotoPixels, type PhotoOrientation, type PhotoReflection } from "./photoOrientation.ts";
import { padPhotoOutput, type PhotoOutputFrame } from "./photoOutputFrame.ts";
import { clipPhotoPixels, type PhotoCrop } from "./photoCrop.ts";

export function drawPhotoCopy(canvas: HTMLCanvasElement, source: ImageData, settings: PhotoAdjustments, crop: PhotoCrop | null, orientation: PhotoOrientation = 0, frame: PhotoOutputFrame | null = null, reflection?: PhotoReflection) {
  const pixels = adjustPhoto(source.data, settings, source);
  const clipped = crop ? clipPhotoPixels(pixels, source, crop) : { width: source.width, height: source.height, data: pixels };
  if (!clipped) return false;
  const oriented = orientPhotoPixels(clipped, orientation, reflection);
  const output = frame ? padPhotoOutput(oriented, frame) : oriented;
  if (!output) return false;
  canvas.width = output.width;
  canvas.height = output.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const next = ctx.createImageData(output.width, output.height);
  next.data.set(output.data);
  ctx.putImageData(next, 0, 0);
  return true;
}
