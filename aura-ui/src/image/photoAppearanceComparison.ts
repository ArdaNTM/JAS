import { drawPhotoCopy } from "./renderPhotoCopy.ts";
import type { PhotoAppearance } from "./photoAppearancePreset.ts";
import type { PhotoCrop } from "./photoCrop.ts";
import type { PhotoOrientation, PhotoReflection } from "./photoOrientation.ts";
import type { PhotoOutputFrame } from "./photoOutputFrame.ts";

export type AppearanceComparison = {
  source: ImageData;
  current: PhotoAppearance;
  candidate: PhotoAppearance;
  crop: PhotoCrop | null;
  orientation: PhotoOrientation;
  reflection: PhotoReflection;
  frame: PhotoOutputFrame | null;
};

/** A read-only comparison of exactly the compositor used by the PNG copy. */
export function drawAppearanceComparison(currentCanvas: HTMLCanvasElement, candidateCanvas: HTMLCanvasElement, input: AppearanceComparison) {
  const { source, current, candidate, crop, orientation, reflection, frame } = input;
  const bounded = (size: { width: number; height: number }) => [size.width, size.height]
    .every(value => Number.isInteger(value) && value > 0 && value <= 1280);
  if (!bounded(source) || (frame && !bounded(frame)) || currentCanvas === candidateCanvas) return false;
  return drawPhotoCopy(currentCanvas, source, current, crop, orientation, frame, reflection)
    && drawPhotoCopy(candidateCanvas, source, candidate, crop, orientation, frame, reflection);
}
