export const FIGURES = {
  "saha-ceketi": { title: "Saha ceketi", shoes: "Yürüyüş botu" },
  "atolye-onlugu": { title: "Atölye önlüğü", shoes: "Atölye ayakkabısı" },
  "gozlem-pelerini": { title: "Gözlem pelerini", shoes: "Yağmur çizmesi" },
} as const;
export const FINISHES = {"kanvas":"Kanvas","kece":"Keçe","mumlu-kumas":"Mumlu kumaş"} as const;
export const STITCHES = {"yalin":"Yalın","cift-dikis":"Çift dikiş","baklava":"Baklava dikişi"} as const;
export const STORY_CAST_BATCH = 25;
export const STORY_LIMIT=32_768, PLAN_LIMIT=12_288;
export type Costume = Readonly<{
  karakter: string; kiyafet: keyof typeof FIGURES; kumas: keyof typeof FINISHES;
  ana_renk: string; ayrinti_rengi: string; desen: keyof typeof STITCHES;
}>;
export type CostumeStory = Readonly<{title: string; cast: readonly CostumeActor[];}>;
export type CostumeActor = Readonly<{id: string; name: string; role: string; location: string;
  defaultCut: Costume["kiyafet"]; outer: string; edge: string;}>;
const ID=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/;
export const COLOR=/^#[0-9A-F]{6}(?![\s\S])/;
type Obj=Record<string,unknown>;
const motif= (v: unknown): v is Costume["desen"]=>typeof v==="string"&&Object.hasOwn(STITCHES,v);
const cut=(v:unknown): v is Costume["kiyafet"]=>typeof v==="string"&&Object.hasOwn(FIGURES,v);
const finish=(v:unknown): v is Costume["kumas"]=>typeof v==="string"&&Object.hasOwn(FINISHES,v);
const id=(v:unknown): v is string=>typeof v==="string"&&ID.test(v);
const color=(v:unknown): v is string=>typeof v==="string"&&COLOR.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=max&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v);
const exact=(v:Obj,names:string[])=>Object.keys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k));
const schema=()=>Error("Dosya AURA'nın yerel öykü veya kıyafet planı biçimine uymuyor.");
function obj(v:unknown):Obj {
  if(v===null||typeof v!=="object"||Array.isArray(v)) throw schema();
  return v as Obj;
}
function decode(bytes:ArrayBuffer,limit:number):Obj {
  if(!bytes.byteLength||bytes.byteLength>limit) throw Error("Dosya boş veya boyut sınırını aşıyor.");
  let source:string, parsed:unknown;
  try {source=new TextDecoder("utf-8",{fatal:true}).decode(bytes); parsed=JSON.parse(source);} catch {
    throw Error("Dosya geçerli UTF-8 JSON biçiminde olmalı.");
  }
  const tokens=source.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/gu)||[];
  const scopes:(Set<string>|null)[]=[];
  for(const [index,token] of tokens.entries()) {
    if(token==="{") scopes.push(new Set());
    else if(token==="[") scopes.push(null);
    else if(token==="}"||token==="]") scopes.pop();
    else if(token.startsWith('"')&&tokens[index+1]===":") {
      const field:string=JSON.parse(token), keys=scopes.at(-1);
      if(!keys||keys.has(field)) throw Error("Dosyada yinelenen bir alan var.");
      keys.add(field);
    }
  }
  return obj(parsed);
}

export { decode as decodeBoundedLocalStoryObject };

const defaultCuts:Readonly<Record<string,Costume["kiyafet"]>>={
  entry:"saha-ceketi", workshop:"atolye-onlugu", roof:"gozlem-pelerini",
};
const defaultColors:Readonly<Record<Costume["kiyafet"], readonly [string,string]>>={
  "saha-ceketi":["#395D4C","#C09E57"],"atolye-onlugu":["#97564A","#CD995F"],"gozlem-pelerini":["#415282","#8BAABD"],
};
function readLocalStory(bytes:ArrayBuffer,packageBound:boolean):CostumeStory {
  const data=decode(bytes,STORY_LIMIT);
  if(!text(data.title,100)||!Array.isArray(data.locations)||!data.locations.length||
      !Array.isArray(data.characters)||!data.characters.length||
      (packageBound&&(data.locations.length>3||data.characters.length>STORY_CAST_BATCH))) throw schema();
  const sites=new Map<string,{name:string; cut: Costume["kiyafet"]}>();
  for(const row of data.locations.map(obj)) {
    if(!id(row.id)||typeof row.kind!=="string"||!Object.hasOwn(defaultCuts,row.kind)||!text(row.label,100)||sites.has(row.id)) throw schema();
    sites.set(row.id,{name:row.label,cut:defaultCuts[row.kind]});
  }
  const seen=new Set<string>();
  const cast=data.characters.map((value:unknown):CostumeActor=>{
    const row=obj(value);
    if(!id(row.id)||seen.has(row.id)||!text(row.name,90)||!text(row.role,180)||!id(row.location)) throw schema();
    const site=sites.get(row.location);
    if(!site) throw schema();
    seen.add(row.id);
    const [outer,edge]=defaultColors[site.cut];
    return {id:row.id,name:row.name,role:row.role,location:site.name,defaultCut:site.cut,outer,edge};
  });
  return {title:data.title,cast};
}
export function readCostumeStory(bytes:ArrayBuffer):CostumeStory {
  return readLocalStory(bytes,true);
}

/** A portrait job views the byte-bounded story, but sends one selected design. */
export function readPortraitStory(bytes:ArrayBuffer):CostumeStory {
  return readLocalStory(bytes,false);
}

export function contrast(a:string,b:string) {
  return [1,3,5].reduce((sum,i)=>sum+Math.abs(Number.parseInt(a.slice(i,i+2),16)-Number.parseInt(b.slice(i,i+2),16)),0);
}
export function validateCostumes(payload:unknown,story:CostumeStory) {
  const doc=obj(payload);
  if(!exact(doc,["surum","kiyafetler"])||doc.surum!==1||!Array.isArray(doc.kiyafetler)||!doc.kiyafetler.length||doc.kiyafetler.length>STORY_CAST_BATCH) throw schema();
  const people=new Set(story.cast.map(actor=>actor.id)), seen=new Set<string>();
  const list=doc.kiyafetler.map((value:unknown): Costume=>{
    const part=obj(value);
    if(!exact(part,["karakter","kiyafet","kumas","ana_renk","ayrinti_rengi","desen"])||
        !id(part.karakter)||!people.has(part.karakter)||seen.has(part.karakter)) throw Error("Kıyafetler öyküdeki farklı karakterlere ait olmalı.");
    if(!cut(part.kiyafet)||!finish(part.kumas)||!motif(part.desen)) throw Error("Kıyafet biçimi, kumaş veya dikiş deseni desteklenmiyor.");
    if(!color(part.ana_renk)||!color(part.ayrinti_rengi)) throw Error("Renkleri #093A54 gibi altı haneli büyük harfli kodla belirt.");
    if(part.desen!=="yalin"&&contrast(part.ana_renk,part.ayrinti_rengi)<72)
      throw Error("Görünür bir dikiş için ana ve ayrıntı renklerini birbirinden ayır.");
    seen.add(part.karakter);
    return {karakter:part.karakter,kiyafet:part.kiyafet,kumas:part.kumas,ana_renk:part.ana_renk,ayrinti_rengi:part.ayrinti_rengi,desen:part.desen};
  });
  const byId=new Map(list.map(row=>[row.karakter,row]));
  return story.cast.flatMap(actor=>{const row=byId.get(actor.id); return row?[row]:[];});
}
export function decodeCostumePlan(bytes:ArrayBuffer,story:CostumeStory) {
  return validateCostumes(decode(bytes,PLAN_LIMIT),story);
}
export async function makeCostumeReceipt(values:readonly Costume[],story:CostumeStory,source:ArrayBuffer) {
  if(!globalThis.crypto?.subtle) throw Error("Kıyafet izini güvenli bir AURA oturumunda hesapla.");
  const parts=validateCostumes({surum:1,kiyafetler:values},story);
  const bytes=new TextEncoder().encode(JSON.stringify({surum:1,kiyafetler:parts},null,2)+"\n");
  if(bytes.length>PLAN_LIMIT) throw schema();
  const hash=async(data:BufferSource)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),
    byte=>byte.toString(16).padStart(2,"0")).join("");
  const [storySha,planSha]=await Promise.all([hash(source),hash(bytes)]);
  return {storySha,planSha,bytes};
}
export function seed(actor:CostumeActor):Costume {
  return {karakter:actor.id,kiyafet:actor.defaultCut,kumas:"kanvas",ana_renk:actor.outer,ayrinti_rengi:actor.edge,desen:"yalin"};
}
