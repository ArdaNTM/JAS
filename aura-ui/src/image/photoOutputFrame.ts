const MAX_OUTPUT_EDGE = 1280;
export type PhotoOutputFrame = Readonly<{ width: number; height: number }>;
type PhotoPixels = { width: number; height: number; data: Uint8ClampedArray };

export function parsePhotoOutputFrame(widthText: string, heightText: string, image: PhotoOutputFrame): PhotoOutputFrame | null {
  if (!/^\d{1,4}$/.test(widthText) || !/^\d{1,4}$/.test(heightText)) return null;
  const frame = { width: Number(widthText), height: Number(heightText) };
  return fitsPhotoOutputFrame(frame, image) ? frame : null;
}

function fitsPhotoOutputFrame(frame: PhotoOutputFrame, image: PhotoOutputFrame): boolean {
  return [frame.width, frame.height, image.width, image.height].every(value =>
    Number.isInteger(value) && value >= 1 && value <= MAX_OUTPUT_EDGE)
    && frame.width >= image.width && frame.height >= image.height;
}

export function padPhotoOutput(image: PhotoPixels, frame: PhotoOutputFrame): PhotoPixels | null {
  if (!fitsPhotoOutputFrame(frame, image) || image.data.length !== image.width * image.height * 4) return null;
  if (frame.width === image.width && frame.height === image.height) return image;
  const left = Math.floor((frame.width - image.width) / 2);
  const top = Math.floor((frame.height - image.height) / 2);
  const data = new Uint8ClampedArray(frame.width * frame.height * 4);
  const row = image.width * 4;
  for (let y = 0; y < image.height; y++) {
    data.set(image.data.subarray(y * row, (y + 1) * row), ((top + y) * frame.width + left) * 4);
  }
  return { ...frame, data };
}
