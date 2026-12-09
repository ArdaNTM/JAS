import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { inspectPortraitSheetPng, type CalibrationProof, type PortraitSheetEditionPair,
  type PortraitSheetFile } from "./storyPortraitReviewSheets";
import { MOUTH_HEIGHT as H, MOUTH_WIDTH as W, type MouthPose, type PortraitMouthProof } from "./storyPortraitMouth";

export const MOUTH_RGB_NAME="aura-portre-agiz-rgb.json";
const BASE_MARGIN=3, RING=8, GAP=8, THRESHOLD=8;
export const RGB_ATLAS_WIDTH=2*W+GAP, RGB_ATLAS_HEIGHT=2*H+GAP;
export const RGB_ATLAS_ORIGIN=[W+GAP,H+GAP] as const;
const MAX_MANIFEST=25_000, MAX_ATLAS=550_000, Q=1_000_000n;
const SHA=/^[a-f0-9]{64}(?![\s\S])/u;
const MAPS=["raw","relative"] as const, REGIONS=["focus","ring"] as const;
const SHADES=[0x202d3b,0x4d8497,0x6ac0d4,0xf6b763,0xf75b53] as const;
const VOID=0x0d131a, CORE_OUTLINE=0x6deecb, RING_OUTLINE=0x5d7491;
type LocalFile=Pick<File,"name"|"size"|"arrayBuffer">;
type Box=readonly [number,number,number,number];
export type RgbRegions=Readonly<{focus:Box;outer:Box}>;
export type RgbSummary=Readonly<{pixels:number;over:number;peak:number;p95:number;meanMilli:number}>;
type RgbMeasures=Readonly<Record<typeof MAPS[number],Readonly<Record<typeof REGIONS[number],RgbSummary>>>>;
export type RgbPose=Readonly<{
  id:MouthPose["id"]; label:string; board:PortraitSheetFile; frameFiles:readonly PortraitSheetFile[]; counts:RgbMeasures;
}>;
export type RgbProof=Readonly<{
  manifestSha256:string; actor:string; poses:readonly RgbPose[]; regions:RgbRegions;
}>;
export type MouthPixel = readonly [x:number, y:number];
export type MouthPixelChannels = readonly [red:number, green:number, blue:number];
export type MouthPixelZone = "focus" | "ring" | "outside";
export type MouthRgbPane = "all" | "before" | "after" | "raw" | "relative";
export type MouthPixelEvidence = Readonly<{
  pixel:MouthPixel; focusPixel:MouthPixel|null; zone:MouthPixelZone;
  before:MouthPixelChannels; after:MouthPixelChannels;
  neutralBefore:MouthPixelChannels; neutralAfter:MouthPixelChannels;
  delta:MouthPixelChannels; baseline:MouthPixelChannels; relative:MouthPixelChannels;
  rawPeak:number; relativePeak:number;
}>;
export type VerifiedRgbAtlas=Readonly<{
  blob:Blob; counts:RgbMeasures; probe:ReturnType<typeof createMouthRgbProbe>;
}>;

export const MOUTH_RGB_PANE_OFFSETS:Readonly<Record<Exclude<MouthRgbPane,"all">,MouthPixel>>={
  before:[0,0],after:[RGB_ATLAS_ORIGIN[0],0],raw:[0,RGB_ATLAS_ORIGIN[1]],relative:RGB_ATLAS_ORIGIN,
};

function validPixel(x:number,y:number) {
  return Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&x<W&&y>=0&&y<H;
}

export function projectMouthRgbPointer(pane:MouthRgbPane,relativeX:number,relativeY:number):MouthPixel|null {
  if(!Number.isFinite(relativeX)||!Number.isFinite(relativeY)||
    relativeX<0||relativeX>=1||relativeY<0||relativeY>=1) return null;
  let x=Math.floor(relativeX*(pane==="all"?RGB_ATLAS_WIDTH:W));
  let y=Math.floor(relativeY*(pane==="all"?RGB_ATLAS_HEIGHT:H));
  if(pane==="all") {
    if(x>=RGB_ATLAS_ORIGIN[0]) x-=RGB_ATLAS_ORIGIN[0];
    if(y>=RGB_ATLAS_ORIGIN[1]) y-=RGB_ATLAS_ORIGIN[1];
  }
  return validPixel(x,y)?[x,y]:null;
}

const PROBE_DIRECTIONS:ReadonlyMap<string,MouthPixel>=new Map([
  ["ArrowLeft",[-1,0]],["ArrowRight",[1,0]],["ArrowUp",[0,-1]],["ArrowDown",[0,1]],
]);
export function moveMouthRgbProbe(pixel:MouthPixel,direction:string,step=1):MouthPixel|null {
  const offset=PROBE_DIRECTIONS.get(direction);
  if(!offset||!validPixel(...pixel)||!(step===1||step===8))return null;
  return [Math.max(0,Math.min(W-1,pixel[0]+offset[0]*step)),
    Math.max(0,Math.min(H-1,pixel[1]+offset[1]*step))];
}


function object(value:unknown,keys:readonly string[],label:string):Record<string,unknown> {
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==keys.length||
    !keys.every(key=>Object.hasOwn(value,key))) throw Error(`${label}: beklenmeyen veya eksik alan var.`);
  return value as Record<string,unknown>;
}

function sha(value:unknown) {
  if(typeof value!=="string"||!SHA.test(value)) throw Error("Görüntü raporu için geçerli bir SHA-256 izi gerekli.");
  return value;
}

function integer(value:unknown,min:number,max:number) {
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max) {
    throw Error("Görüntü ölçümü izin verilen tam sayı sınırında değil.");
  }
  return value;
}

function area([left,top,right,bottom]:Box){return (right-left)*(bottom-top);}
function inside(x:number,y:number,box:Box){return x>=box[0]&&x<box[2]&&y>=box[1]&&y<box[3];}
function outline(x:number,y:number,box:Box){
  return inside(x,y,box)&&(x===box[0]||x===box[2]-1||y===box[1]||y===box[3]-1);
}

function floorDiv(a:bigint,b:bigint) {
  return a/b-(a<0n&&a%b!==0n?1n:0n);
}

export function projectMouthRgbRegions(mouth:PortraitMouthProof,calibration:CalibrationProof):RgbRegions {
  // Native production stores an approved orthographic scale and integer
  // basis. Use exact integer projection of the two already-approved boxes,
  // not a re-rendered or automatically estimated mouth region.
  const step=BigInt(mouth.scale)*Q;
  let xMin:bigint|null=null,yMin:bigint|null=null,xMax:bigint|null=null,yMax:bigint|null=null;
  for(const [low,high] of mouth.boxes)for(const x of [low[0],high[0]])for(const y of [low[1],high[1]])for(const z of [low[2],high[2]]) {
    const delta=[x-mouth.cropTarget[0],y-mouth.cropTarget[1],z-mouth.cropTarget[2]];
    const [right,up]=calibration.frontAxesQ.map(axis=>axis.reduce((sum,value,i)=>sum+BigInt(value)*BigInt(delta[i]),0n));
    const horizontal=BigInt(W/2)*step+right*BigInt(W), vertical=BigInt(H/2)*step-up*BigInt(W);
    xMin=xMin===null||horizontal<xMin?horizontal:xMin;
    xMax=xMax===null||horizontal>xMax?horizontal:xMax;
    yMin=yMin===null||vertical<yMin?vertical:yMin;
    yMax=yMax===null||vertical>yMax?vertical:yMax;
  }
  if(xMin===null||xMax===null||yMin===null||yMax===null) throw Error("Ortak ağız yakın planında iki onaylı kutu gerekli.");
  const left=Number(floorDiv(xMin,step))-BASE_MARGIN,top=Number(floorDiv(yMin,step))-BASE_MARGIN;
  const right=Number(-floorDiv(-xMax,step))+BASE_MARGIN,bottom=Number(-floorDiv(-yMax,step))+BASE_MARGIN;
  if(left<RING||top<RING||right>W-RING||bottom>H-RING||right-left<25||bottom-top<14) {
    throw Error("Onaylı ağız bölgesi ve çevresi kesilmeden yakın plana sığmalı.");
  }
  return {focus:[left,top,right,bottom],outer:[left-RING,top-RING,right+RING,bottom+RING]};
}

function matchBox(value:unknown,expected:Box) {
  return Array.isArray(value)&&value.length===4&&expected.every((coordinate,index)=>value[index]===coordinate);
}

function counter(value:unknown,pixels:number,max:number):RgbSummary {
  const part=object(value,["piksel","esik_ustu","tepe","yuzdelik95","ortalama_q"],"Görüntü farkı sayımı");
  if(part.piksel!==pixels) throw Error("Görüntü sayımı onaylı bölgenin piksel sayısıyla eşleşmiyor.");
  const peak=integer(part.tepe,0,max);
  const over=integer(part.esik_ustu,0,pixels),p95=integer(part.yuzdelik95,0,peak);
  const meanMilli=integer(part.ortalama_q,0,peak*1000);
  if((peak>=THRESHOLD)!==(over>0) ||
     (p95>=THRESHOLD)!==(Math.ceil(95*pixels/100)>pixels-over)) {
    throw Error("Görüntü farkı eşiği ve yüzdelik sayıları uyuşmuyor.");
  }
  return {pixels,over,peak,p95,meanMilli};
}

function counters(value:unknown,regions:RgbRegions,max:number) {
  const group=object(value,["odak","cevre"],"Görüntü farkı bölgeleri");
  return {focus:counter(group.odak,area(regions.focus),max),
    ring:counter(group.cevre,area(regions.outer)-area(regions.focus),max)};
}

function uniqueFrames(pose:MouthPose,neutral:MouthPose) {
  const frames=[neutral.before.image,neutral.after.image];
  if(pose.id!==neutral.id) frames.push(pose.before.image,pose.after.image);
  return frames;
}

export async function inspectMouthRgbProof(file:LocalFile,expected:string,mouth:PortraitMouthProof,
  pair:PortraitSheetEditionPair,calibration:CalibrationProof):Promise<RgbProof> {
  const pin=sha(expected.trim());
  if(file.name!==MOUTH_RGB_NAME) throw Error(`Yalnız ${MOUTH_RGB_NAME} dosyasını seç.`);
  integer(file.size,1,MAX_MANIFEST);
  const bytes=await file.arrayBuffer();
  if(bytes.byteLength!==file.size) throw Error("Görüntü raporunun boyutu okunurken değişti.");
  if(!globalThis.crypto?.subtle) throw Error("Görüntü izini denetlemek için güvenli bir yerel AURA oturumu gerekli.");
  const seen=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
  if(seen!==pin) throw Error("Görüntü raporunun izi kayıtlı onayla eşleşmiyor.");
  const record=object(decodeBoundedLocalStoryObject(bytes,MAX_MANIFEST),[
    "surum","profil","agiz_sha256","cift_sha256","karakter","oyku_sha256","once_glb_sha256","sonra_glb_sha256",
    "kare_genislik","kare_yukseklik","levha_genislik","levha_yukseklik","kanal_esigi","odak_payi","cevre_payi","bolgeler","bicimler",
  ],"Yerel ağız görüntüsü raporu");
  if(record.surum!==1||record.profil!=="ortak-kadraj-agiz-rgb-1"||record.kare_genislik!==W||
      record.kare_yukseklik!==H||record.levha_genislik!==RGB_ATLAS_WIDTH||record.levha_yukseklik!==RGB_ATLAS_HEIGHT||
      record.kanal_esigi!==THRESHOLD||record.odak_payi!==BASE_MARGIN||record.cevre_payi!==RING) {
    throw Error("Yerel ağız görüntüsü raporunun biçimi desteklenmiyor.");
  }
  if(sha(record.agiz_sha256)!==mouth.manifestSha256||sha(record.cift_sha256)!==calibration.manifestSha256||
      record.karakter!==pair.before.actor||record.karakter!==pair.after.actor||
      sha(record.oyku_sha256)!==pair.before.storySha256||record.oyku_sha256!==pair.after.storySha256||
      sha(record.once_glb_sha256)!==pair.before.glbSha256||sha(record.sonra_glb_sha256)!==pair.after.glbSha256) {
    throw Error("Görüntü raporu onaylı ağız biçimi, ortak kadraj ve iki üretimle eşleşmiyor.");
  }
  const regions=projectMouthRgbRegions(mouth,calibration);
  const shape=object(record.bolgeler,["odak","cevre_disi"],"Görüntü farkı alanı");
  if(!matchBox(shape.odak,regions.focus)||!matchBox(shape.cevre_disi,regions.outer)) {
    throw Error("Görüntü bölgeleri onaylı kameranın yansıttığı ağız alanıyla eşleşmiyor.");
  }
  if(!Array.isArray(record.bicimler)||record.bicimler.length!==mouth.poses.length) {
    throw Error("Görüntü raporunda dört sabit biçim olmalı.");
  }
  const poses=record.bicimler.map((item,index)=>{
    const row=object(item,["kimlik","once_kare_sha256","sonra_kare_sha256","ham","notre_gore","levha"],"Yerel görüntü biçimi");
    const pose=mouth.poses[index];
    if(row.kimlik!==pose.id||sha(row.once_kare_sha256)!==pose.before.image.sha256||
        sha(row.sonra_kare_sha256)!==pose.after.image.sha256) {
      throw Error("Görüntü biçimi veya kare izleri onaylı ağız raporuyla eşleşmiyor.");
    }
    const asset=object(row.levha,["dosya","bayt","sha256"],"Görüntü levhası");
    const fileName=pose.id+"-rgb.png";
    if(asset.dosya!==fileName) throw Error("Görüntü levhasının adı bu ağız biçimine ait değil.");
    const counts={raw:counters(row.ham,regions,255),relative:counters(row.notre_gore,regions,510)};
    if(pose.id==="dinlen"&&REGIONS.some(zone=>counts.relative[zone].peak!==0)) {
      throw Error("Nötr biçimin kendi nötründen farkı sıfır olmalı.");
    }
    return {id:pose.id,label:pose.label,frameFiles:uniqueFrames(pose,mouth.poses[0]),counts,
      board:{fileName,bytes:integer(asset.bayt,57,MAX_ATLAS),sha256:sha(asset.sha256),
        width:RGB_ATLAS_WIDTH,height:RGB_ATLAS_HEIGHT}};
  });
  return {manifestSha256:seen,actor:pair.before.actor,poses,regions};
}

function requireSize(rgba:Uint8ClampedArray,w:number,h:number) {
  if(rgba.length!==w*h*4) throw Error("Görüntü piksellerinin çözünürlüğü raporla eşleşmiyor.");
  if(rgba.some((value,index)=>index%4===3&&value!==255)) throw Error("Görüntü kanalları opak RGB olmalı.");
}
function rgb(rgba:Uint8ClampedArray,index:number) {
  return rgba[index]*65536+rgba[index+1]*256+rgba[index+2];
}
function shade(value:number) {
  return SHADES[value>=90?4:value>=45?3:value>=20?2:value>=THRESHOLD?1:0];
}
function roundedMean(sum:number,pixels:number) {
  const raw=sum*1000,base=Math.floor(raw/pixels), rest=(raw%pixels)*2;
  return base+Number(rest>pixels||rest===pixels&&base%2!==0);
}
function tally(histogram:Uint32Array):RgbSummary {
  const pixels=histogram.reduce((a,b)=>a+b,0);
  const ordinal=Math.ceil(pixels*95/100);
  if(!pixels) throw Error("Görüntü ölçüm bölgesi boş.");
  let sum=0,over=0,peak=0,p95=0,count=0;
  histogram.forEach((value,code)=>{
    if(!value)return;
    sum+=value*code;
    if(code>=THRESHOLD)over+=value;
    if(count<ordinal&&count+value>=ordinal)p95=code;
    peak=code;
    count+=value;
  });
  return {pixels,over,peak,p95,meanMilli:roundedMean(sum,pixels)};
}

/** Independent code-channel count and every-pixel atlas verification. The PNG is never trusted from the pin alone. */
export function recountMouthRgbAtlas(neutralBefore:Uint8ClampedArray,neutralAfter:Uint8ClampedArray,
  before:Uint8ClampedArray,after:Uint8ClampedArray,atlas:Uint8ClampedArray,regions:RgbRegions):RgbMeasures {
  for(const frame of new Set([neutralBefore,neutralAfter,before,after])) requireSize(frame,W,H);
  requireSize(atlas,RGB_ATLAS_WIDTH,RGB_ATLAS_HEIGHT);
  const bins={raw:{focus:new Uint32Array(256),ring:new Uint32Array(256)},
    relative:{focus:new Uint32Array(511),ring:new Uint32Array(511)}};
  function matches(x:number,y:number,expected:number) {
    if(rgb(atlas,(y*RGB_ATLAS_WIDTH+x)*4)!==expected) {
      throw Error("Görüntü levhasının pikselleri onaylı kaynak karelerden yapılan sayımla eşleşmiyor.");
    }
  }
  for(let y=0;y<RGB_ATLAS_HEIGHT;y++)for(let x=0;x<RGB_ATLAS_WIDTH;x++) {
    if((x>=W&&x<W+GAP)||(y>=H&&y<H+GAP)) matches(x,y,VOID);
  }
  for(let y=0;y<H;y++)for(let x=0;x<W;x++) {
    const offset=(y*W+x)*4;
    const edge=outline(x,y,regions.focus)?CORE_OUTLINE:outline(x,y,regions.outer)?RING_OUTLINE:null;
    matches(x,y,edge??rgb(before,offset));
    matches(x+W+GAP,y,edge??rgb(after,offset));
    let rawColor=VOID,relativeColor=VOID;
    if(inside(x,y,regions.outer)) {
      const region=inside(x,y,regions.focus)?"focus":"ring";
      let raw=0,relative=0;
      for(let channel=offset;channel<offset+3;channel++) {
        const d=after[channel]-before[channel],baseline=neutralAfter[channel]-neutralBefore[channel];
        raw=Math.max(raw,Math.abs(d));
        relative=Math.max(relative,Math.abs(d-baseline));
      }
      bins.raw[region][raw]++;
      bins.relative[region][relative]++;
      rawColor=shade(raw);relativeColor=shade(relative);
    }
    matches(x,y+H+GAP,rawColor);
    matches(x+W+GAP,y+H+GAP,relativeColor);
  }
  return {raw:{focus:tally(bins.raw.focus),ring:tally(bins.raw.ring)},
    relative:{focus:tally(bins.relative.focus),ring:tally(bins.relative.ring)}};
}

/** The probe closes over already verified source PNG pixels, never the displayed heatmap or its outline paint. */
function createMouthRgbProbe(
  neutralBeforePixels:Uint8ClampedArray, neutralAfterPixels:Uint8ClampedArray,
  beforePixels:Uint8ClampedArray, afterPixels:Uint8ClampedArray, regions:RgbRegions,
) {
  const channelOffsets=[0,1,2] as const;
  const [left,top,right,bottom]=regions.focus;
  const focusCenter:MouthPixel=[Math.floor((left+right-1)/2),Math.floor((top+bottom-1)/2)];
  const maxima=new Map<string,MouthPixel>();
  function zone(x:number,y:number):MouthPixelZone {
    return inside(x,y,regions.focus)?"focus":inside(x,y,regions.outer)?"ring":"outside";
  }
  function at([x,y]:MouthPixel):MouthPixelEvidence|null {
    if(!validPixel(x,y))return null;
    const index=(y*W+x)*4;
    const channels=(pixels:Uint8ClampedArray):MouthPixelChannels=>[pixels[index],pixels[index+1],pixels[index+2]];
    const each=(fn:(channel:number)=>number):MouthPixelChannels=>[fn(0),fn(1),fn(2)];
    const neutralBefore=channels(neutralBeforePixels), neutralAfter=channels(neutralAfterPixels);
    const before=channels(beforePixels),after=channels(afterPixels);
    const delta=each(channel=>after[channel]-before[channel]);
    const baseline=each(channel=>neutralAfter[channel]-neutralBefore[channel]);
    const relative=each(channel=>delta[channel]-baseline[channel]);
    const region=zone(x,y);
    return {pixel:[x,y],focusPixel:region==="focus"?[x-left,y-top]:null,zone:region,before,after,neutralBefore,neutralAfter,
      delta,baseline,relative,rawPeak:Math.max(...delta.map(Math.abs)),relativePeak:Math.max(...relative.map(Math.abs))};
  }
  function strongest(kind:typeof MAPS[number],region:typeof REGIONS[number]):MouthPixel {
    const key=kind+":"+region,cached=maxima.get(key);
    if(cached)return [...cached];
    const [x0,y0,x1,y1]=region==="focus"?regions.focus:regions.outer;
    let peak=-1, result=focusCenter;
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
      if(zone(x,y)!==region) continue;
      const offset=(y*W+x)*4;
      let value=0;
      for(const channel of channelOffsets) {
        const i=offset+channel;
        const raw=afterPixels[i]-beforePixels[i];
        const baseline=kind==="relative"?neutralAfterPixels[i]-neutralBeforePixels[i]:0;
        value=Math.max(value,Math.abs(raw-baseline));
      }
      // Exact tie rule: first top-to-bottom, then left-to-right.
      if(value>peak){peak=value;result=[x,y];}
    }
    maxima.set(key,result);
    return [...result];
  }
  return {at, strongest, center:():MouthPixel=>[...focusCenter]};
}

function sameCounts(a:RgbMeasures,b:RgbMeasures) {
  const fields=["pixels","over","peak","p95","meanMilli"] as const;
  return MAPS.every(kind=>REGIONS.every(zone=>fields.every(field=>a[kind][zone][field]===b[kind][zone][field])));
}

async function pixels(blob:Blob,w:number,h:number,active:()=>boolean) {
  if (!active()) throw Error("Görüntü incelemesi durduruldu.");
  if(typeof createImageBitmap!=="function"||typeof OffscreenCanvas!=="function") {
    throw Error("Bu yerel tarayıcı görüntü levhasının piksellerini doğrulayamıyor.");
  }
  const image=await createImageBitmap(blob,{colorSpaceConversion:"none",premultiplyAlpha:"none",imageOrientation:"none"});
  try {
    if(!active()) throw Error("Görüntü incelemesi durduruldu.");
    if(image.width!==w||image.height!==h) throw Error("PNG çözünürlüğü onaylı gözlemle eşleşmiyor.");
    const target=new OffscreenCanvas(w,h).getContext("2d",{willReadFrequently:true});
    if(!target) throw Error("PNG pikselleri açılamadı.");
    target.drawImage(image,0,0);
    return target.getImageData(0,0,w,h).data;
  } finally {image.close();}
}

export function selectMouthRgbFiles(files:readonly LocalFile[],pose:RgbPose) {
  if(files.length>16) throw Error("Bir seferde en fazla 16 dosya seç.");
  const allowed=[...pose.frameFiles,pose.board];
  const found=new Map(allowed.map(asset=>[asset.fileName,undefined as LocalFile|undefined]));
  let ignored=0;
  for(const file of files) {
    if(!found.has(file.name)){ignored++;continue;}
    if(found.get(file.name)) throw Error("Beklenen aynı adlı PNG birden çok kez seçildi.");
    found.set(file.name,file);
  }
  return { entries:allowed.flatMap(asset=>{
    const file=found.get(asset.fileName);
    return file?[{file,asset}]:[];
  }),missing:allowed.filter(asset=>!found.get(asset.fileName)).map(asset=>asset.fileName),ignored };
}

export async function inspectMouthRgbAtlas(files:readonly LocalFile[],pose:RgbPose,regions:RgbRegions,
  active:()=>boolean):Promise<VerifiedRgbAtlas> {
  const picked=selectMouthRgbFiles(files,pose);
  if(picked.missing.length) throw Error("Bu ağız biçimi için kaynak kareler ve levhanın tümü gerekli.");
  const pictures:Uint8ClampedArray[]=[];
  let board:Blob|null=null;
  for(const {file,asset} of picked.entries) {
    if(!active()) throw Error("Görüntü incelemesi durduruldu.");
    const blob=await inspectPortraitSheetPng(file,asset);
    const decoded=await pixels(blob,asset.width,asset.height,active);
    if(asset.fileName===pose.board.fileName)board=blob;
    pictures.push(decoded);
  }
  const [neutralBefore,neutralAfter,a,b,c]=pictures;
  if(!board||!a||!neutralAfter||(pose.id!=="dinlen"&&(!b||!c))) throw Error("Görüntü levhasının kaynak takımı tamamlanmadı.");
  const [before,after,atlasPixels]=pose.id==="dinlen"?[neutralBefore,neutralAfter,a]:[a,b,c];
  const counts=recountMouthRgbAtlas(neutralBefore,neutralAfter,before,after,atlasPixels,regions);
  if(!sameCounts(counts,pose.counts)) throw Error("Görüntü raporundaki sayımlar kaynak karelerle eşleşmiyor.");
  return {blob:board,counts,probe:createMouthRgbProbe(neutralBefore,neutralAfter,before,after,regions)};
}
