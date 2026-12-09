import {decodeBoundedLocalStoryObject} from "./storyCostumeDraft";

export const CHARACTER_REVIEW_FILE="aura-karakter-yerel-inceleme.json";
const PROFILE="tek-karakter-yerel-teslim-1", SHA=/^[a-f0-9]{64}(?![\s\S])/u;
const NAMES={blend:"karakter.blend",glb:"karakter.glb",goruntu:"karakter.png"} as const;
const CAPS={blend:96_000_000,glb:48_000_000,goruntu:8_000_000} as const;
const ROLES=Object.keys(NAMES) as (keyof typeof NAMES)[];
const MANIFEST_MAX=8192, GLB_JSON_MAX=2_000_000, DIMENSION_MAX=2048;
type LocalFile=Pick<File,"name"|"size"|"arrayBuffer">;
type Asset=Readonly<{name:string;size:number;hash:string}>;
type Still=Readonly<Asset&{width:number;height:number}>;
export type CharacterArtifactReceipt=Readonly<{actor:string;storySha:string;sha:string;blend:Asset;glb:Asset;goruntu:Still}>;
export type CharacterArtifactReview=Readonly<{manifest:string;shot:Blob;width:number;height:number;blenderVersion:string}>;

function row(raw:unknown,keys:readonly string[],context:string):Record<string,unknown> {
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==keys.length||
    !keys.every(key=>Object.hasOwn(raw,key)))throw Error(context+" beklenen biçimde değil.");
  return raw as Record<string,unknown>;
}
function marker(value:unknown){
  if(typeof value!=="string"||!SHA.test(value))throw Error("Ayrı kayıtlı tam SHA-256 izi gerekli.");
  return value;
}
function bounded(value:unknown,min:number,max:number):number{
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)throw Error("Dosya veya görüntü boyutu izin verilen sınırın dışında.");
  return value;
}
function current(active:()=>boolean){
  if(!active())throw Error("Yerel dosya incelemesi bırakıldı.");
}
async function source(file:LocalFile,size:number,key:string,expected:string,active:()=>boolean){
  if(file.name!==key||file.size!==size)throw Error("Yerel ad veya bayt sayısı bildirimle eşleşmiyor.");
  current(active);
  if(!globalThis.crypto?.subtle)throw Error("Dosya izini güvenli yerel AURA oturumunda denetle.");
  const bytes=await file.arrayBuffer();
  current(active);
  if(bytes.byteLength!==size)throw Error("Yerel dosyanın bayt sayısı değişti.");
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  current(active);
  const seen=Array.from(new Uint8Array(hash),code=>code.toString(16).padStart(2,"0")).join("");
  if(seen!==expected)throw Error("Yerel dosyanın tam izi bildirimle eşleşmiyor.");
  return bytes;
}
function asset(input:unknown,role:keyof typeof NAMES):Asset {
  const box=row(input,role==="goruntu"?["dosya","bayt","sha256","genislik","yukseklik"]:["dosya","bayt","sha256"],"Yerel teslim dosyası");
  const name=NAMES[role];
  if(box.dosya!==name)throw Error("Yalnız sabit adlı tek karakter dosyaları açılır.");
  return {name,size:bounded(box.bayt,16,CAPS[role]),hash:marker(box.sha256)};
}
export async function inspectCharacterArtifactReceipt(file:LocalFile,pin:string,actor:string,storySha:string,active:()=>boolean){
  const sha=marker(pin.trim());
  const raw=await source(file,bounded(file.size,1,MANIFEST_MAX),CHARACTER_REVIEW_FILE,sha,active);
  const doc=row(decodeBoundedLocalStoryObject(raw,MANIFEST_MAX),["surum","profil","karakter","oyku_sha256","dosyalar"],"Tek karakter bildirimi");
  if(doc.surum!==1||doc.profil!==PROFILE||doc.karakter!==actor||marker(doc.oyku_sha256)!==storySha) {
    throw Error("Yerel bildirim bu seçili karakter ve öyküyle eşleşmiyor.");
  }
  const files=row(doc.dosyalar,ROLES,"Tek karakter dosyaları");
  const blend=asset(files.blend,"blend"),glb=asset(files.glb,"glb"),image=asset(files.goruntu,"goruntu");
  const [width,height]=[(files.goruntu as Record<string,unknown>).genislik,(files.goruntu as Record<string,unknown>).yukseklik]
    .map(value=>bounded(value,1,DIMENSION_MAX));
  return {actor,storySha,sha,blend,glb,goruntu:{...image,width,height}} satisfies CharacterArtifactReceipt;
}
export function selectCharacterArtifactFiles(files:readonly LocalFile[],receipt:CharacterArtifactReceipt){
  if(files.length!==ROLES.length)throw Error("Bir Blender dosyası, bir GLB ve bir PNG birlikte seçilmeli.");
  const picks=new Map<string,LocalFile>();
  for(const file of files) {
    if(picks.has(file.name)||!ROLES.some(role=>receipt[role].name===file.name))throw Error("Yalnız üç sabit adlı dosyayı birer kez seç.");
    picks.set(file.name,file);
  }
  return ROLES.map(role=>{
    const expected=receipt[role],file=picks.get(expected.name)!;
    if(file.size!==expected.size)throw Error("Yerel ad veya bayt sayısı bildirimle eşleşmiyor.");
    return {role,file,expected};
  });
}
function ascii(bytes:Uint8Array,start:number,length:number){
  return String.fromCharCode(...bytes.subarray(start,start+length));
}
export function inspectCharacterBlendHeader(bytes:ArrayBuffer) {
  const raw=new Uint8Array(bytes),view=new DataView(bytes);
  const header=ascii(raw,0,12);
  if(raw.length<48||!/^BLENDER[-_][vV][3-9][0-9]{2}$/u.test(header)) {
    throw Error("Desteklenen sıkıştırılmamış Blender dosya başlığı bulunamadı.");
  }
  // Inspect container boundaries only; no DNA interpretation, linked libraries, scripts or object loading.
  const fail=()=>Error("Blender dosyasının yerel blok sınırları geçersiz.");
  const stride=header[7]==="-"?24:20,little=header[8]==="v";
  let offset=12,dna=false,object=false,mesh=false;
  for(let n=0;n<1_000_000&&offset+stride<=raw.length;n++){
    const code=ascii(raw,offset,4),length=view.getUint32(offset+4,little);
    const start=offset+stride;
    offset=start+length;
    if(offset>raw.length)throw fail();
    if(code==="ENDB"){
      if(length||offset!==raw.length||!dna||!object||!mesh)throw fail();
      return header[9]+"."+Number(header.slice(10));
    }
    if(code==="DNA1"){
      if(dna||length<8||ascii(raw,start,8)!=="SDNANAME")throw fail();
      dna=true;
    }
    if(code==="OB\0\0"&&length>0)object=true;
    if(code==="ME\0\0"&&length>0)mesh=true;
  }
  throw fail();
}
export function inspectCharacterGlbContainer(bytes:ArrayBuffer) {
  const fail=()=>Error("Yerel GLB, gömülü verili geçerli bir GLB 2.0 kapsayıcısı olmalı.");
  const raw=new Uint8Array(bytes),view=new DataView(bytes);
  if(raw.length<32||ascii(raw,0,4)!=="glTF"||view.getUint32(4,true)!==2||view.getUint32(8,true)!==raw.length)throw fail();
  const length=view.getUint32(12,true), binary=20+length;
  if(length<2||length>GLB_JSON_MAX||length%4||ascii(raw,16,4)!=="JSON"||
    binary+12>raw.length||ascii(raw,binary+4,4)!=="BIN\0")throw fail();
  const binaryLength=view.getUint32(binary,true);
  if(binaryLength%4||binaryLength<4||binary+8+binaryLength!==raw.length)throw fail();
  const doc=decodeBoundedLocalStoryObject(bytes.slice(20,binary),GLB_JSON_MAX);
  const metadata=doc.asset as Record<string,unknown>|null, buffers=doc.buffers;
  if(!metadata||metadata.version!=="2.0"||!Array.isArray(doc.meshes)||!doc.meshes.length||
    !Array.isArray(buffers)||buffers.length!==1||!buffers[0]||typeof buffers[0]!=="object"||
    !Number.isSafeInteger(buffers[0].byteLength)||buffers[0].byteLength<binaryLength-3||buffers[0].byteLength>binaryLength)throw fail();
  const views=doc.bufferViews;
  if(!Array.isArray(views)||!views.length||views.length>50_000)throw fail();
  for(const candidate of views){
    if(!candidate||typeof candidate!=="object"||Array.isArray(candidate))throw fail();
    const offset=candidate.byteOffset??0,size=candidate.byteLength;
    if(candidate.buffer!==0||!Number.isSafeInteger(offset)||offset<0||
      !Number.isSafeInteger(size)||size<=0||offset+size>buffers[0].byteLength)throw fail();
  }
  const accessors=doc.accessors;
  if(!Array.isArray(accessors)||!accessors.length)throw fail();
  const references=doc.meshes.some(item=>item&&typeof item==="object"&&Array.isArray(item.primitives)&&
    item.primitives.some((primitive:Record<string,unknown>|null)=>{
      const attrs=primitive?.attributes as Record<string,unknown>|null;
      const i=attrs?.POSITION;
      if(typeof i!=="number"||!Number.isSafeInteger(i)||i<0||i>=accessors.length)return false;
      const position=accessors[i];
      return position&&position.type==="VEC3"&&Number.isSafeInteger(position.count)&&position.count>0&&
        Number.isSafeInteger(position.bufferView)&&position.bufferView>=0&&position.bufferView<views.length;
    }));
  if(!references)throw fail();
  const stack:unknown[]=[doc];
  let visited=0;
  while(stack.length){
    const value=stack.pop();
    if(++visited>200_000)throw fail();
    if(!value||typeof value!=="object")continue;
    if(Object.hasOwn(value,"uri"))throw fail();
    for(const entry of Object.values(value))if(entry&&typeof entry==="object")stack.push(entry);
  }
}
const crcTable=Uint32Array.from({length:256},(_,value)=>{
  let state=value;
  for(let i=0;i<8;i++)state=state>>>1^((state&1)?0xedb88320:0);
  return state>>>0;
});
function crc32(bytes:Uint8Array,start:number,end:number) {
  let crc=-1;
  for(let cursor=start;cursor<end;cursor++)crc=crc>>>8^crcTable[(crc^bytes[cursor])&255];
  return (crc^-1)>>>0;
}
const ANCILLARY_LENGTHS:Readonly<Record<string,number>>={sRGB:1,gAMA:4,pHYs:9,cHRM:32};
export function inspectCharacterPngContainer(bytes:ArrayBuffer,width:number,height:number) {
  const raw=new Uint8Array(bytes),view=new DataView(bytes),signature=[137,80,78,71,13,10,26,10];
  const fail=()=>Error("Görüntü bildirilen ölçülerde tek kareli, durağan RGB(A) PNG olmalı.");
  if(raw.length<57||!signature.every((value,i)=>value===raw[i]))throw fail();
  let at=8, idat=false;
  const seen=new Set<string>();
  for(let count=0;count<2048&&at+12<=raw.length;count++){
    const length=view.getUint32(at),kind=ascii(raw,at+4,4),next=at+length+12;
    if(next>raw.length||view.getUint32(next-4)!==crc32(raw,at+4,next-4))throw fail();
    if(count===0) {
      if(kind!=="IHDR"||length!==13||view.getUint32(at+8)!==width||view.getUint32(at+12)!==height||
        raw[at+16]!==8||![2,6].includes(raw[at+17])||raw[at+18]||raw[at+19]||raw[at+20])throw fail();
    }else if(kind==="IDAT"){if(!length)throw fail();idat=true;}
    else if(kind==="IEND"){if(!idat||length!==0||next!==raw.length)throw fail();return;}
    else if(idat||seen.has(kind)||!Object.hasOwn(ANCILLARY_LENGTHS,kind)||ANCILLARY_LENGTHS[kind]!==length)throw fail();
    seen.add(kind);
    at=next;
  }
  throw fail();
}
export async function inspectCharacterArtifacts(
  files:readonly LocalFile[],receipt:CharacterArtifactReceipt,active:()=>boolean=()=>true,
):Promise<CharacterArtifactReview>{
  let shot:Blob|null=null,blenderVersion="";
  for(const {role,file,expected} of selectCharacterArtifactFiles(files,receipt)){
    const bytes=await source(file,expected.size,expected.name,expected.hash,active);
    if(role==="glb")inspectCharacterGlbContainer(bytes);
    if(role==="blend")blenderVersion=inspectCharacterBlendHeader(bytes);
    if(role==="goruntu"){
      inspectCharacterPngContainer(bytes,receipt.goruntu.width,receipt.goruntu.height);
      shot=new Blob([bytes],{type:"image/png"});
    }
  }
  if(!shot||typeof createImageBitmap!=="function")throw Error("Yerel tarayıcı bu durağan görüntüyü doğrulayamıyor.");
  current(active);
  const image=await createImageBitmap(shot,{colorSpaceConversion:"none",premultiplyAlpha:"none",imageOrientation:"none"});
  try {
    current(active);
    if(image.width!==receipt.goruntu.width||image.height!==receipt.goruntu.height)throw Error("Açılan görüntünün boyutu bildirimle eşleşmiyor.");
  }finally{image.close();}
  return {manifest:receipt.sha,shot,width:receipt.goruntu.width,height:receipt.goruntu.height,blenderVersion};
}

export const CHARACTER_ANGLE_REVIEW_FILE="aura-karakter-aci-inceleme.json";
export const CHARACTER_SECOND_ANGLE_FILE="uc-ceyrek.png";
const ANGLE_PROFILE="tek-karakter-iki-aci-1";
export type CharacterAngleReceipt=Readonly<{manifest:string;delivery:string;asset:Still}>;
export type CharacterAngleReview=Readonly<{shot:Blob;width:number;height:number}>;

export async function inspectCharacterAngleReceipt(
  file:LocalFile,pin:string,primary:CharacterArtifactReceipt,proof:CharacterArtifactReview,active:()=>boolean,
):Promise<CharacterAngleReceipt>{
  const manifest=marker(pin.trim());
  if(proof.manifest!==primary.sha||proof.width!==primary.goruntu.width||proof.height!==primary.goruntu.height) {
    throw Error("Önce bu yerel karakter teslimini karşılaştır.");
  }
  const bytes=await source(file,bounded(file.size,1,MANIFEST_MAX),CHARACTER_ANGLE_REVIEW_FILE,manifest,active);
  const doc=row(decodeBoundedLocalStoryObject(bytes,MANIFEST_MAX),
    ["surum","profil","karakter","oyku_sha256","teslim_sha256","uc_ceyrek"],"Yerel açı bildirimi");
  if(doc.surum!==1||doc.profil!==ANGLE_PROFILE||doc.karakter!==primary.actor||
    marker(doc.oyku_sha256)!==primary.storySha||marker(doc.teslim_sha256)!==primary.sha) {
    throw Error("Açı bildirimi karşılaştırılan karakter, öykü ve teslimle eşleşmiyor.");
  }
  const image=row(doc.uc_ceyrek,["dosya","bayt","sha256","genislik","yukseklik"],"İkinci görüntü");
  if(image.dosya!==CHARACTER_SECOND_ANGLE_FILE)throw Error("Yalnız sabit adlı üç çeyrek PNG seçilebilir.");
  const width=bounded(image.genislik,1,DIMENSION_MAX),height=bounded(image.yukseklik,1,DIMENSION_MAX);
  if(width!==proof.width||height!==proof.height)throw Error("İki açının piksel ölçüleri aynı olmalı.");
  const hash=marker(image.sha256);
  if(hash===primary.goruntu.hash)throw Error("İki açı aynı görüntü dosyası olamaz.");
  return {manifest,delivery:primary.sha,asset:{name:CHARACTER_SECOND_ANGLE_FILE,hash,
    size:bounded(image.bayt,16,CAPS.goruntu),width,height}};
}

async function stillPixels(blob:Blob,width:number,height:number,active:()=>boolean){
  current(active);
  if(typeof createImageBitmap!=="function"||typeof OffscreenCanvas!=="function") {
    throw Error("Yerel tarayıcı iki durağan görüntünün piksellerini karşılaştıramıyor.");
  }
  const image=await createImageBitmap(blob,{colorSpaceConversion:"none",premultiplyAlpha:"none",imageOrientation:"none"});
  try {
    current(active);
    if(image.width!==width||image.height!==height)throw Error("Açılan görüntünün boyutu bildirimle eşleşmiyor.");
    const canvas=new OffscreenCanvas(width,height).getContext("2d",{willReadFrequently:true});
    if(!canvas)throw Error("Yerel görüntünün pikselleri okunamadı.");
    canvas.drawImage(image,0,0);
    return canvas.getImageData(0,0,width,height).data;
  }finally{image.close();}
}

export async function inspectCharacterSecondAngle(
  file:LocalFile,receipt:CharacterAngleReceipt,primary:CharacterArtifactReview,active:()=>boolean,
):Promise<CharacterAngleReview>{
  const {name,size,hash,width,height}=receipt.asset;
  if(primary.manifest!==receipt.delivery||primary.width!==width||primary.height!==height) {
    throw Error("İkinci açı bu yerel teslimle eşleşmiyor.");
  }
  const bytes=await source(file,size,name,hash,active);
  inspectCharacterPngContainer(bytes,width,height);
  const shot=new Blob([bytes],{type:"image/png"});
  const before=await stillPixels(primary.shot,width,height,active),after=await stillPixels(shot,width,height,active);
  if(before.every((value,index)=>value===after[index]))throw Error("PNG dosyaları farklı olsa da iki açının pikselleri aynı.");
  current(active);
  return {shot,width,height};
}

export type CharacterAngleZoom=1|2|3;
export function characterAngleWindow(zoom:CharacterAngleZoom,position:number){
  const center=Number.isFinite(position)?Math.max(0,Math.min(100,position)):50;
  if(zoom===1)return {scale:1,translate:0};
  const travel=100*(1-1/zoom);
  return {scale:zoom,translate:-travel*center/100};
}

export type CharacterStillRevision=Readonly<{
  baseline:string; candidate:string; shot:Blob; width:number; height:number;
}>;

/** An independently pinned later delivery for the same selected actor and story.
 * This only verifies a selected second still, not its new model or its authorship.
 */
export async function inspectCharacterStillRevisionReceipt(
  file:LocalFile,pin:string,primary:CharacterArtifactReceipt,proof:CharacterArtifactReview,active:()=>boolean,
):Promise<CharacterArtifactReceipt>{
  if(proof.manifest!==primary.sha||proof.width!==primary.goruntu.width||proof.height!==primary.goruntu.height){
    throw Error("Önce karşılaştırmanın temel teslimini yeniden doğrula.");
  }
  const candidate=await inspectCharacterArtifactReceipt(file,pin,primary.actor,primary.storySha,active);
  if(candidate.sha===primary.sha)throw Error("Sonraki bildirim temel teslimle aynı.");
  if(candidate.goruntu.hash===primary.goruntu.hash)throw Error("Sonraki bildirim temel PNG’yi tekrar gösteriyor.");
  if(candidate.goruntu.width!==proof.width||candidate.goruntu.height!==proof.height){
    throw Error("İki sürümün görüntü ölçüleri eşit olmalı.");
  }
  current(active);
  return candidate;
}

export async function inspectCharacterStillRevision(
  file:LocalFile,candidate:CharacterArtifactReceipt,primary:CharacterArtifactReceipt,proof:CharacterArtifactReview,
  active:()=>boolean,
):Promise<CharacterStillRevision>{
  const {name,hash,width,height,size}=candidate.goruntu;
  if(proof.manifest!==primary.sha||primary.actor!==candidate.actor||primary.storySha!==candidate.storySha||
    proof.width!==width||proof.height!==height||candidate.sha===primary.sha||hash===primary.goruntu.hash){
    throw Error("Görsel düzeltme bu temel karakter teslimiyle eşleşmiyor.");
  }
  const bytes=await source(file,size,name,hash,active);
  inspectCharacterPngContainer(bytes,width,height);
  const shot=new Blob([bytes],{type:"image/png"});
  const before=await stillPixels(proof.shot,width,height,active),after=await stillPixels(shot,width,height,active);
  if(before.every((value,index)=>value===after[index])){
    throw Error("Dosya izleri farklı, ancak iki sürümün pikselleri aynı.");
  }
  current(active);
  return {baseline:primary.sha,candidate:candidate.sha,shot,width,height};
}
