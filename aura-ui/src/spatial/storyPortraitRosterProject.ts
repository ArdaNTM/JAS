import {decodeBoundedLocalStoryObject} from "./storyCostumeDraft";
import {
  digestBytes,exactRosterChoice,inspectRoster,localBytes,ROSTER_ROLE_LIMIT,stopIfStale,validRosterDigest,
  type ReviewedRoster,
} from "./storyPortraitRoster";
import {PORTRAIT_PRODUCTION_OPTION_LABELS,validPortraitOutputName,type PortraitProductionChoice} from "./storyPortraitProduction";

export const PROJECT_FILE="aura-portre-projesi.json";
export const PROJECT_PACKAGE_LIMIT=16;
const PROJECT_BYTES=184_000;
const PROFILE="yerel-portre-projesi-1";
const encoder=new TextEncoder();
const portableId=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const wire=(value:unknown)=>encoder.encode(JSON.stringify(value)+"\n");

type Verified=Awaited<ReturnType<typeof inspectRoster>>;
export type ProjectRole=Readonly<{
  karakter:string;cikti_adi:string;secenekler:PortraitProductionChoice;mekan:string;
  portre_sha256:string;izdusus_sha256:string;
}>;
export type ProjectGroup=Readonly<{
  paket:string;is_sirasi_sha256:string;oyku_sha256:string;roller:readonly ProjectRole[];
}>;
type ProjectDocument=Readonly<{surum:1;profil:typeof PROFILE;paketler:readonly ProjectGroup[]}>;
export type ProjectVolume=Readonly<{document:ProjectDocument; digest:string; roleCount:number}>;
export type ProjectDraftPackage=Readonly<{id:string;roster:ReviewedRoster}>;
export type ProjectLaunch=Readonly<{
  id:string;verified:Verified;
  originalCount:number; openedCount:number;
  origin:"ilk"|"kalan";
}>;

function row<T extends string>(input:unknown,keys:readonly T[]):Record<T,unknown>{
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).length!==keys.length
    ||!keys.every(key=>Object.hasOwn(input,key)))throw Error("Proje dizininde eksik, ek veya tanınmayan alan var.");
  return input as Record<T,unknown>;
}
function sha(field:unknown){
  if(!validRosterDigest(field))throw Error("Proje ve kaynak izleri 64 küçük onaltılık basamaktan oluşmalı.");
  return field;
}
function id(field:unknown,strict=false){
  if(typeof field!=="string"||!validPortraitOutputName(field)||(strict&&!portableId.test(field))) {
    throw Error("Paket, rol, mekân veya çıktı kısa adı geçersiz.");
  }
  return field;
}
function list(field:unknown,limit:number,message:string){
  if(!Array.isArray(field)||field.length<1||field.length>limit)throw Error(message);
  return field;
}

function readRole(value:unknown):ProjectRole{
  const item=row(value,["karakter","cikti_adi","secenekler","mekan","portre_sha256","izdusus_sha256"]);
  return Object.freeze({karakter:id(item.karakter,true),cikti_adi:id(item.cikti_adi),secenekler:exactRosterChoice(item.secenekler),
    mekan:id(item.mekan,true),portre_sha256:sha(item.portre_sha256),izdusus_sha256:sha(item.izdusus_sha256)});
}
function readGroup(value:unknown):ProjectGroup{
  const item=row(value,["paket","is_sirasi_sha256","oyku_sha256","roller"]);
  const roles=list(item.roller,ROSTER_ROLE_LIMIT,"Her paket 1–25 özgün portre işi içermeli.").map(readRole);
  return Object.freeze({paket:id(item.paket,true),is_sirasi_sha256:sha(item.is_sirasi_sha256),
    oyku_sha256:sha(item.oyku_sha256),roller:Object.freeze(roles)});
}
function document(input:unknown):ProjectDocument{
  const item=row(input,["surum","profil","paketler"]);
  if(item.surum!==1||item.profil!==PROFILE)throw Error("Bu proje dizini biçimi desteklenmiyor.");
  const groups=list(item.paketler,PROJECT_PACKAGE_LIMIT,
    "Bir yerel cilde 1–16 iş sırası paketi ekle. Daha fazlası için başka bir cilt oluştur.").map(readGroup);
  const projects=new Set<string>(), manifests=new Set<string>(), actors=new Set<string>(), outputs=new Set<string>();
  for(const group of groups){
    if(projects.has(group.paket)||manifests.has(group.is_sirasi_sha256))throw Error("Paket kısa adı ve iş sırası izi yinelenemez.");
    projects.add(group.paket);manifests.add(group.is_sirasi_sha256);
    for(const role of group.roller){
      if(actors.has(role.karakter))throw Error("Aynı kalıcı rol kimliği bu ciltte iki kez yer alamaz: "+role.karakter);
      if(outputs.has(role.cikti_adi))throw Error("Bir üretim dizininde iki rol aynı çıktı adını kullanamaz: "+role.cikti_adi);
      actors.add(role.karakter);outputs.add(role.cikti_adi);
    }
  }
  return Object.freeze({surum:1,profil:PROFILE,paketler:Object.freeze(groups)});
}
function roleSource(raw:ReviewedRoster["roles"][number]):ProjectRole {
  return {karakter:raw.actor,cikti_adi:raw.job,secenekler:raw.options,mekan:raw.room,
    portre_sha256:raw.portrait,izdusus_sha256:raw.projection};
}

export function previewProjectGroups(sources:readonly ProjectDraftPackage[]):ProjectDocument{
  for(const item of sources)if(item.roster.kind!=="taslak")throw Error("Proje dizinine yalnız ilk iş sıraları eklenebilir.");
  return document({surum:1,profil:PROFILE,paketler:sources.map(({id,roster})=>({
    paket:id,is_sirasi_sha256:roster.digest,oyku_sha256:roster.storyDigest,roller:roster.roles.map(roleSource),
  }))});
}

function createVolume(result:ProjectDocument,expected:string):ProjectVolume{
  return Object.freeze({document:result,digest:expected,roleCount:result.paketler.reduce((count,group)=>count+group.roller.length,0)});
}

export async function createProjectVolume(sources:readonly ProjectDraftPackage[],signal:AbortSignal){
  stopIfStale(signal);
  const parsed=previewProjectGroups(sources);
  const bytes=wire(parsed);
  if(bytes.length>PROJECT_BYTES)throw Error("Proje dizini boyut sınırını aşıyor; yeni bir cilt oluştur.");
  const expected=await digestBytes(bytes.buffer);
  stopIfStale(signal);
  return Object.freeze({volume:createVolume(parsed,expected),download:()=>{
    stopIfStale(signal);
    return new Blob([bytes],{type:"application/json"});
  }});
}

export async function inspectProjectVolume(file:File,pinned:string,signal:AbortSignal):Promise<ProjectVolume>{
  const expected=sha(pinned);
  // Unlike a CLI package leaf, the portable volume is only a picked JSON
  // document. Multiple volumes may be renamed without changing their pin.
  if(!file.name.toLowerCase().endsWith(".json"))throw Error("Proje cildi için yerel bir JSON dosyası seç.");
  const bytes=await localBytes(file,PROJECT_BYTES,signal);
  if(await digestBytes(bytes)!==expected)throw Error("Proje dizini beklenen SHA-256 iziyle eşleşmedi.");
  stopIfStale(signal);
  const parsed=document(decodeBoundedLocalStoryObject(bytes,PROJECT_BYTES));
  const canonical=wire(parsed);
  const observed=new Uint8Array(bytes);
  if(canonical.length!==observed.length||canonical.some((byte,index)=>byte!==observed[index])){
    throw Error("Proje dizini özgün dosya biçiminde değil. Üretim veya içe aktarma yapılmadı.");
  }
  return createVolume(parsed,expected);
}

export async function stageProjectGroup(
  groupName:string,manifest:File,pin:string,story:File,signal:AbortSignal,
):Promise<ProjectDraftPackage>{
  const group=id(groupName,true);
  const checked=await inspectRoster(manifest,pin,story,signal);
  if(checked.roster.kind!=="taslak")throw Error("Yeni cilt için ilk iş sırasını aç. Kalan dosyasını daha sonra bu pakete bağla.");
  stopIfStale(signal);
  return Object.freeze({id:group,roster:checked.roster});
}

type RemainingFiles=Readonly<{manifest:File; digest:string}>;
export async function openProjectGroup(
  volume:ProjectVolume,groupName:string,manifest:File,story:File,remaining:RemainingFiles|null,signal:AbortSignal,
):Promise<ProjectLaunch>{
  const group=volume.document.paketler.find(entry=>entry.paket===groupName);
  if(!group)throw Error("Yalnız açık proje cildindeki bir paketi seç.");
  const base=await inspectRoster(manifest,group.is_sirasi_sha256,story,signal);
  // Even a re-pinned modified project index cannot change a package's
  // authorized original choices. All reviewed role entries must match.
  if(base.roster.kind!=="taslak"||base.roster.storyDigest!==group.oyku_sha256||
    base.roster.roles.length!==group.roller.length||
    base.roster.roles.some((item,index)=>!sameRole(roleSource(item),group.roller[index]))){
    throw Error("Paketteki ilk iş sırası bu ciltteki rollerle birebir eşleşmiyor.");
  }
  let opened=base;
  if(remaining){
    const candidate=await inspectRoster(remaining.manifest,remaining.digest,story,signal);
    const child=candidate.roster;
    if(child.kind!=="kalan"||child.original!==base.roster.digest||child.storyDigest!==group.oyku_sha256||
      !child.selectedReceipts){
      throw Error("Kalan işler bu paketin ilk iş sırasından gelmiyor.");
    }
    let previous=-1;
    for(const entry of child.roles){
      const offset=group.roller.findIndex(item=>item.karakter===entry.actor);
      if(offset<=previous||!sameRole(roleSource(entry),group.roller[offset])){
        throw Error("Kalan işler ilk sıradaki aynı rolleri, ayrıntıları ve izleri korumalı.");
      }
      previous=offset;
    }
    opened=candidate;
  }
  stopIfStale(signal);
  return Object.freeze({verified:opened,id:group.paket,originalCount:group.roller.length,
    openedCount:opened.roster.roles.length,origin:remaining?"kalan":"ilk"});
}

function sameRole(a:ProjectRole,b:ProjectRole){
  return a.karakter===b.karakter&&a.cikti_adi===b.cikti_adi&&a.mekan===b.mekan&&
    a.portre_sha256===b.portre_sha256&&a.izdusus_sha256===b.izdusus_sha256&&
    a.secenekler.length===b.secenekler.length&&a.secenekler.every((key,index)=>key===b.secenekler[index]);
}

export function findProjectRoles(volume:ProjectVolume,query:string){
  const normalized=(value:string)=>value.normalize("NFKC").toLowerCase().replace(/i\u0307/gu,"i");
  const needle=normalized(query).trim().split(/\s+/u).filter(Boolean);
  if(!needle.length)return Object.freeze([]);
  if(needle.length>6||needle.some(word=>word.length>64))return Object.freeze([]);
  return Object.freeze(volume.document.paketler.flatMap(group=>group.roller.flatMap((role,index)=>{
    const searchable=[group.paket,role.karakter,role.cikti_adi,role.mekan,...role.secenekler,
      ...role.secenekler.map(option=>normalized(PORTRAIT_PRODUCTION_OPTION_LABELS[option]))];
    if(!needle.every(piece=>searchable.some(item=>item.includes(piece))))return [];
    return [Object.freeze({packageId:group.paket,order:index+1,role})];
  })));
}
