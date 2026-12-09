import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { inspectPortraitSheetPng, type CalibrationProof, type PortraitSheetEditionPair,
  type PortraitSheetFile } from "./storyPortraitReviewSheets";

export const PORTRAIT_MATERIAL_REPORT = "aura-portre-malzeme.json";
export const MATERIAL_SIDE = 128;
export const MATERIAL_CENTER_COUNT = 4096;
export const MATERIAL_PRECISION = 1_000_000;
const LIMIT = 23_000;
const PNG_LIMIT = 96_000;
const THRESHOLD = 3;
const FACTORS = ["renk_q", "puruz_q", "metalik_q"] as const;
const SHA = /^[a-f0-9]{64}(?![\s\S])/u;

export const MATERIAL_ROLES = [
  ["face", "Yüz"], ["hair", "Saç"], ["brow", "Kaş"], ["lid", "Göz kapağı"],
  ["iris", "İris"], ["lip-upper", "Üst dudak"], ["lip-lower", "Alt dudak"], ["concha", "Kulak çanağı"],
] as const;
type MaterialId = typeof MATERIAL_ROLES[number][0];
type Factor = typeof FACTORS[number];
type Triplet = readonly [number, number, number];
type LocalFile = Pick<File, "name" | "size" | "arrayBuffer">;
type Surface = Readonly<{ color: Triplet; roughness: number; metallic: number; image: PortraitSheetFile }>;
type MaterialCounts = Readonly<{
  before: Triplet; after: Triplet; above: number; peak: number; meanMilli: number;
}>;
export type MaterialRegion = Readonly<{
  id: MaterialId; label: string; changed: readonly Factor[]; before: Surface; after: Surface; samples: MaterialCounts;
}>;
export type PortraitMaterialReport = Readonly<{ regions: readonly MaterialRegion[] }>;
export type VerifiedMaterialSwatches = Readonly<{ before: Blob; after: Blob }>;

function object(value: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length ||
      !fields.every(key => Object.hasOwn(value, key))) throw Error(`${label}: beklenmeyen veya eksik alan var.`);
  return value as Record<string, unknown>;
}
function sha(value: unknown): string {
  if (typeof value !== "string" || !SHA.test(value)) throw Error("Malzeme için geçerli bir SHA-256 izi gerekli.");
  return value;
}
function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw Error("Malzeme raporunda izin verilen aralığın dışında sayı var.");
  }
  return value;
}
function triplet(value: unknown, max: number): Triplet {
  if (!Array.isArray(value) || value.length !== 3) throw Error("Malzeme raporunda üç RGB kanalı gerekli.");
  return [integer(value[0], 0, max), integer(value[1], 0, max), integer(value[2], 0, max)];
}
function equalRGB(a: Triplet, b: Triplet) { return a.every((value, i) => value === b[i]); }

function surface(value: unknown, prefix: string, side: "once" | "sonra"): Surface {
  const row = object(value, ["pbr", "numune"], "Portre malzemesi");
  const factors = object(row.pbr, FACTORS, "Malzeme katsayıları");
  const image = object(row.numune, ["dosya", "bayt", "sha256"], "Malzeme numunesi");
  const fileName = `${prefix}-${side}.png`;
  if (image.dosya !== fileName) throw Error("Malzeme PNG adı bu bölgeye veya üretime ait değil.");
  return {
    color: triplet(factors.renk_q, MATERIAL_PRECISION),
    roughness: integer(factors.puruz_q, 0, MATERIAL_PRECISION),
    metallic: integer(factors.metalik_q, 0, MATERIAL_PRECISION),
    image: { fileName, width: MATERIAL_SIDE, height: MATERIAL_SIDE,
      bytes: integer(image.bayt, 57, PNG_LIMIT), sha256: sha(image.sha256) },
  };
}

function sampleCounts(value: unknown): MaterialCounts {
  const row = object(value, ["ornek", "esik_ustu", "tepe", "ortalama_q", "once_rgb", "sonra_rgb"], "Malzeme ölçümleri");
  if (row.ornek !== MATERIAL_CENTER_COUNT) throw Error("Malzeme numunesi 4.096 merkez pikseli içermeli.");
  const above = integer(row.esik_ustu, 0, MATERIAL_CENTER_COUNT);
  const peak = integer(row.tepe, 0, 255), meanMilli = integer(row.ortalama_q, 0, 255_000);
  const below = MATERIAL_CENTER_COUNT - above;
  const minTotal = above ? THRESHOLD * (above - 1) + peak : peak;
  const maxTotal = above * peak + below * Math.min(peak, THRESHOLD - 1);
  if ((peak >= THRESHOLD) !== (above > 0) || meanMilli > tiesEven(1000 * maxTotal, MATERIAL_CENTER_COUNT) ||
      meanMilli < tiesEven(1000 * minTotal, MATERIAL_CENTER_COUNT)) {
    throw Error("Malzeme ölçüm sayıları birbiriyle uyuşmuyor.");
  }
  return { above, peak, meanMilli, before: triplet(row.once_rgb, 255), after: triplet(row.sonra_rgb, 255) };
}

function region(value: unknown, index: number): MaterialRegion {
  const row = object(value, ["kimlik", "degisen", "once", "sonra", "numune_farki"], "Malzeme bölgesi");
  const [id, label] = MATERIAL_ROLES[index];
  if (row.kimlik !== id) throw Error("Malzeme bölgelerinin kimliği veya sırası değişmiş.");
  const prefix = String(index + 1).padStart(2, "0");
  const before = surface(row.once, prefix, "once"), after = surface(row.sonra, prefix, "sonra");
  const changed = FACTORS.filter(key => key === "renk_q" ? !equalRGB(before.color, after.color) :
    key === "puruz_q" ? before.roughness !== after.roughness : before.metallic !== after.metallic);
  const seen = row.degisen;
  if (!Array.isArray(seen) || seen.length !== changed.length || changed.some((key, i) => seen[i] !== key)) {
    throw Error("Malzeme değişikliği listesi rapordaki değerlerle eşleşmiyor.");
  }
  const samples = sampleCounts(row.numune_farki);
  if (!changed.length && (before.image.sha256 !== after.image.sha256 || before.image.bytes !== after.image.bytes ||
      samples.above !== 0 || samples.peak !== 0 || samples.meanMilli !== 0 || !equalRGB(samples.before, samples.after))) {
    throw Error("Malzeme değerleri eşitken sabit numunelerin de aynı olması gerekir.");
  }
  return { id, label, before, after, changed, samples };
}

export async function inspectPortraitMaterialReport(
  file: LocalFile, expected: string, pair: PortraitSheetEditionPair, calibration: CalibrationProof,
): Promise<PortraitMaterialReport> {
  const pin = sha(expected.trim());
  if (file.name !== PORTRAIT_MATERIAL_REPORT) throw Error(`Yalnız ${PORTRAIT_MATERIAL_REPORT} dosyasını seç.`);
  integer(file.size, 1, LIMIT);
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw Error("Malzeme raporunun boyutu okunurken değişti.");
  if (!globalThis.crypto?.subtle) throw Error("Malzeme izini denetlemek için güvenli bir yerel AURA oturumu gerekli.");
  const seen = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), value =>
    value.toString(16).padStart(2, "0")).join("");
  if (seen !== pin) throw Error("Malzeme raporunun izi kayıtlı onayla eşleşmiyor.");
  const record = object(decodeBoundedLocalStoryObject(bytes, LIMIT), [
    "surum", "profil", "cift_sha256", "karakter", "oyku_sha256", "once_glb_sha256", "sonra_glb_sha256",
    "genislik", "yukseklik", "kanal_esigi", "pbr_boleni", "alanlar",
  ], "Yerel malzeme raporu");
  if (record.surum !== 1 || record.profil !== "ortak-kadraj-portre-malzeme-1" ||
      record.genislik !== MATERIAL_SIDE || record.yukseklik !== MATERIAL_SIDE ||
      record.kanal_esigi !== THRESHOLD || record.pbr_boleni !== MATERIAL_PRECISION) {
    throw Error("Yerel portre malzeme raporunun biçimi desteklenmiyor.");
  }
  if (sha(record.cift_sha256) !== calibration.manifestSha256 || record.karakter !== pair.before.actor ||
      record.karakter !== pair.after.actor || sha(record.oyku_sha256) !== pair.before.storySha256 ||
      record.oyku_sha256 !== pair.after.storySha256 || sha(record.once_glb_sha256) !== pair.before.glbSha256 ||
      sha(record.sonra_glb_sha256) !== pair.after.glbSha256) {
    throw Error("Malzeme raporu onaylı ortak kadraj ve iki üretimle eşleşmiyor.");
  }
  if (!Array.isArray(record.alanlar) || record.alanlar.length !== MATERIAL_ROLES.length) {
    throw Error("Malzeme raporunda sekiz sabit bölge olmalı.");
  }
  return { regions: record.alanlar.map(region) };
}

function tiesEven(numerator: number, denominator: number) {
  const floor = Math.floor(numerator / denominator), doubledRemainder = (numerator % denominator) * 2;
  return floor + Number(doubledRemainder > denominator || doubledRemainder === denominator && floor % 2 !== 0);
}

/** Fixed 64×64 center audit of saved swatches; no geometry or portrait images are inputs. */
export function measurePortraitMaterialSamples(before: Uint8ClampedArray, after: Uint8ClampedArray): MaterialCounts {
  if (before.length !== MATERIAL_SIDE ** 2 * 4 || after.length !== before.length) {
    throw Error("Malzeme numunelerinin çözünürlüğü 128 × 128 olmalı.");
  }
  if (before.some((value, index) => index % 4 === 3 && value !== 255) ||
      after.some((value, index) => index % 4 === 3 && value !== 255)) {
    throw Error("Malzeme numunesinin pikselleri opak olmalı.");
  }
  let above = 0, peak = 0, total = 0;
  const previous = [0, 0, 0], later = [0, 0, 0];
  for (let y = 32; y < 96; y++) for (let x = 32; x < 96; x++) {
    const index = 4 * (y * MATERIAL_SIDE + x);
    let distance = 0;
    for (let channel = 0; channel < 3; channel++) {
      previous[channel] += before[index + channel];
      later[channel] += after[index + channel];
      distance = Math.max(distance, Math.abs(before[index + channel] - after[index + channel]));
    }
    if (distance >= THRESHOLD) above++;
    peak = Math.max(peak, distance);
    total += distance;
  }
  function average(numbers: readonly number[]): Triplet {
    return [tiesEven(numbers[0], MATERIAL_CENTER_COUNT), tiesEven(numbers[1], MATERIAL_CENTER_COUNT),
      tiesEven(numbers[2], MATERIAL_CENTER_COUNT)];
  }
  return { above, peak, meanMilli: tiesEven(total * 1000, MATERIAL_CENTER_COUNT),
    before: average(previous), after: average(later) };
}

async function materialPixels(blob: Blob, active: () => boolean) {
  if (!active()) throw Error("Malzeme denetimi durduruldu.");
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") {
    throw Error("Bu yerel tarayıcı malzeme PNG piksellerini doğrulayamıyor.");
  }
  const image = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none", imageOrientation: "none" });
  try {
    if (!active()) throw Error("Malzeme denetimi durduruldu.");
    if (image.width !== MATERIAL_SIDE || image.height !== MATERIAL_SIDE) throw Error("Malzeme PNG çözünürlüğü yanlış.");
    const context = new OffscreenCanvas(MATERIAL_SIDE, MATERIAL_SIDE).getContext("2d", { willReadFrequently: true });
    if (!context) throw Error("Malzeme PNG pikselleri açılamadı.");
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, MATERIAL_SIDE, MATERIAL_SIDE).data;
  } finally { image.close(); }
}

export async function inspectPortraitMaterialSwatches(
  once: LocalFile, sonra: LocalFile, selected: MaterialRegion, active: () => boolean = () => true,
): Promise<VerifiedMaterialSwatches> {
  if (!active()) throw Error("Malzeme denetimi durduruldu.");
  const before = await inspectPortraitSheetPng(once, selected.before.image);
  if (!active()) throw Error("Malzeme denetimi durduruldu.");
  const after = await inspectPortraitSheetPng(sonra, selected.after.image);
  const early = await materialPixels(before, active);
  const late = await materialPixels(after, active);
  const verified = measurePortraitMaterialSamples(early, late), expected = selected.samples;
  if (verified.above !== expected.above || verified.peak !== expected.peak || verified.meanMilli !== expected.meanMilli ||
      !equalRGB(verified.before, expected.before) || !equalRGB(verified.after, expected.after)) {
    throw Error("Malzeme PNG merkez ölçümleri onaylı raporla eşleşmiyor.");
  }
  return { before, after };
}
