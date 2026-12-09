import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { inspectPortraitSheetPng, type CalibrationProof, type PortraitSheetEditionPair,
  type PortraitSheetFile } from "./storyPortraitReviewSheets";

export const MOUTH_REPORT_NAME = "aura-portre-agiz.json";
export const MOUTH_WIDTH = 224;
export const MOUTH_HEIGHT = 172;
export const MOUTH_POSES = [
  ["dinlen", "Nötr"], ["a", "A · Açık"], ["e", "E · Geniş"], ["m", "M · Dudak kapanışı"],
] as const;
export const MOUTH_PARTS = [
  ["lip-upper", "Üst dudak"], ["lip-lower", "Alt dudak"], ["lip-seam", "Ağız içi yüzeyi"],
] as const;
const THRESHOLD = 3, MAX_AXIS = 500, MAX_DISTANCE = 866;
const MIN_POINTS = 40, MAX_POINTS = 6000, RECORD = 6;
const MAX_MANIFEST = 25_000, MAX_PNG = 175_000;
const SHA = /^[a-f0-9]{64}(?![\s\S])/u;

type MouthPoseId = typeof MOUTH_POSES[number][0];
export type MouthPartId = typeof MOUTH_PARTS[number][0];
type MouthSide = "once" | "sonra";
type XYZ = readonly [number,number,number];
type LocalFile = Pick<File,"name"|"size"|"arrayBuffer">;
type FileProof = Readonly<{ fileName: string; bytes: number; sha256: string }>;
type MouthMeasures = Readonly<{ points: number; moved: number; median: number; peak: number; low: XYZ; high: XYZ }>;
export type MouthPart = Readonly<{ id: MouthPartId; label: string; data: FileProof; measures: MouthMeasures }>;
type MouthEdition = Readonly<{ image: PortraitSheetFile; parts: readonly MouthPart[] }>;
export type MouthPose = Readonly<{ id: MouthPoseId; label: string; before: MouthEdition; after: MouthEdition }>;
export type PortraitMouthProof = Readonly<{
  manifestSha256: string;
  poses: readonly MouthPose[];
  cropTarget: XYZ;
  boxes: readonly [readonly [XYZ,XYZ],readonly [XYZ,XYZ]];
  scale: number;
}>;
export type MouthImagePair = Readonly<{ before: Blob; after: Blob }>;

function object(value: unknown, fields: readonly string[], label: string): Record<string,unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length ||
      !fields.every(key => Object.hasOwn(value,key))) throw Error(`${label}: beklenmeyen veya eksik alan var.`);
  return value as Record<string,unknown>;
}

function sha(value: unknown) {
  if (typeof value !== "string" || !SHA.test(value)) throw Error("Ağız biçimi için geçerli bir SHA-256 izi gerekli.");
  return value;
}

function integer(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw Error("Ağız raporunda izin verilen aralığın dışında sayı var.");
  }
  return value;
}

function xyz(value: unknown, limit: number): XYZ {
  if (!Array.isArray(value) || value.length !== 3) throw Error("Ağız raporunda üç eksen değeri gerekli.");
  return [integer(value[0],-limit,limit),integer(value[1],-limit,limit),integer(value[2],-limit,limit)];
}

function roundEven(value: number) {
  const lower = Math.floor(value), fraction = value - lower;
  return lower + Number(fraction > .5 || fraction === .5 && lower % 2 !== 0);
}

function checkBounds([x,y,z]: XYZ, min: XYZ, max: XYZ) {
  return [x,y,z].every((value,index) => min[index] <= value && value <= max[index]);
}

function readCrop(value: unknown, base: XYZ) {
  const crop = object(value,["kutular_um","hedef_um","olcek_um"],"Ortak ağız yakın planı");
  const boxes = crop.kutular_um;
  if (!Array.isArray(boxes) || boxes.length !== 2) throw Error("Her üretim için bir yakın plan kutusu gerekli.");
  const [before,after] = boxes.map(box => {
    if (!Array.isArray(box) || box.length !== 2) throw Error("Yakın plan kutusu iki üç boyutlu köşe içermeli.");
    const low = xyz(box[0],3_000_000), high = xyz(box[1],3_000_000);
    if (low.some((value,index) => value >= high[index])) throw Error("Yakın plan kutusunun köşeleri geçersiz.");
    return { low, high };
  });
  const lower = before.low.map((value,index)=>Math.min(value,after.low[index]));
  const upper = before.high.map((value,index)=>Math.max(value,after.high[index]));
  const dimension = (index: number) => upper[index]-lower[index];
  const span: XYZ = [dimension(0),dimension(1),dimension(2)];
  const target = xyz(crop.hedef_um,3_000_000);
  const offset: XYZ = [target[0]-base[0],target[1]-base[1],target[2]-base[2]];
  const scale = integer(crop.olcek_um,1,1_000_000);
  if (!checkBounds(span,[30_000,3_000,11_000],[170_000,90_000,95_000]) ||
      !checkBounds(offset,[-45_000,-240_000,-210_000],[45_000,240_000,210_000]) ||
      target.some((value,index)=>value!==roundEven((lower[index]+upper[index])/2)) ||
      scale!==roundEven(Math.max(span[0]*1.55,(span[2]+.05*span[1])*1.8)+10_000)) {
    throw Error("Ağız yakın planı onaylı ortak baş bölgesi ve kutularla eşleşmiyor.");
  }
  return { cropTarget:target, scale, boxes:[[before.low,before.high],[after.low,after.high]] as const };
}

function asset(value: unknown, fileName: string, lower: number, upper: number): FileProof {
  const row = object(value,["dosya","bayt","sha256"],"Ağız inceleme dosyası");
  if (row.dosya !== fileName) throw Error("Ağız inceleme dosya adı bu biçime veya sürüme ait değil.");
  return { fileName, bytes: integer(row.bayt,lower,upper), sha256: sha(row.sha256) };
}

function readPart(value: unknown, side: MouthSide, pose: MouthPoseId, id: MouthPartId, label: string): MouthPart {
  const row = object(value,["vektor","nokta","hareketli","ortanca_q","tepe_q","en_az_q","en_cok_q"],"Yerel ağız hareketi");
  const points = integer(row.nokta,MIN_POINTS,MAX_POINTS);
  const moved = integer(row.hareketli,0,points);
  const median = integer(row.ortanca_q,0,MAX_DISTANCE), peak = integer(row.tepe_q,median,MAX_DISTANCE);
  const low = xyz(row.en_az_q,MAX_AXIS), high = xyz(row.en_cok_q,MAX_AXIS);
  if (low.some((value,i)=>value>high[i] || Math.max(Math.abs(value),Math.abs(high[i]))>peak) ||
      (moved>0)!==(peak>=THRESHOLD) || (median>=THRESHOLD)!==(points-moved<=Math.floor((points-1)/2))) {
    throw Error("Ağız raporundaki ölçüm sayıları ve eksen aralıkları birbiriyle uyuşmuyor.");
  }
  const bytes = points * RECORD;
  return { id,label,data:asset(row.vektor,`${side}-${pose}-${id}.i16`,bytes,bytes),
    measures:{points,moved,median,peak,low,high} };
}

function readEdition(value: unknown, side: MouthSide, pose: MouthPoseId): MouthEdition {
  const row = object(value,["kare","aglar"],"Ağız biçimi kaydı");
  const image = asset(row.kare,`${side}-${pose}.png`,57,MAX_PNG);
  const parts = object(row.aglar,pose==="dinlen"?[]:MOUTH_PARTS.map(([id])=>id),"Ağız ağları");
  return { image:{...image,width:MOUTH_WIDTH,height:MOUTH_HEIGHT},
    parts:pose==="dinlen"?[]:MOUTH_PARTS.map(([id,label])=>readPart(parts[id],side,pose,id,label)) };
}

async function pinnedBytes(file: LocalFile, proof: FileProof) {
  if (file.name !== proof.fileName) throw Error(`Yalnız ${proof.fileName} dosyasını seç.`);
  if (file.size !== proof.bytes) throw Error("Ağız inceleme dosyasının boyutu raporla eşleşmiyor.");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== proof.bytes) throw Error("Ağız dosyasının boyutu okunurken değişti.");
  if (!globalThis.crypto?.subtle) throw Error("Ağız izini denetlemek için güvenli bir yerel AURA oturumu gerekli.");
  const seen = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)), v=>v.toString(16).padStart(2,"0")).join("");
  if (seen !== proof.sha256) throw Error("Ağız inceleme dosyasının izi kayıtlı onayla eşleşmiyor.");
  return bytes;
}

export async function inspectPortraitMouthProof(
  file: LocalFile, expected: string, pair: PortraitSheetEditionPair, calibration: CalibrationProof,
): Promise<PortraitMouthProof> {
  const manifestSha256=sha(expected.trim());
  const bytes = await pinnedBytes(file,{fileName:MOUTH_REPORT_NAME,bytes:integer(file.size,1,MAX_MANIFEST),sha256:manifestSha256});
  const doc = object(decodeBoundedLocalStoryObject(bytes,MAX_MANIFEST),[
    "surum","profil","cift_sha256","karakter","oyku_sha256","once_glb_sha256","sonra_glb_sha256",
    "genislik","yukseklik","birim","esik_q","kadraj","bicimler",
  ],"Yerel ağız raporu");
  if (doc.surum!==1 || doc.profil!=="ortak-kadraj-agiz-bicimi-1" || doc.genislik!==MOUTH_WIDTH ||
      doc.yukseklik!==MOUTH_HEIGHT || doc.birim!=="0.1mm" || doc.esik_q!==THRESHOLD) {
    throw Error("Yerel ağız biçimi raporunun biçimi desteklenmiyor.");
  }
  if (sha(doc.cift_sha256)!==calibration.manifestSha256 || doc.karakter!==pair.before.actor ||
      doc.karakter!==pair.after.actor || sha(doc.oyku_sha256)!==pair.before.storySha256 ||
      doc.oyku_sha256!==pair.after.storySha256 || sha(doc.once_glb_sha256)!==pair.before.glbSha256 ||
      sha(doc.sonra_glb_sha256)!==pair.after.glbSha256) {
    throw Error("Ağız raporu onaylı ortak kadraj ve iki üretimle eşleşmiyor.");
  }
  const crop = readCrop(doc.kadraj,calibration.targetUm);
  if (!Array.isArray(doc.bicimler) || doc.bicimler.length!==MOUTH_POSES.length) {
    throw Error("Ağız raporunda dört sabit biçim olmalı.");
  }
  const poses = doc.bicimler.map((item,index)=>{
    const row = object(item,["kimlik","once","sonra"],"Ağız biçimi");
    const [id,label]=MOUTH_POSES[index];
    if (row.kimlik!==id) throw Error("Ağız biçimlerinin kimliği veya sırası değişmiş.");
    return { id,label,before:readEdition(row.once,"once",id),after:readEdition(row.sonra,"sonra",id) };
  });
  for (const edition of ["before","after"] as const) {
    if (poses.slice(2).some(pose => pose[edition].parts.some((part,index) =>
      part.measures.points!==poses[1][edition].parts[index].measures.points))) {
      throw Error("Aynı sürümün ağız biçimlerinde ağ noktası sayısı değişemez.");
    }
  }
  return {...crop,manifestSha256,poses};
}

export function measureMouthVectors(bytes: ArrayBuffer): MouthMeasures {
  if (bytes.byteLength % RECORD || bytes.byteLength < MIN_POINTS * RECORD || bytes.byteLength > MAX_POINTS * RECORD) {
    throw Error("Ağız vektörleri izin verilen ikili kayıt boyutunda değil.");
  }
  const data = new DataView(bytes), points = bytes.byteLength / RECORD;
  const low:[number,number,number]=[MAX_AXIS,MAX_AXIS,MAX_AXIS], high:[number,number,number]=[-MAX_AXIS,-MAX_AXIS,-MAX_AXIS];
  const histogram = new Uint16Array(MAX_DISTANCE + 1);
  let moved=0, peak=0;
  for(let offset=0;offset<bytes.byteLength;offset+=RECORD) {
    let squared=0;
    for(let axis=0;axis<3;axis++) {
      const value=data.getInt16(offset+axis*2,true);
      if (Math.abs(value)>MAX_AXIS) throw Error("Ağız vektörü izin verilen işaretli eksen sınırını aştı.");
      low[axis]=Math.min(low[axis],value); high[axis]=Math.max(high[axis],value);
      squared+=value*value;
    }
    const length=Math.round(Math.sqrt(squared));
    histogram[length]++;
    if (length>=THRESHOLD) moved++;
    peak=Math.max(peak,length);
  }
  let median=0, seen=0;
  const target=Math.floor((points-1)/2);
  for(;median<histogram.length;median++) {
    seen+=histogram[median];
    if(seen>target)break;
  }
  return {points,moved,median,peak,low,high};
}

async function verifyVector(file: LocalFile, part: MouthPart, active: () => boolean) {
  if (!active()) throw Error("Ağız incelemesi durduruldu.");
  const bytes = await pinnedBytes(file,part.data);
  if (!active()) throw Error("Ağız incelemesi durduruldu.");
  const seen=measureMouthVectors(bytes), want=part.measures;
  if (seen.points!==want.points || seen.moved!==want.moved || seen.median!==want.median || seen.peak!==want.peak ||
      seen.low.some((v,i)=>v!==want.low[i] || seen.high[i]!==want.high[i])) {
    throw Error("İşaretli ağız vektörlerinin ölçümleri onaylı raporla eşleşmiyor.");
  }
}

export async function inspectMouthVectorPair(before: LocalFile, after: LocalFile, older: MouthPart, newer: MouthPart, active: ()=>boolean) {
  if (older.id!==newer.id) throw Error("İki sürümde aynı ağız ağını seç.");
  await verifyVector(before,older,active);
  await verifyVector(after,newer,active);
}

function checkFramePixels(rgba: Uint8ClampedArray) {
  if(rgba.length!==MOUTH_WIDTH*MOUTH_HEIGHT*4) throw Error("Ağız karesinin piksel çözünürlüğü yanlış.");
  if(rgba.some((value,index)=>index%4===3 && value!==255)) throw Error("Ağız karesi opak RGB olmalı.");
  const samples = new Set<number>();
  // The actual native deterministic sanity grid checks that a close view
  // contains varied image evidence. This does not identify a face or pixel-match geometry.
  for(let y=30;y<MOUTH_HEIGHT-30;y+=4)for(let x=30;x<MOUTH_WIDTH-30;x+=4) {
    const at=(y*MOUTH_WIDTH+x)*4;
    samples.add(rgba[at]*65536+rgba[at+1]*256+rgba[at+2]);
  }
  if(samples.size<20) throw Error("Ağız karesinde yeterli görüntü ayrıntısı yok.");
}

async function inspectMouthImage(file:LocalFile, proof:PortraitSheetFile, active:()=>boolean) {
  if (!active()) throw Error("Ağız incelemesi durduruldu.");
  const blob=await inspectPortraitSheetPng(file,proof);
  if (!active()) throw Error("Ağız incelemesi durduruldu.");
  if(typeof createImageBitmap!=="function" || typeof OffscreenCanvas!=="function") {
    throw Error("Bu yerel tarayıcı ağız PNG piksellerini doğrulayamıyor.");
  }
  const image=await createImageBitmap(blob,{colorSpaceConversion:"none",premultiplyAlpha:"none",imageOrientation:"none"});
  try {
    if(!active()) throw Error("Ağız incelemesi durduruldu.");
    if(image.width!==MOUTH_WIDTH || image.height!==MOUTH_HEIGHT) throw Error("Ağız PNG çözünürlüğü yanlış.");
    const context=new OffscreenCanvas(MOUTH_WIDTH,MOUTH_HEIGHT).getContext("2d",{willReadFrequently:true});
    if(!context) throw Error("Ağız PNG pikselleri açılamadı.");
    context.drawImage(image,0,0);
    checkFramePixels(context.getImageData(0,0,MOUTH_WIDTH,MOUTH_HEIGHT).data);
    return blob;
  } finally { image.close(); }
}

export async function inspectMouthImagePair(before: LocalFile, after: LocalFile, pose: MouthPose, active:()=>boolean): Promise<MouthImagePair> {
  const old=await inspectMouthImage(before,pose.before.image,active);
  const next=await inspectMouthImage(after,pose.after.image,active);
  return {before:old,after:next};
}
