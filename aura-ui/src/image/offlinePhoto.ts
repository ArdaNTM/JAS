export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_INPUT_EDGE = 4096;
const MAX_INPUT_PIXELS = 8_000_000;
const MAX_PREVIEW_EDGE = 1280;
export type PhotoMode = "original" | "grayscale" | "warm" | "cool";
export type SoftLight = { strength: number; horizontal: number; vertical: number; spread: number };
export const DEFAULT_SOFT_LIGHT: Readonly<SoftLight> = Object.freeze({
  strength: 0, horizontal: 50, vertical: 50, spread: 50,
});
export type NeutralBalance = readonly [number, number, number];
export type PhotoAdjustments = {
  mode: PhotoMode; brightness: number; contrast: number; softLight?: Readonly<SoftLight>; neutralBalance?: NeutralBalance;
};
type PhotoDimensions = { width: number; height: number };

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

const MIN_GAIN = .65;
const MAX_GAIN = 1.6;
const validGain = (n: number) => Number.isFinite(n) && n >= MIN_GAIN && n <= MAX_GAIN;

export function sampleNeutralBalance(source: Uint8ClampedArray, { width, height }: PhotoDimensions,
  x: number, y: number): NeutralBalance | null {
  if (![width, height, x, y].every(Number.isInteger) || width < 3 || height < 3 ||
      width > MAX_PREVIEW_EDGE || height > MAX_PREVIEW_EDGE || source.length !== width * height * 4 ||
      x < 1 || x >= width - 1 || y < 1 || y >= height - 1) return null;
  let r = 0, g = 0, b = 0, count = 0;
  const min = [255, 255, 255], max = [0, 0, 0];
  for (let py = y - 1; py <= y + 1; py++) {
    for (let px = x - 1; px <= x + 1; px++) {
      const i = (py * width + px) * 4;
      const low = Math.min(source[i], source[i + 1], source[i + 2]);
      const high = Math.max(source[i], source[i + 1], source[i + 2]);
      if (source[i + 3] < 230 || low < 16 || high > 239) continue;
      for (let c = 0; c < 3; c++) {
        min[c] = Math.min(min[c], source[i + c]);
        max[c] = Math.max(max[c], source[i + c]);
      }
      r += source[i]; g += source[i + 1]; b += source[i + 2]; count++;
    }
  }
  if (count < 7 || max.some((value, i) => value - min[i] > 32)) return null;
  const target = (r + g + b) / 3;
  const gains = [target / r, target / g, target / b] as const;
  return gains.every(validGain) ? gains : null;
}

export function adjustPhoto(
  source: Uint8ClampedArray,
  { mode, brightness, contrast, softLight, neutralBalance }: PhotoAdjustments,
  dimensions?: PhotoDimensions,
) {
  const output = new Uint8ClampedArray(source.length);
  const clamp = (n: number) => Number.isFinite(n) ? Math.min(100, Math.max(-100, n)) : 0;
  const width = dimensions?.width ?? 0;
  const height = dimensions?.height ?? 0;
  const strength = clamp(softLight?.strength ?? 0) * .006;
  const hasLight = strength !== 0 && Number.isInteger(width) && Number.isInteger(height)
    && width > 0 && height > 0 && width <= MAX_PREVIEW_EDGE && height <= MAX_PREVIEW_EDGE
    && width * height * 4 === source.length;
  const percent = (n: number | undefined, fallback: number) =>
    n === undefined || !Number.isFinite(n) ? fallback : Math.min(100, Math.max(0, n));
  const span = Math.max(width - 1, height - 1, 1);
  const centerX = percent(softLight?.horizontal, 50) * (width - 1) / 100;
  const centerY = percent(softLight?.vertical, 50) * (height - 1) / 100;
  const reach = 0.12 + percent(softLight?.spread, 50) * .007;
  // A finite 2D radial falloff measured in image pixels, not depth or normals.
  const radiusSquared = (span * reach) ** 2;
  const shift = clamp(brightness) * 1.275;
  const factor = 1 + clamp(contrast) / 125;
  const balance = neutralBalance?.length === 3 && neutralBalance.every(validGain) ? neutralBalance : null;
  for (let i = 0; i < source.length; i += 4) {
    let r = source[i], g = source[i + 1], b = source[i + 2];
    if (balance && source[i + 3] !== 0) {
      r = Math.min(255, r * balance[0]); g = Math.min(255, g * balance[1]); b = Math.min(255, b * balance[2]);
    }
    if (mode === "grayscale") r = g = b = Math.round((299 * r + 587 * g + 114 * b) / 1000);
    if (mode === "warm") { r += 18; g += 4; b -= 14; }
    if (mode === "cool") { r -= 12; g += 3; b += 18; }
    output[i] = (r - 128) * factor + 128 + shift;
    output[i + 1] = (g - 128) * factor + 128 + shift;
    output[i + 2] = (b - 128) * factor + 128 + shift;
    const alpha = source[i + 3];
    output[i + 3] = alpha;
    if (hasLight && alpha !== 0) {
      const index = i / 4;
      const dx = (index % width) - centerX;
      const dy = Math.floor(index / width) - centerY;
      const t = 1 - (dx * dx + dy * dy) / radiusSquared;
      if (t <= 0) continue;
      const influence = strength * t * t * (3 - 2 * t);
      for (let channel = i; channel < i + 3; channel++) {
        const value = output[channel];
        output[channel] = value + influence * (influence > 0 ? 255 - value : value);
      }
    }
  }
  return output;
}
