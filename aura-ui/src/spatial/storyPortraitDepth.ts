import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { inspectPortraitSheetPng, SHEET_MANIFEST_LIMIT, SHEET_VIEWS,
  type CalibrationProof, type PortraitSheetEditionPair, type PortraitSheetView,
} from "./storyPortraitReviewSheets";

export const PORTRAIT_DEPTH_REPORT = "aura-portre-derinlik.json";
export const DEPTH_SIDE = 320;
export const DEPTH_PIXELS = DEPTH_SIDE ** 2;
const DATA_BYTES = DEPTH_PIXELS * 2;
const THRESHOLD = 3;
const LIMIT = 3200;
const NONE = -32768;
const OLD = -32767;
const NEW = 32767;
const shaPattern = /^[0-9a-f]{64}(?![\s\S])/u;
const countKeys = ["ortak", "sabit", "yaklasan", "uzaklasan", "yalniz_once", "yalniz_sonra"] as const;
const valueKeys = ["ortanca_q", "en_yakin_q", "en_uzak_q"] as const;

export const DEPTH_COLORS = {
  none: 0x131a23, before: 0xf9ca4f, after: 0xd290ee, stable: 0x728192,
  near: [0xf99574, 0xf46757, 0xdc3a43], far: [0x84ccd9, 0x41aecf, 0x1a79af],
} as const;
type DepthFile = Pick<File, "name" | "size" | "arrayBuffer">;
type DepthArtifact = Readonly<{fileName: string; bytes: number; sha256: string}>;
type CountKey = typeof countKeys[number] | typeof valueKeys[number];
type DepthCounts = Readonly<Record<CountKey, number>>;
export type PortraitDepthView = Readonly<{
  id: PortraitSheetView["id"];
  image: PortraitSheetView;
  data: DepthArtifact;
  counts: DepthCounts;
}>;
export type PortraitDepthReport = Readonly<{ views: readonly PortraitDepthView[] }>;
export type VerifiedPortraitDepth = Readonly<{ blob: Blob; sample: (x: number, y: number) => PortraitDepthSample }>;
export type PortraitDepthSample =
  | { kind: "none" | "before" | "after" }
  | { kind: "stable" | "near" | "far"; signedTenthsMm: number };

function object(value: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length ||
      !fields.every(key => Object.hasOwn(value, key))) throw Error(`${label}: beklenmeyen veya eksik alan var.`);
  return value as Record<string, unknown>;
}

function exactHash(value: unknown): string {
  if (typeof value !== "string" || !shaPattern.test(value)) throw Error("Derinlik için geçerli bir SHA-256 izi gerekli.");
  return value;
}

function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw Error("Derinlik raporunda izin verilen aralığın dışında sayı var.");
  }
  return value;
}

async function pinnedBytes(file: DepthFile, artifact: DepthArtifact): Promise<ArrayBuffer> {
  if (file.name !== artifact.fileName) throw Error(`Yalnız ${artifact.fileName} dosyasını seç.`);
  if (file.size !== artifact.bytes) throw Error("Derinlik dosyasının boyutu makbuzla eşleşmiyor.");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== artifact.bytes) throw Error("Derinlik dosyasının boyutu okunurken değişti.");
  if (!globalThis.crypto?.subtle) throw Error("Derinlik izini denetlemek için güvenli bir yerel AURA oturumu gerekli.");
  const seen = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), value =>
    value.toString(16).padStart(2, "0")).join("");
  if (seen !== artifact.sha256) throw Error("Derinlik dosyasının izi onaylı makbuzla eşleşmiyor.");
  return bytes;
}

function artifact(value: unknown, name: string, lower: number, upper: number): DepthArtifact {
  const row = object(value, ["dosya", "bayt", "sha256"], "Derinlik çıktı dosyası");
  if (row.dosya !== name) throw Error("Derinlik dosya adı bu açıya ait değil.");
  return { fileName: name, bytes: integer(row.bayt, lower, upper), sha256: exactHash(row.sha256) };
}

function counts(row: Record<string, unknown>): DepthCounts {
  const value = {
    ortak: integer(row.ortak, 500, DEPTH_PIXELS),
    sabit: integer(row.sabit, 0, DEPTH_PIXELS),
    yaklasan: integer(row.yaklasan, 0, DEPTH_PIXELS),
    uzaklasan: integer(row.uzaklasan, 0, DEPTH_PIXELS),
    yalniz_once: integer(row.yalniz_once, 0, DEPTH_PIXELS),
    yalniz_sonra: integer(row.yalniz_sonra, 0, DEPTH_PIXELS),
    ortanca_q: integer(row.ortanca_q, -LIMIT, LIMIT),
    en_yakin_q: integer(row.en_yakin_q, 0, LIMIT),
    en_uzak_q: integer(row.en_uzak_q, 0, LIMIT),
  };
  if (value.ortak !== value.sabit + value.yaklasan + value.uzaklasan ||
      value.ortak + value.yalniz_once + value.yalniz_sonra > DEPTH_PIXELS ||
      (value.yaklasan ? value.en_yakin_q < THRESHOLD : value.en_yakin_q !== 0) ||
      (value.uzaklasan ? value.en_uzak_q < THRESHOLD : value.en_uzak_q !== 0) ||
      value.ortanca_q > Math.max(value.en_yakin_q, value.sabit ? 2 : 0) ||
      value.ortanca_q < -Math.max(value.en_uzak_q, value.sabit ? 2 : 0)) {
    throw Error("Derinlik raporundaki sayım ve ölçüler birbiriyle uyuşmuyor.");
  }
  return value;
}

function equalCounts(a: DepthCounts, b: DepthCounts) {
  return [...countKeys, ...valueKeys].every(key => a[key] === b[key]);
}

export async function inspectPortraitDepthReport(
  file: DepthFile, expected: string, pair: PortraitSheetEditionPair, calibration: CalibrationProof,
): Promise<PortraitDepthReport> {
  const proof = { fileName: PORTRAIT_DEPTH_REPORT, bytes: integer(file.size, 1, SHEET_MANIFEST_LIMIT),
    sha256: exactHash(expected.trim()) };
  const raw = await pinnedBytes(file, proof);
  const doc = object(decodeBoundedLocalStoryObject(raw, SHEET_MANIFEST_LIMIT), [
    "surum", "profil", "cift_sha256", "karakter", "oyku_sha256", "once_glb_sha256", "sonra_glb_sha256",
    "genislik", "yukseklik", "birim", "esik_q", "gorunumler",
  ], "Yerel derinlik raporu");
  if (doc.surum !== 1 || doc.profil !== "ortak-kadraj-derinlik-1" || doc.genislik !== DEPTH_SIDE ||
      doc.yukseklik !== DEPTH_SIDE || doc.birim !== "0.1mm" || doc.esik_q !== THRESHOLD) {
    throw Error("Yerel portre derinlik raporunun biçimi desteklenmiyor.");
  }
  if (exactHash(doc.cift_sha256) !== calibration.manifestSha256 || doc.karakter !== pair.before.actor ||
      doc.karakter !== pair.after.actor || exactHash(doc.oyku_sha256) !== pair.before.storySha256 ||
      doc.oyku_sha256 !== pair.after.storySha256 || exactHash(doc.once_glb_sha256) !== pair.before.glbSha256 ||
      exactHash(doc.sonra_glb_sha256) !== pair.after.glbSha256) {
    throw Error("Derinlik raporu onaylı ortak kadraj ve iki üretimle eşleşmiyor.");
  }
  if (!Array.isArray(doc.gorunumler) || doc.gorunumler.length !== SHEET_VIEWS.length) {
    throw Error("Derinlik raporunda altı sabit görünüm olmalı.");
  }
  const views = doc.gorunumler.map((item, index) => {
    const row = object(item, ["kimlik", ...countKeys, ...valueKeys, "goruntu", "veri"], "Derinlik görünümü");
    const [id, , label] = SHEET_VIEWS[index];
    if (row.kimlik !== id) throw Error("Derinlik raporunda açı kimliği veya sırası değişmiş.");
    const stem = `${String(index + 1).padStart(2, "0")}-derinlik`;
    const image = artifact(row.goruntu, stem + ".png", 57, 800_000);
    const data = artifact(row.veri, stem + ".i16", DATA_BYTES, DATA_BYTES);
    return { id, image: { ...image, id, label: "Yüz derinliği · " + label, width: DEPTH_SIDE, height: DEPTH_SIDE },
      data, counts: counts(row) };
  });
  const first = views[0], form = views[5];
  if (!equalCounts(first.counts, form.counts) || first.data.sha256 !== form.data.sha256 ||
      first.image.sha256 !== form.image.sha256) throw Error("Yalnız ışığı değişen önden görünümün derinliği aynı olmalı.");
  return { views };
}

function classify(value: number): PortraitDepthSample {
  if (value === NONE) return { kind: "none" };
  if (value === OLD) return { kind: "before" };
  if (value === NEW) return { kind: "after" };
  if (Math.abs(value) > LIMIT) throw Error("Derinlik örneğinde geçersiz işaretli sayı var.");
  return { kind: value >= THRESHOLD ? "near" : value <= -THRESHOLD ? "far" : "stable", signedTenthsMm: value };
}

export function depthPixelColor(value: number): number {
  const { kind } = classify(value);
  if (kind !== "near" && kind !== "far") return DEPTH_COLORS[kind];
  const distance = Math.abs(value);
  return DEPTH_COLORS[kind][distance < 10 ? 0 : distance < 30 ? 1 : 2];
}

export function inspectPortraitDepthValues(data: ArrayBuffer, rgba?: Uint8ClampedArray) {
  if (data.byteLength !== DATA_BYTES || (rgba && rgba.length !== DEPTH_PIXELS * 4)) {
    throw Error("Derinlik tablosu ve PNG, 320 × 320 örnek içermeli.");
  }
  const grid = new DataView(data);
  const histogram = new Uint32Array(2 * LIMIT + 1);
  let ortak = 0, sabit = 0, yaklasan = 0, uzaklasan = 0, yalniz_once = 0, yalniz_sonra = 0;
  let en_yakin_q = 0, en_uzak_q = 0;
  for (let index = 0; index < DEPTH_PIXELS; index++) {
    const value = grid.getInt16(index * 2, true);
    const hit = classify(value);
    if (hit.kind === "before") yalniz_once++;
    else if (hit.kind === "after") yalniz_sonra++;
    else if (hit.kind !== "none") {
      ortak++;
      histogram[value + LIMIT]++;
      if (hit.kind === "stable") sabit++;
      else if (hit.kind === "near") { yaklasan++; en_yakin_q = Math.max(en_yakin_q, value); }
      else { uzaklasan++; en_uzak_q = Math.max(en_uzak_q, -value); }
    }
    if (rgba) {
      const o = 4 * index;
      if (rgba[o + 3] !== 255 || rgba[o] * 65536 + rgba[o + 1] * 256 + rgba[o + 2] !== depthPixelColor(value)) {
        throw Error("Derinlik PNG renkleri işaretli örnek tablosuyla eşleşmiyor.");
      }
    }
  }
  if (ortak < 500) throw Error("İki yüz arasında yeterli ortak derinlik örneği bulunamadı.");
  const middle = Math.floor((ortak - 1) / 2);
  let seen = 0, ortanca_q = 0;
  for (let i = 0; i < histogram.length; i++) {
    seen += histogram[i];
    if (seen > middle) { ortanca_q = i - LIMIT; break; }
  }
  return { ortak, sabit, yaklasan, uzaklasan, yalniz_once, yalniz_sonra, ortanca_q, en_yakin_q, en_uzak_q };
}

export async function inspectPortraitDepthFiles(
  png: DepthFile, binary: DepthFile, view: PortraitDepthView, active: () => boolean = () => true,
): Promise<VerifiedPortraitDepth> {
  const requireActive = () => { if (!active()) throw Error("Derinlik denetimi durduruldu."); };
  requireActive();
  const data = await pinnedBytes(binary, view.data);
  requireActive();
  if (!equalCounts(inspectPortraitDepthValues(data), view.counts)) {
    throw Error("Derinlik tablosunun piksel sayımı veya ölçüleri onaylı raporla eşleşmiyor.");
  }
  const blob = await inspectPortraitSheetPng(png, view.image);
  requireActive();
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") {
    throw Error("Bu yerel tarayıcı derinlik PNG piksellerini doğrulayamıyor.");
  }
  const image = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none", imageOrientation: "none" });
  try {
    requireActive();
    if (image.width !== DEPTH_SIDE || image.height !== DEPTH_SIDE) throw Error("Derinlik PNG çözünürlüğü yanlış.");
    const context = new OffscreenCanvas(DEPTH_SIDE, DEPTH_SIDE).getContext("2d", { willReadFrequently: true });
    if (!context) throw Error("Derinlik PNG pikselleri açılamadı.");
    context.drawImage(image, 0, 0);
    inspectPortraitDepthValues(data, context.getImageData(0, 0, DEPTH_SIDE, DEPTH_SIDE).data);
  } finally { image.close(); }
  const grid = new DataView(data);
  return { blob, sample: (x, y) => classify(grid.getInt16(2 * (
    integer(y, 0, DEPTH_SIDE - 1) * DEPTH_SIDE + integer(x, 0, DEPTH_SIDE - 1)
  ), true)) };
}

export const DEPTH_SELECTION_LIMIT = 24;
export type CheckedDepthPair =
  | { kind: "verified"; proof: VerifiedPortraitDepth }
  | { kind: "empty" | "incomplete" | "duplicate" | "invalid" };
export type PortraitDepthBatch = Readonly<{
  angles: ReadonlyMap<PortraitDepthView["id"], CheckedDepthPair>;
  ignored: number;
  selected: number;
}>;

/**
 * An angle is atomic: file names must match both exact receipt rows; duplicates and incomplete
 * pairs are never read. Keep at most six verified pairs and never create object URLs here.
 */
export async function inspectPortraitDepthBatch(
  files: readonly DepthFile[], report: PortraitDepthReport, active: () => boolean,
  verify = inspectPortraitDepthFiles,
): Promise<PortraitDepthBatch> {
  if (files.length > DEPTH_SELECTION_LIMIT) throw Error(`Bir seferde en fazla ${DEPTH_SELECTION_LIMIT} dosya seç.`);
  const allowed = new Set(report.views.flatMap(({ image, data }) => [image.fileName, data.fileName]));
  const chosen = new Map<string, DepthFile | null>();
  let ignored = 0;
  let selected = 0;
  for (const file of files) {
    if (!allowed.has(file.name)) { ignored++; continue; }
    selected++;
    chosen.set(file.name, chosen.has(file.name) ? null : file);
  }
  const angles = new Map<PortraitDepthView["id"], CheckedDepthPair>();
  for (const view of report.views) {
    if (!active()) break;
    const image = chosen.get(view.image.fileName), data = chosen.get(view.data.fileName);
    if (image === null || data === null) angles.set(view.id, { kind: "duplicate" });
    else if (!image && !data) angles.set(view.id, { kind: "empty" });
    else if (!image || !data) angles.set(view.id, { kind: "incomplete" });
    else {
      try {
        const proof = await verify(image, data, view, active);
        if (!active()) break;
        angles.set(view.id, { kind: "verified", proof });
      } catch {
        if (!active()) break;
        angles.set(view.id, { kind: "invalid" });
      }
    }
  }
  return { angles, selected, ignored };
}
