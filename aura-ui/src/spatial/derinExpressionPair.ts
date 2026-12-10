import {decodeBoundedLocalStoryObject} from "./storyCostumeDraft";
import {characterAngleWindow, inspectCharacterPngContainer, type CharacterArtifactReceipt,
  type CharacterArtifactReview} from "./singleCharacterArtifactReview";

export const DERIN_PAIR_FILE="aura-derin-ifade-karsilastirma.json";
export const DERIN_EXPRESSION_FILE="ifade.png";
export const DERIN_REST_FILE="karakter.png";
export const DERIN_PAIR_PROFILE="tek-derin-ifade-karsilastirma-1";
const ACTOR="derin-kurgu";
const FILE_LIMIT=8_000_000;
const RECEIPT_LIMIT=8192;
const SHA=/^[0-9a-f]{64}(?![\s\S])/u;

type Local=Pick<File,"name"|"size"|"arrayBuffer">;
type Still=Readonly<{name:string;hash:string;size:number;width:number;height:number}>;
type Delivery=Readonly<{manifest:string;neutral:Still;posed:Still}>;
export type ExpressionPairReceipt=Readonly<{pin:string;story:string;old:Delivery;next:Delivery}>;
export type ExpressionPair=Readonly<{previous:Blob;candidate:Blob;width:number;height:number;pin:string}>;

function current(active:()=>boolean) {
  if(!active())throw Error("İfade karşılaştırması bırakıldı.");
}
function row(x:unknown,keys:readonly string[]) {
  if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).length!==keys.length
      ||!keys.every(key=>Object.hasOwn(x,key)))throw Error("İfade bildirimi beklenen biçimde değil.");
  return x as Record<string,unknown>;
}
function marker(x:unknown):string {
  if(typeof x!=="string"||!SHA.test(x))throw Error("Ayrı kayıtlı tam SHA-256 izi gerekli.");
  return x;
}
function bounded(x:unknown,max:number):number {
  if(typeof x!=="number"||!Number.isSafeInteger(x)||x<=0||x>max)throw Error("İfade dosyası sınır dışında.");
  return x;
}
async function from(file:Local,key:string,size:number,pin:string,active:()=>boolean) {
  current(active);
  if(file.name!==key||file.size!==size)throw Error("Yerel ifade dosyası adı veya bayt sayısı eşleşmiyor.");
  const bytes=await file.arrayBuffer();
  current(active);
  if(bytes.byteLength!==size)throw Error("İfade dosyasının bayt sayısı değişti.");
  if(!globalThis.crypto?.subtle)throw Error("Dosya izini güvenli yerel AURA oturumunda denetle.");
  const raw=await crypto.subtle.digest("SHA-256",bytes);
  current(active);
  const seen=Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,"0")).join("");
  if(seen!==pin)throw Error("Yerel ifade dosyasının tam izi eşleşmiyor.");
  return bytes;
}
function image(x:unknown,file:string):Still {
  const box=row(x,["dosya","bayt","sha256","genislik","yukseklik"]);
  if(box.dosya!==file)throw Error("Nötr görüntü ve ifade dosyası rolleri karışamaz.");
  return {name:file,hash:marker(box.sha256),size:bounded(box.bayt,FILE_LIMIT),
    width:bounded(box.genislik,2048),height:bounded(box.yukseklik,2048)};
}
function scope(x:unknown):Delivery {
  const doc=row(x,["teslim_sha256","notr","ifade"]);
  return {manifest:marker(doc.teslim_sha256),neutral:image(doc.notr,DERIN_REST_FILE),
    posed:image(doc.ifade,DERIN_EXPRESSION_FILE)};
}
function possiblePrimary(primary:CharacterArtifactReceipt,proof:CharacterArtifactReview) {
  if(primary.actor!==ACTOR||proof.manifest!==primary.sha||proof.width!==primary.goruntu.width
      ||proof.height!==primary.goruntu.height)throw Error("Önce seçili Derin’in yerel teslimini doğrula.");
}
function equalSize(a:Still,b:Still){return a.width===b.width&&a.height===b.height;}

export async function inspectDerinPairReceipt(file:Local,pin:string,primary:CharacterArtifactReceipt,
  proof:CharacterArtifactReview,active:()=>boolean=()=>true):Promise<ExpressionPairReceipt> {
  possiblePrimary(primary,proof);
  const sha=marker(pin.trim());
  const bytes=await from(file,DERIN_PAIR_FILE,bounded(file.size,RECEIPT_LIMIT),sha,active);
  const root=row(decodeBoundedLocalStoryObject(bytes,RECEIPT_LIMIT),
    ["surum","profil","karakter","oyku_sha256","onceki","sonraki"]);
  if(root.surum!==1||root.profil!==DERIN_PAIR_PROFILE||root.karakter!==ACTOR
     ||marker(root.oyku_sha256)!==primary.storySha)throw Error("İfade bildirimi bu Derin öyküsüne ait değil.");
  const old=scope(root.onceki),next=scope(root.sonraki);
  const reference=primary.goruntu;
  if(next.manifest!==primary.sha||next.neutral.hash!==reference.hash||next.neutral.size!==reference.size
     ||!equalSize(next.neutral,reference)||old.manifest===next.manifest){
    throw Error("İfade bildirimi seçili teslim veya nötr görünüşle eşleşmiyor.");
  }
  if(![old.neutral,old.posed,next.posed].every(asset=>equalSize(asset,next.neutral))) {
    throw Error("Dört yerel görüntünün aynı piksel ölçüsünde olması gerekir.");
  }
  if(old.posed.hash===next.posed.hash||old.neutral.hash===old.posed.hash
      ||next.neutral.hash===next.posed.hash)throw Error("Nötr ve ifade dosyaları ayrı olmalı.");
  return {pin:sha,story:primary.storySha,old,next};
}

async function pixels(blob:Blob,w:number,h:number,active:()=>boolean) {
  current(active);
  if(typeof createImageBitmap!=="function"||typeof OffscreenCanvas!=="function"){
    throw Error("Tarayıcı yerel ifade piksellerini doğrulayamıyor.");
  }
  const image=await createImageBitmap(blob,{premultiplyAlpha:"none",imageOrientation:"none",colorSpaceConversion:"none"});
  try {
    current(active);
    if(image.width!==w||image.height!==h)throw Error("Açılan ifade görüntüsünün boyutu değişti.");
    const ctx=new OffscreenCanvas(w,h).getContext("2d",{willReadFrequently:true});
    if(!ctx)throw Error("Yerel ifade pikselleri okunamadı.");
    ctx.drawImage(image,0,0);
    return ctx.getImageData(0,0,w,h).data;
  }finally{image.close();}
}
function same(a:Uint8ClampedArray,b:Uint8ClampedArray) {
  return a.length===b.length&&a.every((x,i)=>x===b[i]);
}
async function selected(file:Local,meta:Still,active:()=>boolean) {
  const bytes=await from(file,meta.name,meta.size,meta.hash,active);
  inspectCharacterPngContainer(bytes,meta.width,meta.height);
  return new Blob([bytes],{type:"image/png"});
}
export async function inspectDerinExpressionStills(inputs:Readonly<{oldRest:Local;oldPose:Local;newPose:Local}>,
  pair:ExpressionPairReceipt,proof:CharacterArtifactReview,active:()=>boolean=()=>true):Promise<ExpressionPair> {
  if(pair.next.manifest!==proof.manifest||pair.next.neutral.width!==proof.width
     ||pair.next.neutral.height!==proof.height)throw Error("Açık Derin teslimi değişti.");
  const {width:w,height:h}=pair.next.neutral;
  const previousRest=await selected(inputs.oldRest,pair.old.neutral,active);
  const fixed=await pixels(proof.shot,w,h,active);
  if(!same(fixed,await pixels(previousRest,w,h,active))) {
    throw Error("Önceki ve seçili teslimin nötr pikselleri aynı değil.");
  }
  const previous=await selected(inputs.oldPose,pair.old.posed,active);
  const before=await pixels(previous,w,h,active);
  if(same(fixed,before))throw Error("Önceki ifade nötr görüntünün kopyası.");
  const candidate=await selected(inputs.newPose,pair.next.posed,active);
  const after=await pixels(candidate,w,h,active);
  if(same(before,after)||same(fixed,after))throw Error("İfadeler ya da nötr görünüş aynı pikselleri taşıyor.");
  current(active);
  return {previous,candidate,width:w,height:h,pin:pair.pin};
}

export type ExpressionPane="onceki"|"sonraki"|"ikisi";
function ratio(x:number) {return Number.isFinite(x)?Math.min(1,Math.max(0,x)):.5;}
export function expressionFocus(clickX:number,clickY:number,currentX:number,currentY:number,zoom:1|2|3) {
  const scale=zoom===1?2:zoom, transfer=(click:number,pan:number)=>{
    const source=ratio(pan/100)*(1-1/zoom)+ratio(click)/zoom;
    const origin=source-.5/scale;
    return Math.round(100*ratio(origin/(1-1/scale)));
  };
  return {zoom:scale,x:transfer(clickX,currentX),y:transfer(clickY,currentY)} as const;
}

export function expressionCrop(zoom:1|2|3,x:number,y:number) {
  const a=characterAngleWindow(zoom,x),b=characterAngleWindow(zoom,y);
  return {scale:a.scale,left:a.translate,top:b.translate};
}
