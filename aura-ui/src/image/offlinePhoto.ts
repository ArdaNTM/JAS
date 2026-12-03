export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_INPUT_EDGE = 4096;
const MAX_INPUT_PIXELS = 8_000_000;
const MAX_PREVIEW_EDGE = 1280;
export type PhotoMode = "original" | "grayscale" | "warm" | "cool";
export type PhotoAdjustments = { mode: PhotoMode; brightness: number; contrast: number };

export function readPhotoHeader(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const png = [137, 80, 78, 71, 13, 10, 26, 10];
  function checked(width: number, height: number, mime: "image/png" | "image/jpeg") {
    if (width < 1 || height < 1 || width > MAX_INPUT_EDGE || height > MAX_INPUT_EDGE
      || width * height > MAX_INPUT_PIXELS) {
      throw new Error("Görsel çok büyük. En fazla 4096 piksel kenar ve 8 milyon piksel.");
    }
    const scale = Math.min(1, MAX_PREVIEW_EDGE / Math.max(width, height));
    return { width, height, mime, outputWidth: Math.max(1, Math.round(width * scale)),
      outputHeight: Math.max(1, Math.round(height * scale)) };
  }
  if (bytes.length >= 24 && png.every((value, i) => bytes[i] === value)
    && view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452) {
    return checked(view.getUint32(16), view.getUint32(20), "image/png");
  }
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216) {
    let i = 2;
    for (let count = 0; i + 3 < bytes.length && count < 2048; count++) {
      if (bytes[i++] !== 255) break;
      while (i < bytes.length && bytes[i] === 255) i++;
      const marker = bytes[i++];
      if (marker === 0xda || marker === 0xd9 || i + 2 > bytes.length) break;
      const length = view.getUint16(i);
      if (length < 2 || i + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) {
        return checked(view.getUint16(i + 5), view.getUint16(i + 3), "image/jpeg");
      }
      i += length;
    }
  }
  throw new Error("Geçerli bir PNG veya JPEG dosyası seç.");
}

export function adjustPhoto(source: Uint8ClampedArray, { mode, brightness, contrast }: PhotoAdjustments) {
  const output = new Uint8ClampedArray(source.length);
  const clamp = (n: number) => Number.isFinite(n) ? Math.min(100, Math.max(-100, n)) : 0;
  const shift = clamp(brightness) * 1.275;
  const factor = 1 + clamp(contrast) / 125;
  for (let i = 0; i < source.length; i += 4) {
    let r = source[i], g = source[i + 1], b = source[i + 2];
    if (mode === "grayscale") r = g = b = Math.round((299 * r + 587 * g + 114 * b) / 1000);
    if (mode === "warm") { r += 18; g += 4; b -= 14; }
    if (mode === "cool") { r -= 12; g += 3; b += 18; }
    output[i] = (r - 128) * factor + 128 + shift;
    output[i + 1] = (g - 128) * factor + 128 + shift;
    output[i + 2] = (b - 128) * factor + 128 + shift;
    output[i + 3] = source[i + 3];
  }
  return output;
}
