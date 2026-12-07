import { readPhotoHeader } from "../image/offlinePhoto.ts";

export const SILHOUETTE_LIMIT = 24;
export const SILHOUETTE_BYTES = 64 * 1024;
export const SILHOUETTE_VIEWS = ["front", "side", "top"] as const;
export type SilhouetteView = typeof SILHOUETTE_VIEWS[number];
export type Silhouette = Readonly<{ width: number; height: number; bits: readonly number[] }>;
export type Silhouettes = Readonly<Record<SilhouetteView, Silhouette>>;
export type SilhouetteVolume = Readonly<{ width: number; height: number; depth: number; cellMm: number; filled: readonly number[] }>;
export type VolumeResult = { kind: "ready"; volume: SilhouetteVolume } | { kind: "invalid" | "grid" | "inconsistent" };
type MaskRead = { kind: "ready"; mask: Silhouette } | { kind: "invalid" | "cancelled" };
const edge = (length: number) => Number.isInteger(length) && length >= 2 && length <= SILHOUETTE_LIMIT;

export function maskFromAlpha(width: number, height: number, rgba: Uint8ClampedArray): Silhouette | null {
  if (!edge(width) || !edge(height) || rgba.length !== width * height * 4) return null;
  const bits: number[] = [];
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 0 && rgba[i] !== 255) return null;
    bits.push(Number(rgba[i] === 255));
  }
  return bits.includes(0) && bits.includes(1) ? { width, height, bits } : null;
}

function readAlpha(image: ImageBitmap): Uint8ClampedArray | null {
  const canvas = document.createElement("canvas");
  canvas.width = image.width; canvas.height = image.height;
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
    if (!context) return null;
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height).data;
  } finally { canvas.width = 0; canvas.height = 0; }
}

function singlePng(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  for (let at = 8; at + 12 <= bytes.byteLength;) {
    const length = view.getUint32(at);
    const type = view.getUint32(at + 4);
    if (at + 12 + length > bytes.byteLength || type === 0x6163544c) return false; // no animated PNG
    if (type === 0x49454e44) return length === 0 && at + 12 === bytes.byteLength;
    at += 12 + length;
  }
  return false;
}

export async function readSilhouettePng(file: Pick<Blob, "size" | "arrayBuffer">, signal: AbortSignal,
  decode = globalThis.createImageBitmap, rgbaOf = readAlpha): Promise<MaskRead> {
  const invalid = (): MaskRead => ({ kind: signal.aborted ? "cancelled" : "invalid" });
  if (signal.aborted || !decode || file.size < 45 || file.size > SILHOUETTE_BYTES) return invalid();
  try {
    const bytes = await file.arrayBuffer();
    if (signal.aborted || bytes.byteLength !== file.size || bytes.byteLength > SILHOUETTE_BYTES) return invalid();
    const meta = readPhotoHeader(new Uint8Array(bytes));
    if (meta.mime !== "image/png" || !edge(meta.width) || !edge(meta.height) || !singlePng(bytes)) return invalid();
    const bitmap = await decode(new Blob([bytes], { type: "image/png" }));
    try {
      if (signal.aborted || bitmap.width !== meta.width || bitmap.height !== meta.height) return invalid();
      const rgba = rgbaOf(bitmap);
      const mask = rgba && maskFromAlpha(meta.width, meta.height, rgba);
      return mask && !signal.aborted ? { kind: "ready", mask } : invalid();
    } finally { bitmap.close(); }
  } catch { return invalid(); }
}

export function parseSilhouetteScale(raw: string): number | null {
  if (!/^\d{1,2}(?:[.,]\d{1,2})?$/u.test(raw.trim())) return null;
  const mm = Number(raw.trim().replace(",", "."));
  return mm >= .1 && mm <= 50 ? mm : null;
}

function validMask(mask: Silhouette | undefined) {
  return Boolean(mask && edge(mask.width) && edge(mask.height) && mask.bits.length === mask.width * mask.height
    && mask.bits.every(bit => bit === 0 || bit === 1) && mask.bits.includes(0) && mask.bits.includes(1));
}

export function measureFrontSilhouette(front: Silhouette | undefined, cellMm: number | null) {
  if (!front || !validMask(front)) return null;
  let left = front.width, top = front.height, right = -1, bottom = -1;
  for (const [at, bit] of front.bits.entries()) {
    if (bit === 0) continue;
    if (bit !== 1) return null;
    const x = at % front.width, row = Math.floor(at / front.width);
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, row); bottom = Math.max(bottom, row);
  }
  const width = right - left + 1, height = bottom - top + 1;
  const scale = cellMm !== null && Number.isFinite(cellMm) && cellMm >= .1 && cellMm <= 50 ? cellMm : null;
  return {
    source: "front-mask" as const,
    pixels: { left, top, width, height },
    scaleMmPerPixel: scale,
    projectedMm: scale === null ? null : {
      width: Math.round(width * scale * 100) / 100, height: Math.round(height * scale * 100) / 100,
    },
    depthMm: null,
    backFace: null,
  };
}

export function reconstructSilhouettes(sources: Partial<Silhouettes>, cellMm: number | null): VolumeResult {
  const { front, side, top } = sources;
  if (!front || !side || !top || SILHOUETTE_VIEWS.some(view => !validMask(sources[view]))
    || cellMm === null || !Number.isFinite(cellMm) || cellMm < .1 || cellMm > 50) return { kind: "invalid" };
  const { width, height } = front, depth = side.width;
  if (side.height !== height || top.width !== width || top.height !== depth) return { kind: "grid" };
  const seenF = new Uint8Array(width * height), seenS = new Uint8Array(depth * height), seenT = new Uint8Array(width * depth);
  const filled: number[] = [];
  for (let y = 0; y < height; y++) for (let z = 0; z < depth; z++) for (let x = 0; x < width; x++) {
    // Front is X/Y and side Z/Y, both bottom-to-top relative to image rows; top is X/Z.
    const f = (height - 1 - y) * width + x, s = (height - 1 - y) * depth + z, t = z * width + x;
    if (front.bits[f] && side.bits[s] && top.bits[t]) {
      filled.push((y * depth + z) * width + x);
      seenF[f] = seenS[s] = seenT[t] = 1;
    }
  }
  if (!filled.length || !front.bits.every((bit, i) => bit === seenF[i])
    || !side.bits.every((bit, i) => bit === seenS[i]) || !top.bits.every((bit, i) => bit === seenT[i])) return { kind: "inconsistent" };
  return { kind: "ready", volume: { width, height, depth, cellMm, filled } };
}

export function trimSilhouetteVolume(source: SilhouetteVolume, maxLayers: number): SilhouetteVolume | null {
  if (!Number.isInteger(maxLayers) || maxLayers < 1 || maxLayers > source.height) return null;
  const filled = source.filled.filter(id => id < maxLayers * source.width * source.depth);
  return filled.length ? { ...source, filled } : null;
}

export function silhouetteLayer(source: SilhouetteVolume, layer: number) {
  if (!Number.isInteger(layer) || layer < 0 || layer >= source.height) return [];
  const first = layer * source.width * source.depth;
  return source.filled.filter(id => id >= first && id < first + source.width * source.depth).map(id => ({
    x: (id - first) % source.width, z: Math.floor((id - first) / source.width),
  }));
}
