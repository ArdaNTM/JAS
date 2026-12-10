import {decodeBoundedLocalStoryObject} from "./storyCostumeDraft";
import {inspectCharacterGlbContainer} from "./singleCharacterArtifactReview";

export const DERIN_SKIN_STUDY_ASSET = Object.freeze({
  receipt:"0c880dcef01e354553488ff33af48e031e71d29b6c9788d7b478be18e622bd28",
  glb:"de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc",
  size:30_608_212,
});
export const DERIN_SKIN_STUDY_REFERENCE = Object.freeze({
  glb:"f3684b516cf5b6858c010ac33497713bd8fb2eaad06aa45d9c561600c8cd72c2",
  size:25_025_460,
});

const MATERIAL="Derin • düzenlenebilir insan anatomisi.body";
const REFERENCE_IMAGES={
  baseColorTexture:{length:3_810_424,dimension:2048,sha:"39c505ca224387bef0b20cd2bf513c3997c27c7e7434447228c9991b87cb8d01"},
  metallicRoughnessTexture:{length:1_087_567,dimension:1024,sha:"f2890f1618533cf6bb74c6067948b27289ee1cc91b239cc774fa65dd2deeecc0"},
} as const;
const MODES=["onceki","renk","puruz","birlikte"] as const;
export type DerinSkinMode=typeof MODES[number];
type Channel=keyof typeof REFERENCE_IMAGES;
type LocalFile=Pick<File,"name"|"size"|"arrayBuffer">;
export type DerinReferenceImages=Readonly<{color:ImageBitmap;roughness:ImageBitmap;close:()=>void}>;

export const DERIN_SKIN_MODE_NAMES:Readonly<Record<DerinSkinMode,string>>=Object.freeze({
  onceki:"Önceki malzeme",renk:"Yalnız renk",puruz:"Yalnız pürüz",birlikte:"Renk ve pürüz",
});
export function derinSkinChannels(mode:unknown){
  if(typeof mode!=="string"||!MODES.includes(mode as DerinSkinMode))return null;
  return {color:mode==="renk"||mode==="birlikte",roughness:mode==="puruz"||mode==="birlikte"};
}
const rejected=()=>Error("Önceki çizimi düzeltilmiş Derin’in tam GLB’si gerekli.");
const invalid=()=>Error("Önceki cildin iki gömülü dokusu doğrulanamadı.");

async function digest(bytes:ArrayBuffer,signal:AbortSignal){
  signal.throwIfAborted();
  if(!globalThis.crypto?.subtle)throw rejected();
  const sha=await crypto.subtle.digest("SHA-256",bytes);
  signal.throwIfAborted();
  return [...new Uint8Array(sha)].map(value=>value.toString(16).padStart(2,"0")).join("");
}
type Row=Record<string,unknown>;
function object(value:unknown):Row{
  if(!value||typeof value!=="object"||Array.isArray(value))throw invalid();
  return value as Row;
}
function item(rows:unknown,index:unknown){
  if(!Array.isArray(rows)||typeof index!=="number"||!Number.isSafeInteger(index)||index<0||index>=rows.length)throw invalid();
  return object(rows[index]);
}
function number(value:unknown) {
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<0)throw invalid();
  return value;
}

async function verifiedReferenceFile(file:LocalFile,signal:AbortSignal){
  signal.throwIfAborted();
  if(file.name!=="karakter.glb"||file.size!==DERIN_SKIN_STUDY_REFERENCE.size)throw rejected();
  const data=await file.arrayBuffer();
  signal.throwIfAborted();
  if(data.byteLength!==file.size||await digest(data,signal)!==DERIN_SKIN_STUDY_REFERENCE.glb)throw rejected();
  inspectCharacterGlbContainer(data);
  return data;
}

function readEmbeddedSkinChannels(raw:ArrayBuffer){
  const length=new DataView(raw).getUint32(12,true),start=28+length;
  const gltf=decodeBoundedLocalStoryObject(raw.slice(20,20+length),2_000_000);
  if(!Array.isArray(gltf.materials))throw invalid();
  const found=gltf.materials.filter(row=>object(row).name===MATERIAL);
  if(found.length!==1||found[0].alphaMode!=="OPAQUE")throw invalid();
  const pbr=object(found[0].pbrMetallicRoughness);
  const channel=(key:Channel)=>{
    const property=object(pbr[key]);
    if(Object.keys(property).some(k=>k!=="index"&&k!=="texCoord")||number(property.texCoord??0)!==0)throw invalid();
    const texture=item(gltf.textures,property.index);
    if(Object.keys(texture).some(k=>!["name","sampler","source"].includes(k)))throw invalid();
    const image=item(gltf.images,texture.source);
    if(image.mimeType!=="image/png"||Object.hasOwn(image,"uri"))throw invalid();
    const view=item(gltf.bufferViews,image.bufferView),offset=number(view.byteOffset??0);
    if(view.buffer!==0||view.byteLength!==REFERENCE_IMAGES[key].length||start+offset+REFERENCE_IMAGES[key].length>raw.byteLength)throw invalid();
    return raw.slice(start+offset,start+offset+REFERENCE_IMAGES[key].length);
  };
  return [channel("baseColorTexture"),channel("metallicRoughnessTexture")] as const;
}

async function decodeReference(bytes:ArrayBuffer,stamp:{sha:string;dimension:number},signal:AbortSignal){
  if(await digest(bytes,signal)!==stamp.sha||typeof createImageBitmap!=="function")throw invalid();
  const image=await createImageBitmap(new Blob([bytes],{type:"image/png"}),{
    colorSpaceConversion:"none",premultiplyAlpha:"none",imageOrientation:"none",
  });
  if(signal.aborted||image.width!==stamp.dimension||image.height!==stamp.dimension){
    image.close();
    signal.throwIfAborted();
    throw invalid();
  }
  return image;
}

export async function readDerinReferenceImages(file:LocalFile,signal:AbortSignal):Promise<DerinReferenceImages> {
  const [a,b]=readEmbeddedSkinChannels(await verifiedReferenceFile(file,signal));
  let color:ImageBitmap|undefined,roughness:ImageBitmap|undefined;
  try {
    color=await decodeReference(a,REFERENCE_IMAGES.baseColorTexture,signal);
    roughness=await decodeReference(b,REFERENCE_IMAGES.metallicRoughnessTexture,signal);
    signal.throwIfAborted();
    const c=color,r=roughness;
    let closed=false;
    return {color:c,roughness:r,close(){
      if(closed)return;
      closed=true;
      c.close();r.close();
    }};
  } catch(error) {
    color?.close();roughness?.close();
    throw error;
  }
}
