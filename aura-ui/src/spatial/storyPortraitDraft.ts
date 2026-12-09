import {COLOR,STORY_CAST_BATCH,decodeBoundedLocalStoryObject,type CostumeActor,type CostumeStory} from "./storyCostumeDraft";

export const FACE_NAMES={oval:"Oval",koseli:"Köşeli",ince:"İnce"} as const;
export const HAIR_NAMES={"yana-taranmis":"Yana taranmış","duz-kisa":"Düz kısa",katli:"Katlı"} as const;
export const BROW_NAMES={dogal:"Doğal",duz:"Düz",kemerli:"Kemerli"} as const;
export const TEXTURE_NAMES={duz:"Düz",dalgali:"Dalgalı",kivircik:"Kıvırcık"} as const;
export const PART_NAMES={orta:"Orta",sol:"Sol",sag:"Sağ"} as const;
export const VOLUMES=[85,95,105,115,125] as const;
export const LOCK_COUNTS={duz:32,dalgali:40,kivircik:48} as const;
export const PORTRAIT_LIMIT=16_384;
export const PORTRAIT_OPTIONS_LIMIT=8192;

export type Portrait=Readonly<{
  karakter:string;yuz:keyof typeof FACE_NAMES;sac:keyof typeof HAIR_NAMES;kas:keyof typeof BROW_NAMES;
  sac_rengi:string;iris_rengi:string;
}>;
export type Haircraft=Readonly<{
  sac_dokusu:keyof typeof TEXTURE_NAMES;sac_ayrimi:keyof typeof PART_NAMES;sac_hacmi:typeof VOLUMES[number];
}>;
export type PortraitRow=Portrait&Partial<Haircraft>;
export type PortraitPlan=Readonly<{surum:1|2;portreler:readonly PortraitRow[]}>;
const BASE=["karakter","yuz","sac","kas","sac_rengi","iris_rengi"];
const DETAIL=["sac_dokusu","sac_ayrimi","sac_hacmi"];
type Row=Record<string,unknown>;
const incompatible=()=>Error("Dosya AURA'nın yerel portre planı biçimine uymuyor.");
function row(value:unknown):Row {
  if(!value||typeof value!=="object"||Array.isArray(value))throw incompatible();
  return value as Row;
}
function exact(value:Row,keys:string[]){return Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));}
function contains<T extends object>(list:T,value:unknown):value is Extract<keyof T,string>{
  return typeof value==="string"&&Object.hasOwn(list,value);
}
function rgb(value:unknown):value is string{return typeof value==="string"&&COLOR.test(value);}
function linearChannel(value:number){return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;}
export function irisTooLight(value:string){
  return [1,3,5].reduce((sum,i)=>sum+linearChannel(Number.parseInt(value.slice(i,i+2),16)/255),0)>1.82;
}

export function validatePortraitPlan(data:unknown,story:CostumeStory):PortraitPlan{
  const doc=row(data);
  if(!exact(doc,["surum","portreler"])||(doc.surum!==1&&doc.surum!==2)||!Array.isArray(doc.portreler)||
     doc.portreler.length<1||doc.portreler.length>Math.min(story.cast.length,STORY_CAST_BATCH))throw incompatible();
  const version=doc.surum;
  const keys=version===2?[...BASE,...DETAIL]:BASE;
  const allowed=new Set(story.cast.map(actor=>actor.id)), observed=new Map<string,PortraitRow>();
  for(const value of doc.portreler){
    const part=row(value);
    if(!exact(part,keys))throw Error("Her portre yalnız sürümündeki desteklenen alanları içerir.");
    const {karakter,yuz,sac,kas,sac_rengi,iris_rengi,sac_dokusu,sac_ayrimi,sac_hacmi}=part;
    if(typeof karakter!=="string"||!allowed.has(karakter)||observed.has(karakter))
      throw Error("Her portre öyküde bulunan farklı bir karaktere ait olmalı.");
    if(!contains(FACE_NAMES,yuz)||!contains(HAIR_NAMES,sac)||!contains(BROW_NAMES,kas))
      throw Error("Yüz, saç kesimi veya kaş biçimi desteklenmiyor.");
    if(!rgb(sac_rengi)||!rgb(iris_rengi))throw Error("Saç ve iris renklerini #093A54 gibi altı haneli büyük harfli kodla belirt.");
    if(irisTooLight(iris_rengi))throw Error("İris için daha koyu bir renk seç; göz bebeği belirgin kalmalı.");
    const base={karakter,yuz,sac,kas,sac_rengi,iris_rengi};
    if(version===2){
      if(!contains(TEXTURE_NAMES,sac_dokusu)||!contains(PART_NAMES,sac_ayrimi)||
         !VOLUMES.includes(sac_hacmi as Haircraft["sac_hacmi"]))
        throw Error("Saç dokusu düz/dalgalı/kıvırcık, ayrım orta/sol/sağ, hacim 85–125 (10 adımlı) olmalı.");
      observed.set(karakter,{...base,sac_dokusu,sac_ayrimi,sac_hacmi:sac_hacmi as Haircraft["sac_hacmi"]});
    }else{
      observed.set(karakter,base);
    }
  }
  return {surum:version,portreler:story.cast.flatMap(actor=>observed.has(actor.id)?[observed.get(actor.id)!]:[])};
}

export function decodePortraitPlan(bytes:ArrayBuffer,story:CostumeStory){
  return validatePortraitPlan(decodeBoundedLocalStoryObject(bytes,PORTRAIT_LIMIT),story);
}

const NATIVE_ACTOR_ID=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/;

export function eligiblePortraitActors(plan:PortraitPlan, chosen:readonly string[]):string[] {
  const selected=new Set(chosen);
  return plan.portreler.map(row=>row.karakter).filter(id=>selected.has(id)&&NATIVE_ACTOR_ID.test(id));
}

export function eligibleDetailedIrisActors(plan:PortraitPlan, chosen:readonly string[]):string[] {
  return plan.surum===2 ? eligiblePortraitActors(plan,chosen) : [];
}

function checkedNativeArgs(option:"--ayrintili-iris"|"--bakis"|"--kas-mimigi"|"--goz-ifadesi",valid:readonly string[],chosen:readonly string[],failure:string) {
  if(valid.length!==chosen.length||new Set(chosen).size!==chosen.length)throw Error(failure);
  return valid.map(id=>`${option} ${id}`).join(" ");
}

export function detailedIrisNativeOptions(plan:PortraitPlan, chosen:readonly string[]):string {
  return checkedNativeArgs("--ayrintili-iris",eligibleDetailedIrisActors(plan,chosen),chosen,
    "Ayrıntılı iris için düzenlenmiş, farklı Sürüm 2 portreleri seç.");
}

export function gazeNativeOptions(plan:PortraitPlan, chosen:readonly string[]):string {
  return checkedNativeArgs("--bakis",eligiblePortraitActors(plan,chosen),chosen,
    "Yatay bakış için bu öyküde düzenlenmiş farklı portreler seç.");
}

export function browNativeOptions(plan:PortraitPlan, chosen:readonly string[]):string {
  return checkedNativeArgs("--kas-mimigi",eligiblePortraitActors(plan,chosen),chosen,
    "Kaş mimiği için bu öyküde düzenlenmiş farklı portreler seç.");
}

export function lidNativeOptions(plan:PortraitPlan, chosen:readonly string[]):string {
  return checkedNativeArgs("--goz-ifadesi",eligiblePortraitActors(plan,chosen),chosen,
    "Göz açıklığı için bu öyküde düzenlenmiş farklı portreler seç.");
}

export function eligibleFaceCraftActors(plan:PortraitPlan,chosen:readonly string[]):string[] {
  return plan.surum===2?eligiblePortraitActors(plan,chosen):[];
}

export function validatedFaceCraftActors(plan:PortraitPlan,chosen:readonly string[]):string[] {
  const valid=eligibleFaceCraftActors(plan,chosen);
  if(valid.length!==chosen.length||new Set(chosen).size!==chosen.length){
    throw Error("Yüz işçiliği için düzenlenmiş, farklı Sürüm 2 portreleri seç.");
  }
  return valid;
}

export type PortraitOptionSelection=Readonly<{
  irisActors:readonly string[];gazeActors:readonly string[];browActors:readonly string[];
  lidActors:readonly string[];faceActors:readonly string[];
}>;

type PortraitSource=Readonly<{storySha:string;planSha:string}>;
const SOURCE_HASH=/^[a-f0-9]{64}(?![\s\S])/u;
const COMMON_OPTIONS=["surum","oyku_sha256","portre_sha256","ayrintili_iris","yatay_bakis","kas_mimigi"];
const keysByOptionsVersion={
  1:COMMON_OPTIONS,
  2:[...COMMON_OPTIONS,"goz_ifadesi"],
  3:[...COMMON_OPTIONS,"goz_ifadesi","yuz_isciligi"],
} as const;

/** Import choices back into a draft without treating the file as authority.
 * The current review must already identify the exact portrait and story
 * bytes; importing clears its display receipt, even if the choices match.
 */
export function decodePortraitOptionsDraft(bytes:ArrayBuffer,plan:PortraitPlan,source:PortraitSource):PortraitOptionSelection {
  const input=row(decodeBoundedLocalStoryObject(bytes,PORTRAIT_OPTIONS_LIMIT));
  const version=input.surum;
  if((version!==1&&version!==2&&version!==3)||!exact(input,[...keysByOptionsVersion[version]])){
    throw Error("Portre seçeneklerinde geçerli Sürüm 1, 2 veya 3 alanlarını kullan.");
  }
  if(!SOURCE_HASH.test(source.storySha)||!SOURCE_HASH.test(source.planSha)||
    input.oyku_sha256!==source.storySha||input.portre_sha256!==source.planSha){
    throw Error("Seçenekler bu öykü ve incelenen portre planına ait değil.");
  }
  function chosen(key:string,check:(draft:PortraitPlan,ids:readonly string[])=>unknown,required:boolean):string[]{
    if(!Object.hasOwn(input,key)){
      if(!required)return [];
      throw Error("Bir portre seçenek grubu eksik.");
    }
    const ids=input[key];
    if(!Array.isArray(ids)||ids.length>plan.portreler.length||ids.some(id=>typeof id!=="string")){
      throw Error("Seçeneklere yalnız yerel portre kimliklerini ekle.");
    }
    check(plan,ids);
    return eligiblePortraitActors(plan,ids);
  }
  const picked={
    irisActors:chosen("ayrintili_iris",detailedIrisNativeOptions,true),
    gazeActors:chosen("yatay_bakis",gazeNativeOptions,true),
    browActors:chosen("kas_mimigi",browNativeOptions,true),
    lidActors:chosen("goz_ifadesi",lidNativeOptions,version>=2),
    faceActors:chosen("yuz_isciligi",validatedFaceCraftActors,version===3),
  };
  if((version===2&&!picked.lidActors.length)||(version===3&&!picked.faceActors.length)
    ||!Object.values(picked).some(values=>values.length)){
    throw Error("Bu seçenek sürümünde gerekli karakter seçimi boş olamaz.");
  }
  return picked;
}

/** Rendering options travel separately from the unchanged, approved portrait JSON. */
export async function makePortraitReceipt(draft:PortraitPlan,story:CostumeStory,origin:ArrayBuffer,
  irisActors:readonly string[]=[],gazeActors:readonly string[]=[],browActors:readonly string[]=[],lidActors:readonly string[]=[],
  faceActors:readonly string[]=[]){
  if(!globalThis.crypto?.subtle)throw Error("Portre izini güvenli bir AURA oturumunda hesapla.");
  const validated=validatePortraitPlan(draft,story);
  const irisOptions=detailedIrisNativeOptions(validated,irisActors);
  const gazeOptions=gazeNativeOptions(validated,gazeActors);
  const browOptions=browNativeOptions(validated,browActors);
  const lidOptions=lidNativeOptions(validated,lidActors);
  const faceOptions=validatedFaceCraftActors(validated,faceActors);
  const bytes=new TextEncoder().encode(JSON.stringify(validated,null,2)+"\n");
  if(bytes.length>PORTRAIT_LIMIT)throw incompatible();
  const sha=async(raw:BufferSource)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),
    n=>n.toString(16).padStart(2,"0")).join("");
  const [storySha,planSha]=await Promise.all([sha(origin),sha(bytes)]);
  const options = irisOptions||gazeOptions||browOptions||lidOptions||faceOptions.length ? {
    surum:faceOptions.length?3:lidOptions?2:1, oyku_sha256:storySha, portre_sha256:planSha,
    ayrintili_iris:eligibleDetailedIrisActors(validated,irisActors),
    yatay_bakis:eligiblePortraitActors(validated,gazeActors),
    kas_mimigi:eligiblePortraitActors(validated,browActors),
    ...(lidOptions||faceOptions.length?{goz_ifadesi:eligiblePortraitActors(validated,lidActors)}:{}),
    ...(faceOptions.length?{yuz_isciligi:faceOptions}:{}),
  } : null;
  const optionsBytes = options ? new TextEncoder().encode(JSON.stringify(options,null,2)+"\n") : null;
  if(optionsBytes&&optionsBytes.length>PORTRAIT_OPTIONS_LIMIT)throw Error("Yerel portre seçenekleri dosya sınırını aşıyor.");
  const optionsSha = optionsBytes ? await sha(optionsBytes) : null;
  return {bytes,storySha,planSha,irisOptions,gazeOptions,browOptions,lidOptions,faceOptions,optionsBytes,optionsSha};
}

export const START_HAIR:Haircraft={sac_dokusu:"duz",sac_ayrimi:"orta",sac_hacmi:105};

export function seedPortrait(actor:CostumeActor,version:1|2):PortraitRow{
  return {karakter:actor.id,yuz:"oval",sac:"duz-kisa",kas:"dogal",sac_rengi:"#392C29",iris_rengi:"#35686B",
    ...(version===2?START_HAIR:{})};
}

export function migratePortraits(draft:PortraitPlan):PortraitPlan{
  if(draft.surum===2)return draft;
  return {surum:2,portreler:draft.portreler.map(part=>({...part,...START_HAIR}))};
}

const DRAFT_FACES=["oval","koseli","ince"] as const;
const DRAFT_HAIR=["duz-kisa","katli","yana-taranmis"] as const;
const DRAFT_BROWS=["dogal","duz","kemerli"] as const;
const DRAFT_TONES = [
  ["#30231D","#55706A"],["#473024","#6B573D"],["#2B2527","#42576B"],["#574238","#70533E"],
  ["#5A382F","#5C6D54"],["#383640","#365768"],["#664C3E","#77664F"],["#3B2924","#4D695E"],
] as const;
const DRAFT_TEXTURES=["duz","dalgali","kivircik"] as const;
const DRAFT_PARTS=["orta","sol","sag"] as const;

/** Stable draft choices for original fictional IDs, independent of names,
 * professions, locales and position in the package. Existing art is never
 * regenerated or inferred from the source story's people.
 */
function portraitDraftSeed(id:string,channel:number):number {
  let bits=(0x811c9dc5 ^ Math.imul(channel,0x9e3779b9))>>>0;
  for(let i=0;i<id.length;i++)bits=Math.imul(bits^id.charCodeAt(i),0x01000193);
  bits=Math.imul(bits^(bits>>>16),0x7feb352d);
  bits=Math.imul(bits^(bits>>>15),0x846ca68b);
  return (bits^(bits>>>16))>>>0;
}

function variedBatchPortrait(actor:CostumeActor,version:1|2):PortraitRow {
  const tones=DRAFT_TONES[portraitDraftSeed(actor.id,4)%DRAFT_TONES.length];
  const base={
    karakter:actor.id,
    yuz:DRAFT_FACES[portraitDraftSeed(actor.id,1)%DRAFT_FACES.length],
    sac:DRAFT_HAIR[portraitDraftSeed(actor.id,2)%DRAFT_HAIR.length],
    kas:DRAFT_BROWS[portraitDraftSeed(actor.id,3)%DRAFT_BROWS.length],
    sac_rengi:tones[0],iris_rengi:tones[1],
  };
  if(version===1)return base;
  return {...base,
    sac_dokusu:DRAFT_TEXTURES[portraitDraftSeed(actor.id,5)%DRAFT_TEXTURES.length],
    sac_ayrimi:DRAFT_PARTS[portraitDraftSeed(actor.id,6)%DRAFT_PARTS.length],
    sac_hacmi:VOLUMES[portraitDraftSeed(actor.id,7)%VOLUMES.length],
  };
}

/** Fill only the missing rows of the explicit local batch. A historic plan
 * stays historic until the separate migration control is used. */
export function fillMissingPortraits(plan:PortraitPlan,story:CostumeStory):PortraitPlan {
  const current=plan.portreler.length?validatePortraitPlan(plan,story):plan;
  const custom=new Map(current.portreler.map(row=>[row.karakter,row]));
  if(custom.size===story.cast.length)return plan;
  return validatePortraitPlan({surum:current.surum,
    portreler:story.cast.map(actor=>custom.get(actor.id)??variedBatchPortrait(actor,current.surum))},story);
}
