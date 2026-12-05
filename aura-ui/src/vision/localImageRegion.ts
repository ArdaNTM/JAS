const maxBytes = 8 * 1024 * 1024;
const maxPixels = 4 * 1024 * 1024;
const maxSide = 4096;
const maxOutputSide = 1280;
const pngPrefix = "data:image/png;base64,";
const headerPrefix = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];

type Size = { width: number; height: number };
export type RegionEdges = { left: number; top: number; right: number; bottom: number };
export type RegionPixels = Size & { x: number; y: number };
export const wholeImage: Readonly<RegionEdges> = { left: 0, top: 0, right: 100, bottom: 100 };
export const OCR_REGION_PRESETS = [
  { id: "top", label: "Üst bölüm", edges: { left: 0, top: 0, right: 100, bottom: 60 } },
  { id: "center", label: "Orta kutu", edges: { left: 25, top: 25, right: 75, bottom: 75 } },
  { id: "bottom", label: "Alt bölüm", edges: { left: 0, top: 40, right: 100, bottom: 100 } },
] as const;
export const INITIAL_OCR_REGION: Readonly<RegionEdges> = OCR_REGION_PRESETS[1].edges;


function bounded(size: Size) {
  return [size.width, size.height].every(side => Number.isSafeInteger(side) && side >= 1 && side <= maxSide)
    && size.width * size.height <= maxPixels;
}

/** Cheap preflight, before handing arbitrary input to the browser's image decoder. */
export async function inspectLocalOcrImage(file: Pick<File, "type" | "size" | "slice">): Promise<Size> {
  if (file.type !== "image/png" || !Number.isSafeInteger(file.size) || file.size < 33 || file.size > maxBytes) {
    throw new Error("8 MiB’ı aşmayan, geçerli bir PNG dosyası seç.");
  }
  const header = new Uint8Array(await file.slice(0, 33).arrayBuffer());
  if (header.length !== 33 || !headerPrefix.every((byte, index) => byte === header[index])) {
    throw new Error("PNG başlığı doğrulanamadı.");
  }
  const view = new DataView(header.buffer);
  const size = { width: view.getUint32(16), height: view.getUint32(20) };
  if (!bounded(size)) throw new Error("Görsel en fazla 4096 piksel kenar ve 4 Mi piksel alan içerebilir.");
  return size;
}

export function localOcrRegion(size: Size, { left, top, right, bottom }: RegionEdges): RegionPixels | null {
  if (!bounded(size) || ![left, top, right, bottom].every(edge => Number.isSafeInteger(edge) && edge >= 0 && edge <= 100)) return null;
  const x = Math.ceil(left * size.width / 100);
  const y = Math.ceil(top * size.height / 100);
  const width = Math.floor(right * size.width / 100) - x;
  const height = Math.floor(bottom * size.height / 100) - y;
  return width >= 1 && height >= 1 ? { x, y, width, height } : null;
}

export function previewOcrImageSize({ width, height }: Size, max = 640): Size {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Draw exactly the approved source rectangle, then strip metadata by encoding new pixels. */
export function encodeLocalOcrRegion(image: ImageBitmap, edges: RegionEdges,
  createCanvas: () => HTMLCanvasElement = () => document.createElement("canvas")) {
  const region = localOcrRegion(image, edges);
  if (!region) throw new Error("Metin okunacak geçerli bir bölge seç.");
  const output = previewOcrImageSize(region, maxOutputSide);
  const canvas = createCanvas();
  canvas.width = output.width;
  canvas.height = output.height;
  let isolated: HTMLCanvasElement | null = null;
  try {
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Yerel PNG bölgesi hazırlanamadı.");
    // Composite onto white. On resize, isolate one-to-one first: a browser's
    // interpolation kernel must not sample original pixels across the crop edge.
    const resized = output.width !== region.width || output.height !== region.height;
    if (resized) {
      isolated = createCanvas();
      isolated.width = region.width;
      isolated.height = region.height;
    }
    const target = isolated ? isolated.getContext("2d", { alpha: false }) : context;
    if (!target) throw new Error("Yerel PNG bölgesi ayrıştırılamadı.");
    target.fillStyle = "#fff";
    target.fillRect(0, 0, region.width, region.height);
    target.imageSmoothingEnabled = false;
    target.drawImage(image, region.x, region.y, region.width, region.height, 0, 0, region.width, region.height);
    if (isolated) context.drawImage(isolated, 0, 0, output.width, output.height);
    const encoded = canvas.toDataURL("image/png");
    if (!encoded.startsWith(pngPrefix) || encoded.length <= pngPrefix.length
      || encoded.length > pngPrefix.length + Math.ceil(maxBytes / 3) * 4) {
      throw new Error("Bölge yerel PNG olarak kodlanamadı.");
    }
    return encoded.slice(pngPrefix.length);
  } finally {
    if (isolated) isolated.width = isolated.height = 0;
    canvas.width = canvas.height = 0;
  }
}
