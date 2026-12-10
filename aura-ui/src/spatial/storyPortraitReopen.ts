import {PORTRAIT_PRODUCTION_OPTIONS,validPortraitApprovalId,validPortraitOutputName,
  type PortraitProductionChoice,type PortraitProductionProof,type PortraitProductionReview,
  type PortraitProductionSelection} from "./storyPortraitProduction";

export const PORTRAIT_REOPEN_FILE = "portre-yeniden-acma.json";
export const PORTRAIT_REOPEN_MAX = 2048;

export type PortraitReopenPacket = Readonly<{
  surum: 1;
  tur: "aura-yerel-portre-yeniden-acma";
  karakter: string;
  mekan: string;
  cikti_adi: string;
  oyku_izi: string;
  portre_izi: string;
  secenekler: PortraitProductionChoice|null;
  inceleme_kimligi: string;
  bildirim_izi: string;
  onizleme_izi: string;
  yerel_makbuz_izi: string|null;
}>;

const DIGEST=/^[a-f0-9]{64}(?![\s\S])/u;
const encode = new TextEncoder();
const invalid = "Bu dosya geçerli bir portre yeniden açma kaydı değil.";

function digest(value:unknown):value is string {
  return typeof value==="string"&&DIGEST.test(value);
}
function label(value:unknown):value is string {
  return typeof value==="string"&&validPortraitOutputName(value);
}
function reference(value:unknown):value is string {
  return typeof value==="string"&&validPortraitApprovalId(value);
}
function canonicalOptions(value:unknown):PortraitProductionChoice|null {
  if(value===null)return null;
  if(!Array.isArray(value)||value.length>PORTRAIT_PRODUCTION_OPTIONS.length)throw Error(invalid);
  let previous=-1;
  for(const entry of value){
    const index=PORTRAIT_PRODUCTION_OPTIONS.findIndex(option=>option===entry);
    if(index<=previous)throw Error(invalid);
    previous=index;
  }
  return Object.freeze([...value] as PortraitProductionChoice);
}
function equalOptions(a:PortraitProductionChoice|null,b:PortraitProductionChoice|null):boolean {
  if(a===null||b===null)return a===b;
  return a.length===b.length&&a.every((option,index)=>option===b[index]);
}

function validate(value:unknown):PortraitReopenPacket {
  if(!value||typeof value!=="object"||Array.isArray(value))throw Error(invalid);
  const x=value as Record<string,unknown>;
  if(Object.keys(x).length!==12||x.surum!==1||x.tur!=="aura-yerel-portre-yeniden-acma"
    ||!label(x.karakter)||!label(x.mekan)||!label(x.cikti_adi)||!digest(x.oyku_izi)||!digest(x.portre_izi)
    ||!reference(x.inceleme_kimligi)||!digest(x.bildirim_izi)||!digest(x.onizleme_izi)
    ||!(x.yerel_makbuz_izi===null||digest(x.yerel_makbuz_izi)))throw Error(invalid);
  return Object.freeze({surum:1,tur:"aura-yerel-portre-yeniden-acma",karakter:x.karakter,mekan:x.mekan,
    cikti_adi:x.cikti_adi,oyku_izi:x.oyku_izi,portre_izi:x.portre_izi,secenekler:canonicalOptions(x.secenekler),
    inceleme_kimligi:x.inceleme_kimligi,bildirim_izi:x.bildirim_izi,onizleme_izi:x.onizleme_izi,
    yerel_makbuz_izi:typeof x.yerel_makbuz_izi==="string"?x.yerel_makbuz_izi:null});
}

function serialize(packet:PortraitReopenPacket):Uint8Array<ArrayBuffer> {
  return encode.encode(JSON.stringify(packet)+"\n");
}

export function makePortraitReopenFile(
  review:PortraitProductionReview, proof:PortraitProductionProof,
):Uint8Array<ArrayBuffer> {
  const x=review.selection;
  if(!equalOptions(x.options??null,proof.options??null)||
    (x.expectedPreview!==undefined&&x.expectedPreview!==proof.preview))throw Error(invalid);
  return serialize(validate({surum:1,tur:"aura-yerel-portre-yeniden-acma",karakter:x.actor,mekan:x.room,
    cikti_adi:x.job,oyku_izi:x.storySha,portre_izi:x.portraitSha,secenekler:x.options??null,
    inceleme_kimligi:review.approval,bildirim_izi:proof.manifest,onizleme_izi:proof.preview,
    yerel_makbuz_izi:proof.receiptDigest??null}));
}

export function parsePortraitReopenFile(raw:ArrayBuffer):PortraitReopenPacket {
  if(!raw.byteLength||raw.byteLength>PORTRAIT_REOPEN_MAX)throw Error(invalid);
  let result:PortraitReopenPacket;
  try {
    result=validate(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));
  } catch { throw Error(invalid); }
  // An exact canonical round trip rules out duplicate members, alternate
  // spelling/ordering, BOM, ignored fields, and appended data.
  const source=new Uint8Array(raw), expected=serialize(result);
  if(source.length!==expected.length||!source.every((value,index)=>value===expected[index]))throw Error(invalid);
  return result;
}

export async function inspectPortraitReopenFile(file:File, signal:AbortSignal):Promise<PortraitReopenPacket> {
  if(file.name!==PORTRAIT_REOPEN_FILE||file.size<1||file.size>PORTRAIT_REOPEN_MAX)throw Error(invalid);
  if(signal.aborted)throw Error("Yerel dosya seçimi bırakıldı.");
  let bytes:ArrayBuffer;
  try { bytes=await file.arrayBuffer(); }
  catch { throw Error("Yeniden açma dosyası okunamadı."); }
  if(signal.aborted)throw Error("Yerel dosya seçimi bırakıldı.");
  if(bytes.byteLength!==file.size)throw Error("Yerel dosya okuma sırasında değişti.");
  return parsePortraitReopenFile(bytes);
}

export function matchesPortraitReopenSelection(packet:PortraitReopenPacket,x:PortraitProductionSelection):boolean {
  return packet.karakter===x.actor&&packet.mekan===x.room&&packet.cikti_adi===x.job
    &&packet.oyku_izi===x.storySha&&packet.portre_izi===x.portraitSha
    &&equalOptions(packet.secenekler,x.options??null)
    &&(x.expectedPreview===undefined||packet.onizleme_izi===x.expectedPreview);
}

export function matchesPortraitReopenProof(
  packet:PortraitReopenPacket, review:PortraitProductionReview, proof:PortraitProductionProof,
):boolean {
  return matchesPortraitReopenSelection(packet,review.selection)&&packet.inceleme_kimligi===review.approval
    &&packet.bildirim_izi===proof.manifest&&packet.onizleme_izi===proof.preview
    &&packet.yerel_makbuz_izi===(proof.receiptDigest??null)
    &&equalOptions(packet.secenekler,proof.options??null);
}
