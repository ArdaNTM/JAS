import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import {
  inspectPortraitSheetPng, SHEET_MANIFEST_LIMIT, SHEET_VIEWS,
  type CalibrationProof, type PortraitSheetEditionPair, type PortraitSheetView,
} from "./storyPortraitReviewSheets";

export const PORTRAIT_SILHOUETTE_MANIFEST = "aura-portre-siluet.json";
export const SILHOUETTE_SIDE_LENGTH = 320;
const PIXEL_COUNT = SILHOUETTE_SIDE_LENGTH ** 2;
const OVERLAY_BYTES_LIMIT = 800_000;
const HEX = /^[0-9a-f]{64}(?![\s\S])/u;

export type PortraitSilhouettePart = "bas" | "yuz";
export type PortraitSilhouetteBox = Readonly<[number,number,number,number]>;
export type PortraitSilhouetteCount = Readonly<{
  shared: number; added: number; removed: number;
  before: PortraitSilhouetteBox; after: PortraitSilhouetteBox;
}>;
export type PortraitSilhouetteRegion = PortraitSilhouetteCount & Readonly<{ artifact: PortraitSheetView }>;
export type PortraitSilhouetteReport = Readonly<{
  views: readonly Readonly<{ id: PortraitSheetView["id"]; bas: PortraitSilhouetteRegion; yuz: PortraitSilhouetteRegion }>[];
}>;
type LocalFile = Pick<File,"name"|"size"|"arrayBuffer">;

// Native masks encode a fixed palette in opaque RGB, never transparency or a rendered material.
export const SILHOUETTE_LEGEND = [
  ["shared","Ortak","#7f8c9f"],["added","Sonra eklenen","#3ee0c7"],["removed","Sonra eksilen","#ffab38"],
] as const;
const background = 0x131a23;
const common = 0x7f8c9f;
const addedColor = 0x3ee0c7;
const removedColor = 0xffab38;

function exact(value: unknown, fields: readonly string[], label: string): Record<string,unknown> {
  if (!value || typeof value!=="object" || Array.isArray(value) || Object.keys(value).length!==fields.length ||
    !fields.every(field=>Object.hasOwn(value,field))) throw Error(`${label}: beklenmeyen veya eksik alan var.`);
  return value as Record<string,unknown>;
}

function sha(value: unknown) {
  if (typeof value!=="string" || !HEX.test(value)) throw Error("Silüet raporunda geçersiz bir dosya izi var.");
  return value;
}

function integer(value: unknown, maximum: number, label: string, minimum=0) {
  if (typeof value!=="number" || !Number.isSafeInteger(value) || value<minimum || value>maximum) {
    throw Error(`${label}: değer rapor sınırları içinde tam sayı olmalı.`);
  }
  return value;
}

function box(value: unknown, label: string): PortraitSilhouetteBox {
  if (!Array.isArray(value) || value.length!==4) throw Error(`${label}: dört piksel sınırı gerekli.`);
  const [x0,y0,x1,y1]=value.map(item=>integer(item,SILHOUETTE_SIDE_LENGTH-1,label));
  if (x1<x0 || y1<y0) throw Error(`${label}: piksel sınırının köşeleri ters.`);
  return [x0,y0,x1,y1];
}

function area([x0,y0,x1,y1]: PortraitSilhouetteBox) {
  return (x1-x0+1)*(y1-y0+1);
}

function region(
  value: unknown, index: number, part: PortraitSilhouettePart,
): PortraitSilhouetteRegion {
  const [id,,angle]=SHEET_VIEWS[index];
  const label=part==="bas" ? "Baş silüeti" : "Yüz ağı silüeti";
  const entry=exact(value,["ortak","eklenen","cikarilan","once_kutu","sonra_kutu","dosya","bayt","sha256"],label);
  const shared=integer(entry.ortak,PIXEL_COUNT,label);
  const added=integer(entry.eklenen,PIXEL_COUNT,label);
  const removed=integer(entry.cikarilan,PIXEL_COUNT,label);
  const before=box(entry.once_kutu,"Önce sınırı");
  const after=box(entry.sonra_kutu,"Sonra sınırı");
  if (shared+added+removed>PIXEL_COUNT || shared+removed<1 || shared+added<1 ||
      shared+removed>area(before) || shared+added>area(after)) {
    throw Error(`${label}: piksel sayıları ile sınır kutuları uyumsuz.`);
  }
  const fileName=`${String(index+1).padStart(2,"0")}-${part}.png`;
  if (entry.dosya!==fileName) throw Error(`${label}: görüntü adı bu açıya ait değil.`);
  const artifact={
    id,label:`${label} · ${angle}`,fileName,width:SILHOUETTE_SIDE_LENGTH,height:SILHOUETTE_SIDE_LENGTH,
    bytes:integer(entry.bayt,OVERLAY_BYTES_LIMIT,"Silüet PNG boyutu",57),sha256:sha(entry.sha256),
  };
  return { shared,added,removed,before,after,artifact };
}

function equalBox(left: PortraitSilhouetteBox,right: PortraitSilhouetteBox) {
  return left.every((part,index)=>part===right[index]);
}

function equalCount(left: PortraitSilhouetteCount,right: PortraitSilhouetteCount) {
  return left.shared===right.shared && left.added===right.added && left.removed===right.removed &&
    equalBox(left.before,right.before) && equalBox(left.after,right.after);
}

export async function inspectPortraitSilhouetteReport(
  file: LocalFile, expectedSha256: string, pair: PortraitSheetEditionPair, calibration: CalibrationProof,
): Promise<PortraitSilhouetteReport> {
  const expected=expectedSha256.trim();
  if (!HEX.test(expected)) throw Error("Yerel silüet aracının verdiği 64 karakterlik rapor izini gir.");
  if (file.name!==PORTRAIT_SILHOUETTE_MANIFEST) throw Error(`Yalnız ${PORTRAIT_SILHOUETTE_MANIFEST} dosyasını seç.`);
  integer(file.size,SHEET_MANIFEST_LIMIT,"Silüet raporu boyutu",1);
  const buffer=await file.arrayBuffer();
  if (buffer.byteLength!==file.size) throw Error("Silüet raporunun boyutu okunurken değişti.");
  if (!globalThis.crypto?.subtle) throw Error("Silüet izini denetlemek için güvenli bir yerel AURA oturumu gerekli.");
  const output=await crypto.subtle.digest("SHA-256",buffer);
  const seen=Array.from(new Uint8Array(output),value=>value.toString(16).padStart(2,"0")).join("");
  if (seen!==expected) throw Error("Seçilen silüet raporu not aldığın izle eşleşmiyor.");

  const content=exact(decodeBoundedLocalStoryObject(buffer,SHEET_MANIFEST_LIMIT),[
    "surum","profil","cift_sha256","karakter","oyku_sha256","once_glb_sha256","sonra_glb_sha256","genislik","yukseklik","gorunumler",
  ],"Yerel silüet raporu");
  if (content.surum!==1 || content.profil!=="ortak-kadraj-siluet-1" ||
      content.genislik!==SILHOUETTE_SIDE_LENGTH || content.yukseklik!==SILHOUETTE_SIDE_LENGTH) {
    throw Error("Yerel silüet raporu biçimi desteklenmiyor.");
  }
  if (sha(content.cift_sha256)!==calibration.manifestSha256 || content.karakter!==pair.before.actor ||
      content.karakter!==pair.after.actor || sha(content.oyku_sha256)!==pair.before.storySha256 ||
      content.oyku_sha256!==pair.after.storySha256 || sha(content.once_glb_sha256)!==pair.before.glbSha256 ||
      sha(content.sonra_glb_sha256)!==pair.after.glbSha256) {
    throw Error("Silüet raporu onaylı ortak kadraj ve iki üretimle eşleşmiyor.");
  }
  if (!Array.isArray(content.gorunumler) || content.gorunumler.length!==SHEET_VIEWS.length) {
    throw Error("Silüet raporunda altı sabit görünüm olmalı.");
  }
  const views=content.gorunumler.map((item,index)=>{
    const row=exact(item,["kimlik","bas","yuz"],"Silüet görünümü");
    const [id]=SHEET_VIEWS[index];
    if (row.kimlik!==id) throw Error("Silüet raporunda açı kimliği veya sırası değişmiş.");
    const bas=region(row.bas,index,"bas"), yuz=region(row.yuz,index,"yuz");
    if (yuz.shared+yuz.removed>bas.shared+bas.removed || yuz.shared+yuz.added>bas.shared+bas.added) {
      throw Error("Yüz ağı piksel sayısı baş silüeti alanını aşamaz.");
    }
    return { id,bas,yuz };
  });
  const first=views[0], form=views[5];
  for (const part of ["bas","yuz"] as const) {
    if (!equalCount(first[part],form[part]) || first[part].artifact.sha256!==form[part].artifact.sha256) {
      throw Error("Aynı önden görünümün yalnız ışığı değişirken silüet değişemez.");
    }
  }
  return { views };
}

/** Recount exact stored mask pixels, not projected triangles or materials. */
export function measurePortraitSilhouetteMask(pixels: Uint8ClampedArray): PortraitSilhouetteCount {
  if (pixels.length!==PIXEL_COUNT*4) throw Error("Silüet PNG piksel alanı doğru boyutta değil.");
  let shared=0,added=0,removed=0;
  const before:[number,number,number,number]=[SILHOUETTE_SIDE_LENGTH,SILHOUETTE_SIDE_LENGTH,-1,-1];
  const after:[number,number,number,number]=[SILHOUETTE_SIDE_LENGTH,SILHOUETTE_SIDE_LENGTH,-1,-1];
  function include(bounds: typeof before,x: number,y: number) {
    bounds[0]=Math.min(bounds[0],x);
    bounds[1]=Math.min(bounds[1],y);
    bounds[2]=Math.max(bounds[2],x);
    bounds[3]=Math.max(bounds[3],y);
  }
  for(let i=0;i<PIXEL_COUNT;i++) {
    const index=i*4;
    const paint=pixels[index]*65536+pixels[index+1]*256+pixels[index+2];
    if (pixels[index+3]!==255) throw Error("Silüet PNG’nin bütün pikselleri opak olmalı.");
    if (paint===background) continue;
    const x=i%SILHOUETTE_SIDE_LENGTH,y=Math.floor(i/SILHOUETTE_SIDE_LENGTH);
    if (paint===common) {
      shared++; include(before,x,y); include(after,x,y);
    } else if (paint===addedColor) {
      added++; include(after,x,y);
    } else if (paint===removedColor) {
      removed++; include(before,x,y);
    } else throw Error("Silüet PNG’de desteklenmeyen bir piksel rengi var.");
  }
  if (shared+removed<1 || shared+added<1) throw Error("Silüet PNG’de iki üretim de görünür olmalı.");
  return { shared,added,removed,before,after };
}

export async function inspectPortraitSilhouettePng(file: LocalFile, region: PortraitSilhouetteRegion) {
  const blob=await inspectPortraitSheetPng(file,region.artifact);
  if (typeof createImageBitmap!=="function" || typeof OffscreenCanvas!=="function") {
    throw Error("Bu yerel tarayıcı silüet piksellerini doğrulayamıyor.");
  }
  const image=await createImageBitmap(blob,{ colorSpaceConversion:"none",premultiplyAlpha:"none",imageOrientation:"none" });
  try {
    if (image.width!==SILHOUETTE_SIDE_LENGTH || image.height!==SILHOUETTE_SIDE_LENGTH) {
      throw Error("Silüet PNG gerçek çözünürlüğü makbuzla eşleşmiyor.");
    }
    const canvas=new OffscreenCanvas(image.width,image.height);
    const context=canvas.getContext("2d",{willReadFrequently:true});
    if (!context) throw Error("Silüet pikselleri açılamadı.");
    context.drawImage(image,0,0);
    const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
    if (!equalCount(measurePortraitSilhouetteMask(pixels),region)) {
      throw Error("Silüet PNG piksel sayıları veya sınır kutuları onaylı raporla eşleşmiyor.");
    }
  } finally { image.close(); }
  return blob;
}

export const PORTRAIT_MASK_SELECTION_LIMIT = 24;
export type CheckedPortraitMask =
  | { kind: "verified"; blob: Blob }
  | { kind: "duplicate" | "invalid" };
export type PortraitMaskBatch = Readonly<{
  masks: ReadonlyMap<string, CheckedPortraitMask>;
  skipped: number;
}>;

/** Check only exact report-listed names, once each, in report order. */
export async function inspectPortraitMaskBatch(
  files: readonly LocalFile[],
  report: PortraitSilhouetteReport,
  active: () => boolean = () => true,
  verify: (file: LocalFile, region: PortraitSilhouetteRegion) => Promise<Blob> = inspectPortraitSilhouettePng,
): Promise<PortraitMaskBatch> {
  if (files.length > PORTRAIT_MASK_SELECTION_LIMIT) {
    throw Error(`Bir seferde en fazla ${PORTRAIT_MASK_SELECTION_LIMIT} dosya seç.`);
  }
  const slots = report.views.flatMap(({ bas, yuz }) => [bas, yuz]);
  const names = new Set(slots.map(slot => slot.artifact.fileName));
  const selected = new Map<string, LocalFile | null>();
  let skipped = 0;
  for (const file of files) {
    if (!names.has(file.name)) {
      skipped++;
    } else {
      selected.set(file.name, selected.has(file.name) ? null : file);
    }
  }
  const masks = new Map<string, CheckedPortraitMask>();
  for (const region of slots) {
    if (!active()) break;
    const name = region.artifact.fileName;
    const file = selected.get(name);
    if (file === undefined) continue;
    if (file === null) {
      masks.set(name, { kind: "duplicate" });
      continue;
    }
    try {
      masks.set(name, { kind: "verified", blob: await verify(file, region) });
    } catch {
      masks.set(name, { kind: "invalid" });
    }
  }
  return { masks, skipped };
}
