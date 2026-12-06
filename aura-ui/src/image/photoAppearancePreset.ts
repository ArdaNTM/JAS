import { DEFAULT_SOFT_LIGHT, type PhotoAdjustments } from "./offlinePhoto.ts";

export type PhotoAppearance = PhotoAdjustments & { softLight: typeof DEFAULT_SOFT_LIGHT; saturation: number };
const format = "aura-gorunum";
export const MAX_APPEARANCE_BYTES = 1024;
const invalid = () => new Error("Bu dosya geçerli bir AURA görünüm ayarı değil.");
const recordWith = (v: unknown, keys: readonly string[]): v is Record<string, unknown> =>
  Boolean(v && typeof v === "object" && !Array.isArray(v)
    && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k)));
const bounded = (n: unknown, min = 0): n is number => typeof n === "number" && Number.isInteger(n) && n >= min && n <= 100;

function validated(value: unknown): PhotoAppearance {
  if (!recordWith(value, ["mode", "brightness", "contrast", "saturation", "light", "mask"])) throw invalid();
  const { mode, brightness, contrast, saturation, light, mask } = value;
  if ((mode !== "original" && mode !== "grayscale" && mode !== "warm" && mode !== "cool")
    || !bounded(brightness, -100) || !bounded(contrast, -100) || !bounded(saturation, -100)
    || !recordWith(light, ["strength", "horizontal", "vertical", "spread"])) throw invalid();
  const { strength, horizontal, vertical, spread } = light;
  if (!bounded(strength, -100) || !bounded(horizontal) || !bounded(vertical) || !bounded(spread)) throw invalid();
  let colorMask: PhotoAppearance["colorMask"];
  if (mask !== null) {
    if (!recordWith(mask, ["color", "tolerance", "feather"])) throw invalid();
    const { color, tolerance, feather } = mask;
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/iu.test(color) || !bounded(tolerance) || !bounded(feather)) throw invalid();
    colorMask = { color: color.toLowerCase(), tolerance, feather };
  }
  return { mode, brightness, contrast, saturation, softLight: { strength, horizontal, vertical, spread }, colorMask };
}

export function encodePhotoAppearance(appearance: PhotoAppearance): string {
  const { mode, brightness, contrast, saturation, softLight, colorMask } = appearance;
  const settings = { mode, brightness, contrast, saturation, light: softLight, mask: colorMask ?? null };
  validated(settings);
  return JSON.stringify({ format, version: 1, settings });
}

export async function readPhotoAppearance(file: File): Promise<PhotoAppearance> {
  if (!/\.json$/iu.test(file.name) || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_APPEARANCE_BYTES) {
    throw new Error("En fazla 1 KiB boyutunda bir AURA görünüm JSON dosyası seç.");
  }
  try {
    const bytes = await file.slice(0, MAX_APPEARANCE_BYTES + 1).arrayBuffer();
    if (bytes.byteLength !== file.size || bytes.byteLength > MAX_APPEARANCE_BYTES) throw invalid();
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!recordWith(value, ["format", "version", "settings"]) || value.format !== format || value.version !== 1) throw invalid();
    return validated(value.settings);
  } catch { throw invalid(); }
}
