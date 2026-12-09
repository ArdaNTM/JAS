import { decodeBoundedLocalStoryObject, readCostumeStory, STORY_LIMIT } from "./storyCostumeDraft";

/** Closed format produced by the separately approved local Blender review CLI. */
export const SHEET_MANIFEST = "aura-portre-inceleme.json";
export const SHEET_PAIR_MANIFEST = "aura-portre-cifti.json";
export const SHEET_MANIFEST_LIMIT = 32_768;
export const SHEET_PNG_LIMIT = 8_000_000;
export const SHEET_VIEWS = [
  ["on", "01-on.png", "Önden · ten ve ışık"],
  ["sol-uc-ceyrek", "02-sol-uc-ceyrek.png", "Sol üç çeyrek"],
  ["sag-uc-ceyrek", "03-sag-uc-ceyrek.png", "Sağ üç çeyrek"],
  ["sol-profil", "04-sol-profil.png", "Sol profil"],
  ["sag-profil", "05-sag-profil.png", "Sağ profil"],
  ["on-bicim", "06-on-bicim.png", "Önden · biçim ışığı"],
] as const;
export type PortraitSheetViewId = typeof SHEET_VIEWS[number][0];
export type PortraitSheetFile = Readonly<{
  fileName: string; width: number; height: number; bytes: number; sha256: string;
}>;
export type PortraitSheetView = PortraitSheetFile & Readonly<{ id: PortraitSheetViewId; label: string }>;
export type ReadOnlyPortraitSheet = Readonly<{
  actor: string; manifestSha256: string; storySha256: string; assetManifestSha256: string; blendSha256: string; glbSha256: string;
  views: readonly PortraitSheetView[]; contact: PortraitSheetFile;
}>;
export type PortraitSheetEditionPair = Readonly<{
  before: ReadOnlyPortraitSheet; after: ReadOnlyPortraitSheet;
  angles: readonly Readonly<{ id: PortraitSheetViewId; label: string; before: PortraitSheetView; after: PortraitSheetView }>[];
}>;

export function comparePortraitSheetEditions(
  before: ReadOnlyPortraitSheet, after: ReadOnlyPortraitSheet,
): PortraitSheetEditionPair {
  if (before.actor !== after.actor || before.storySha256 !== after.storySha256) {
    throw Error("Önce ve sonra aynı seçili karaktere ve aynı öyküye ait olmalı.");
  }
  if (before.manifestSha256 === after.manifestSha256 ||
      before.assetManifestSha256 === after.assetManifestSha256 ||
      before.blendSha256 === after.blendSha256 || before.glbSha256 === after.glbSha256) {
    throw Error("Önce ve sonra için aynı üretimin kopyasını değil, iki ayrı portre üretimini seç.");
  }
  const angles = SHEET_VIEWS.map(([id, name, label], index) => {
    const original = before.views[index], next = after.views[index];
    if (!original || !next || original.id !== id || next.id !== id || original.fileName !== name
      || next.fileName !== name || original.width !== next.width || original.height !== next.height) {
      throw Error("İki teslimde aynı sabit açı, dosya adı ve çözünürlük bulunmalı.");
    }
    return { id, label, before: original, after: next };
  });
  return { before, after, angles };
}

type LocalFile = Pick<File, "name" | "size" | "arrayBuffer">;
const SHA = /^[a-f0-9]{64}(?![\s\S])/u;
const ID = /^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const imageKeys = ["dosya", "genislik", "yukseklik", "bayt", "sha256"] as const;

function exact(value: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length
    || !fields.every(field => Object.hasOwn(value, field))) {
    throw Error(`${label}: beklenmeyen veya eksik alan var.`);
  }
  return value as Record<string, unknown>;
}

function hash(value: unknown) {
  if (typeof value !== "string" || !SHA.test(value)) throw Error("Portre tesliminde geçersiz bir dosya izi var.");
  return value;
}

function safeSize(value: unknown, max: number, min = 1): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

async function digest(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) throw Error("Dosya izi için güvenli bir yerel AURA oturumu gerekli.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    value => value.toString(16).padStart(2, "0")).join("");
}

async function readFile(file: LocalFile, expected: string, maximum: number, exactLength?: number) {
  if (file.name !== expected) throw Error(`Yalnız ${expected} dosyasını seç.`);
  if (!safeSize(file.size, maximum) || (exactLength !== undefined && file.size !== exactLength)) {
    throw Error("Seçilen dosyanın boyutu makbuzla eşleşmiyor veya yerel sınırı aşıyor.");
  }
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw Error("Dosya okunurken boyutu değişti.");
  return bytes;
}

function checkedImage(row: Record<string, unknown>, fileName: string, width: number, height: number): PortraitSheetFile {
  if (row.dosya !== fileName || row.genislik !== width || row.yukseklik !== height
    || !safeSize(row.bayt, SHEET_PNG_LIMIT, 57)) {
    throw Error("Kare adı, boyutu veya çözünürlüğü Portre Atölyesi biçimine uymuyor.");
  }
  return { fileName, width, height, bytes: row.bayt, sha256: hash(row.sha256) };
}

/** Approval requires the separately saved digest and the actual chosen local story. */
export async function inspectPortraitSheet(
  manifest: LocalFile, expectedSha256: string, source: ArrayBuffer, actor: string,
): Promise<ReadOnlyPortraitSheet> {
  const approved = expectedSha256.trim();
  if (!SHA.test(approved)) throw Error("Yerel üretimden not aldığın 64 karakterlik teslim izini gir.");
  if (!ID.test(actor) || !safeSize(source.byteLength, STORY_LIMIT)
    || !readCostumeStory(source).cast.some(person => person.id === actor)) {
    throw Error("Önce bu öyküye ait bir karakter seç.");
  }
  const bytes = await readFile(manifest, SHEET_MANIFEST, SHEET_MANIFEST_LIMIT);
  const [manifestSha256, storySha256] = await Promise.all([digest(bytes), digest(source)]);
  if (manifestSha256 !== approved) throw Error("Seçilen portre makbuzu not aldığın teslim iziyle eşleşmiyor.");
  const root = exact(decodeBoundedLocalStoryObject(bytes, SHEET_MANIFEST_LIMIT),
    ["surum", "profil", "kaynak", "kareler", "levha", "indeks"], "Portre teslimi");
  if (root.surum !== 1 || root.profil !== "yerel-portre-kareleri-1") {
    throw Error("Portre makbuzu biçimi desteklenmiyor.");
  }
  const origin = exact(root.kaynak, ["bildirim_sha256", "oyku_sha256", "karakter", "blend_sha256", "glb_sha256"], "Üretim kaynağı");
  if (hash(origin.oyku_sha256) !== storySha256 || origin.karakter !== actor) {
    throw Error("Portre makbuzu seçili öykü ve karakterle eşleşmiyor.");
  }
  const assetManifestSha256 = hash(origin.bildirim_sha256), blendSha256 = hash(origin.blend_sha256), glbSha256 = hash(origin.glb_sha256);
  if (!Array.isArray(root.kareler) || root.kareler.length !== SHEET_VIEWS.length) {
    throw Error("Altı sabit portre karesinin tamamı gerekli.");
  }
  const rows = root.kareler;
  const views = SHEET_VIEWS.map(([id, name, label], index) => {
    const row = exact(rows[index], ["kimlik", ...imageKeys], "Portre karesi");
    if (row.kimlik !== id) throw Error("Portre karelerinin kimliği veya sırası değişmiş.");
    return { ...checkedImage(row, name, 320, 320), id, label };
  });
  const contact = checkedImage(exact(root.levha, imageKeys, "Portre levhası"), "portre-levhasi.png", 1008, 676);
  const index = exact(root.indeks, ["dosya", "bayt", "sha256"], "Yerel dizin");
  if (index.dosya !== "portre-inceleme.html" || !safeSize(index.bayt, SHEET_MANIFEST_LIMIT)) {
    throw Error("Yerel dizin kaydı Portre Atölyesi biçimine uymuyor.");
  }
  hash(index.sha256); // The HTML file is never accepted, read, or displayed by the browser.
  return { actor, manifestSha256, storySha256, assetManifestSha256, blendSha256, glbSha256, views, contact };
}

export type CalibrationProof = Readonly<{
  manifestSha256: string;
  targetUm: readonly [number,number,number];
  frontAxesQ: readonly [readonly [number,number,number],readonly [number,number,number]];
}>;

// Quantized native metadata is only checked for closed shape, integer bounds,
// order and exact approval binding. The browser does not reconstruct cameras,
// calculate geometry or claim it independently verified the Blender render.
const MAX_CALIBRATION_TARGET_UM = 3_000_000;
const MAX_CALIBRATION_LAMP_UM = 5_000_000;
const MAX_CALIBRATION_MATRIX_Q = 6_000_000;
const MAX_CALIBRATION_LIGHT_Q = 300_000_000;

function vector(value: unknown, length: number, ceiling: number, label: string) {
  if (!Array.isArray(value) || value.length !== length ||
    value.some(cell => typeof cell !== "number" || !Number.isSafeInteger(cell) || Math.abs(cell)>ceiling)) {
    throw Error(`${label}: ölçü tam sayı sınırına veya beklenen boyuta uymuyor.`);
  }
  return value as number[];
}

function boundPositive(value: unknown, ceiling: number, label: string, minimum=1) {
  if (!safeSize(value,ceiling,minimum)) throw Error(`${label}: değer pozitif tam sayı sınırında olmalı.`);
}

function verifyCalibrationEdition(value: unknown, reference: ReadOnlyPortraitSheet, label: string) {
  const part=exact(value,["makbuz_sha256","bildirim_sha256","glb_sha256"],`${label} kadraj kaynağı`);
  if (hash(part.makbuz_sha256)!==reference.manifestSha256 ||
      hash(part.bildirim_sha256)!==reference.assetManifestSha256 ||
      hash(part.glb_sha256)!==reference.glbSha256) {
    throw Error(`${label} kadraj kaynağı seçilen ve ayrı doğrulanan teslimle eşleşmiyor.`);
  }
}

function inspectCalibrationProfile(value: unknown) {
  const frame=exact(value,["hedef_um","olcek_um","kameralar"],"Ortak kadraj");
  const target=vector(frame.hedef_um,3,MAX_CALIBRATION_TARGET_UM,"Kadraj hedefi");
  if (Math.abs(target[0])>=170_000 || target[2]<=630_000 || target[2]>=2_490_000) {
    throw Error("Kadraj hedefi yerel portre sınırının dışında.");
  }
  boundPositive(frame.olcek_um,990_000,"Kadraj ölçeği",140_000);
  if (!Array.isArray(frame.kameralar) || frame.kameralar.length!==SHEET_VIEWS.length) {
    throw Error("Ortak kadrajda altı sabit kamera kaydı olmalı.");
  }
  let frontAxesQ: CalibrationProof["frontAxesQ"] | null = null;
  for(const [index,entry] of frame.kameralar.entries()) {
    const camera=exact(entry,["kimlik","matris_q","isiklar"],"Kadraj kamerası");
    if (camera.kimlik!==SHEET_VIEWS[index][0]) throw Error("Kadraj kamera kimliği veya sırası değişmiş.");
    const matrix=vector(camera.matris_q,16,MAX_CALIBRATION_MATRIX_Q,"Kamera matrisi");
    if (matrix[12]!==0 || matrix[13]!==0 || matrix[14]!==0 || matrix[15]!==1_000_000) {
      throw Error("Kamera matrisi sabit dönüşüm biçimine uymuyor.");
    }
    if (index===0) frontAxesQ=[[matrix[0],matrix[4],matrix[8]],[matrix[1],matrix[5],matrix[9]]];
    if (!Array.isArray(camera.isiklar) || camera.isiklar.length!==3) {
      throw Error("Her kadraj kamerasında üç ışık kaydı olmalı.");
    }
    for(const entry of camera.isiklar) {
      const light=exact(entry,["konum_um","guc_q","boyut_um"],"Kadraj ışığı");
      vector(light.konum_um,3,MAX_CALIBRATION_LAMP_UM,"Işık konumu");
      boundPositive(light.guc_q,MAX_CALIBRATION_LIGHT_Q,"Işık gücü");
      boundPositive(light.boyut_um,2_000_000,"Işık boyutu");
    }
  }
  if (!frontAxesQ) throw Error("Onaylı ön kamera bulunamadı.");
  return { targetUm:[target[0],target[1],target[2]] as const, frontAxesQ };
}

export async function inspectPortraitSharedCalibration(
  manifest: LocalFile, expectedSha256: string, pair: PortraitSheetEditionPair,
): Promise<CalibrationProof> {
  const approved=expectedSha256.trim();
  if (!SHA.test(approved)) throw Error("Yerel ortak kadraj aracından not aldığın 64 karakterlik izi gir.");
  const bytes=await readFile(manifest,SHEET_PAIR_MANIFEST,SHEET_MANIFEST_LIMIT);
  const manifestSha256=await digest(bytes);
  if (manifestSha256!==approved) throw Error("Seçilen ortak kadraj makbuzu not aldığın izle eşleşmiyor.");
  const record=exact(decodeBoundedLocalStoryObject(bytes,SHEET_MANIFEST_LIMIT),
    ["surum","profil","karakter","oyku_sha256","once","sonra","kadraj"],"Ortak kadraj makbuzu");
  if (record.surum!==1 || record.profil!=="ortak-kadraj-portre-1") {
    throw Error("Ortak kadraj makbuzu biçimi desteklenmiyor.");
  }
  if (record.karakter!==pair.before.actor || hash(record.oyku_sha256)!==pair.before.storySha256 ||
      record.karakter!==pair.after.actor || record.oyku_sha256!==pair.after.storySha256) {
    throw Error("Ortak kadraj makbuzu iki seçili teslimdeki öykü ve karakterle eşleşmiyor.");
  }
  verifyCalibrationEdition(record.once,pair.before,"Önce");
  verifyCalibrationEdition(record.sonra,pair.after,"Sonra");
  return { manifestSha256, ...inspectCalibrationProfile(record.kadraj) };
}

/** Inspect a bounded still PNG container; the browser decodes pixels only after hash approval. */
function inspectPng(bytes: ArrayBuffer, width: number, height: number) {
  const raw = new Uint8Array(bytes), view = new DataView(bytes);
  const invalid = () => Error("Dosya makbuzdaki çözünürlükte geçerli bir durağan PNG değil.");
  if (raw.length < 57 || !signature.every((value, i) => value === raw[i])) throw invalid();
  let at = 8, chunks = 0, image = false, closedImage = false;
  while (at + 12 <= raw.length && ++chunks <= 2048) {
    const length = view.getUint32(at);
    const kind = String.fromCharCode(raw[at+4], raw[at+5], raw[at+6], raw[at+7]);
    const next = at + length + 12;
    if (next > raw.length || !/^[A-Za-z]{4}$/u.test(kind)) throw invalid();
    if (chunks === 1) {
      // Only production RGB(A) 8-bit, closed stills; no interlaced or animated input.
      if (kind !== "IHDR" || length !== 13 || view.getUint32(at+8) !== width
        || view.getUint32(at+12) !== height || raw[at+16] !== 8 || ![2,6].includes(raw[at+17])
        || raw[at+18] || raw[at+19] || raw[at+20]) throw invalid();
    } else if (kind === "IDAT") {
      if (closedImage) throw invalid();
      image = true;
    } else if (kind === "IEND") {
      if (length || !image || next !== raw.length) throw invalid();
      return;
    } else {
      if (kind === "IHDR" || ["acTL","fcTL","fdAT"].includes(kind)
        || (kind[0] === kind[0].toUpperCase() && kind !== "PLTE")) throw invalid();
      if (image) closedImage = true;
    }
    at = next;
  }
  throw invalid();
}

export async function inspectPortraitSheetPng(file: LocalFile, approved: PortraitSheetFile): Promise<Blob> {
  const bytes = await readFile(file, approved.fileName, SHEET_PNG_LIMIT, approved.bytes);
  inspectPng(bytes, approved.width, approved.height);
  if (await digest(bytes) !== approved.sha256) throw Error("PNG dosyasının izi onaylı kareyle eşleşmiyor.");
  return new Blob([bytes], { type: "image/png" });
}
