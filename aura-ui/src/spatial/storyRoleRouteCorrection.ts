/** A local note bridges two review screens. It contains no runnable route or permission. */
import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import type { CheckedStoryProject } from "./storyProjectPackages";
import { inspectProjectPassage, integerWithin, passageActors, PROJECT_PASSAGE_BOUNDS, type PassageSide, type ProjectPassageDraft } from "./storyProjectPassage";
import type { RoleRouteAudit } from "./storyRoleRouteAudit";

export const ROLE_ROUTE_CORRECTION_FILE="aura-rota-duzeltme-notu.json";
export const ROLE_ROUTE_CORRECTION_BYTES=8*1024;
type Row=Record<string,unknown>;
const PROFILE="yerel-rota-duzeltme-notu-1";
const SHA=/^[a-f0-9]{64}(?![\s\S])/u;
const KEY=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const SLICE=/^p(?!0000)([0-9]{4})-([a-z][a-z0-9-]{0,31})(?![\s\S])/u;
type AuditPoint=RoleRouteAudit["edges"][number]["departure"];

function row(raw:unknown,keys:readonly string[],label:string):Row {
  if(typeof raw!=="object"||raw===null||Array.isArray(raw)||Object.keys(raw).length!==keys.length
    ||keys.some(key=>!Object.hasOwn(raw,key)))throw Error(label+": beklenmeyen veya eksik alan var.");
  return raw as Row;
}
function pattern(raw:unknown,re:RegExp,label:string):string {
  if(typeof raw!=="string"||!re.test(raw))throw Error(label+" geçersiz.");
  return raw;
}
function label(raw:unknown):string {
  if(typeof raw!=="string"||raw!==raw.trim()||!raw||Array.from(raw).length>64
    ||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(raw))throw Error("Önceki eşik adı görünür düz metin olmalı.");
  return raw;
}
function integer(raw:unknown,min:number,max:number):number {
  if(typeof raw!=="number"||!Number.isSafeInteger(raw)||raw<min||raw>max)throw Error("Önceki eşik konumu sınırın dışında.");
  return raw;
}
function slice(raw:unknown) {
  const identity=pattern(raw,SLICE,"Kesin mekân dilimi");
  const parts=SLICE.exec(identity)!;
  return {id:identity,packet:Number(parts[1]),room:parts[2]};
}
function oldPoint(point:AuditPoint) {
  return {sahne:point.scene,ad:point.name,x_cm:point.x,derinlik_cm:point.depth};
}
function restorePoint(raw:unknown) {
  const p=row(raw,["sahne","ad","x_cm","derinlik_cm"],"Önceki geçit işareti");
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  return {scene:slice(p.sahne),name:label(p.ad),x:integer(p.x_cm,xMin,xMax),
    depth:integer(p.derinlik_cm,depthMin,depthMax)};
}
async function sha(bytes:ArrayBuffer):Promise<string> {
  if(!globalThis.crypto?.subtle)throw Error("Düzeltme notu izini güvenli AURA oturumunda incele.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
}

export async function makeRoleRouteCorrection(audit:RoleRouteAudit,revisedSourceSha:string) {
  if(audit.version!==1||audit.edges.length!==1)throw Error("Bu düzeltme notu yalnız bir onaylı tek geçit taşır.");
  pattern(revisedSourceSha,SHA,"Yeni kadro kaynağı");
  if(revisedSourceSha!==audit.after.source)throw Error("Düzeltme notu raporlanan yeni kadro kaynağından farklı.");
  const [edge]=audit.edges;
  const bytes=new TextEncoder().encode(JSON.stringify({
    surum:1,profil:PROFILE,onceki_rota_sha256:audit.routeSha,rapor_sha256:audit.digest,
    onceki_teslim_sha256:audit.before.receipt,sonraki_teslim_sha256:audit.after.receipt,
    sonraki_kadro_sha256:revisedSourceSha,sonraki_dizin_sha256:audit.after.index,
    onceki_gecit:{kimlik:edge.id,cikis:oldPoint(edge.departure),varis:oldPoint(edge.arrival)},
    karakter_kimligi:audit.player.id,yeni_oyuncu_dilimi:audit.player.newScene,
    incelenecek_varis_dilimleri:edge.arrival.sources,
  })+"\n");
  if(bytes.byteLength>ROLE_ROUTE_CORRECTION_BYTES)throw Error("Yerel düzeltme notu 8 KiB sınırını aştı.");
  return {bytes,digest:await sha(bytes.buffer)};
}

function reviewedScene(raw:unknown,proof:CheckedStoryProject) {
  const named=slice(raw);
  const batch=proof.batches.find(candidate=>candidate.number===named.packet);
  const room=batch?.story.locations.find(candidate=>candidate.id===named.room);
  if(!batch||!room)throw Error("Düzeltme notundaki kesin yeni dilim bu teslimin kadro paketinde yok.");
  return {...named,label:room.label};
}

export async function inspectRoleRouteCorrection(bytes:ArrayBuffer,expectedSha:string,
  proof:CheckedStoryProject,workspaceSha:string) {
  pattern(expectedSha,SHA,"Düzeltme notunun izi");
  const snapshot=bytes.slice(0);
  const value=row(decodeBoundedLocalStoryObject(snapshot,ROLE_ROUTE_CORRECTION_BYTES),[
    "surum","profil","onceki_rota_sha256","rapor_sha256","onceki_teslim_sha256","sonraki_teslim_sha256",
    "sonraki_kadro_sha256","sonraki_dizin_sha256","onceki_gecit","karakter_kimligi","yeni_oyuncu_dilimi",
    "incelenecek_varis_dilimleri",
  ],"Yerel rota düzeltme notu");
  if(await sha(snapshot)!==expectedSha)throw Error("Düzeltme notu seçilen iz ile eşleşmiyor.");
  const oldWorkspace=pattern(value.onceki_teslim_sha256,SHA,"Önceki teslim izi");
  if(value.surum!==1||value.profil!==PROFILE||oldWorkspace===workspaceSha
    ||value.sonraki_teslim_sha256!==workspaceSha||value.sonraki_kadro_sha256!==proof.sourceSha
    ||value.sonraki_dizin_sha256!==proof.indexSha)throw Error("Düzeltme notu açık yeni Godot teslimi ve kadro dizinine ait değil.");
  const original=row(value.onceki_gecit,["kimlik","cikis","varis"],"Önceki geçit");
  const departure=restorePoint(original.cikis),arrival=restorePoint(original.varis);
  if(departure.scene.packet===arrival.scene.packet)throw Error("Önceki işaretler ayrı paketlerde olmalı.");
  const actorId=pattern(value.karakter_kimligi,KEY,"Geçit oyuncusu");
  const start=reviewedScene(value.yeni_oyuncu_dilimi,proof);
  const actors=passageActors(proof,{package:String(start.packet),room:start.room,name:"",x:"",depth:""});
  const actor=actors.find(person=>person.id===actorId);
  if(!actor)throw Error("Seçilen oyuncu nottaki kesin yeni çıkış diliminde bulunmuyor.");
  if(!Array.isArray(value.incelenecek_varis_dilimleri)||!value.incelenecek_varis_dilimleri.length
    ||value.incelenecek_varis_dilimleri.length>proof.batches.length)throw Error("İncelenecek varış listesi dosya sınırının dışında.");
  const targets=value.incelenecek_varis_dilimleri.map(raw=>reviewedScene(raw,proof));
  if(new Set(targets.map(site=>site.id)).size!==targets.length||targets.some(site=>site.room!==arrival.scene.room)) {
    throw Error("İncelenecek varışlar önceki mekânın benzersiz kesin dilimleri olmalı.");
  }
  return {digest:expectedSha,originalRoute:pattern(value.onceki_rota_sha256,SHA,"Önceki rota izi"),
    audit:pattern(value.rapor_sha256,SHA,"Etki raporu izi"),oldWorkspace,workspace:workspaceSha,
    edge:pattern(original.kimlik,KEY,"Önceki geçit kimliği"),departure,arrival,
    actor:{id:actorId,name:actor.name,start},targets};
}
export type RoleRouteCorrection=Awaited<ReturnType<typeof inspectRoleRouteCorrection>>;

export function chooseCorrectedDeparture(current:ProjectPassageDraft,reference:RoleRouteCorrection):ProjectPassageDraft {
  const source=reference.actor.start;
  const discarded=current.arrival.package===String(source.packet);
  return {...current,actor:reference.actor.id,portable:false,
    exit:{package:String(source.packet),room:source.room,name:"",x:"",depth:""},
    arrival:discarded?{package:"",room:"",name:"",x:"",depth:""}:current.arrival};
}
export function chooseCorrectedArrival(current:ProjectPassageDraft,reference:RoleRouteCorrection,id:string):ProjectPassageDraft {
  const target=reference.targets.find(item=>item.id===id);
  if(!target||!current.exit.package||String(target.packet)===current.exit.package)return current;
  return {...current,portable:false,arrival:{package:String(target.packet),room:target.room,name:"",x:"",depth:""}};
}


export type CorrectionPlacement=Readonly<{
  previous:RoleRouteCorrection["departure"];
  current:PassageSide;
  scene:string|null;
  coordinates:readonly [number,number]|null;
  relation:"same-slice"|"same-room"|"different-room"|null;
  sameNumbers:boolean;
}>;

function currentPlacement(current:PassageSide,previous:RoleRouteCorrection["departure"]):CorrectionPlacement {
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  const x=integerWithin(current.x,xMin,xMax), depth=integerWithin(current.depth,depthMin,depthMax);
  const scene=current.package&&current.room?`p${current.package.padStart(4,"0")}-${current.room}`:null;
  return {current,previous,scene,coordinates:x!==undefined&&depth!==undefined?[x,depth]:null,
    relation:!scene?null:scene===previous.scene.id?"same-slice":current.room===previous.scene.room?"same-room":"different-room",
    sameNumbers:x===previous.x&&depth===previous.depth};
}

export function correctionPlacementReview(draft:ProjectPassageDraft,note:RoleRouteCorrection,proof:CheckedStoryProject) {
  let complete=false;
  try {
    // Check completeness only. No permission is retained or exported by a comparison.
    inspectProjectPassage(proof,note.workspace,{...draft,portable:true});
    complete=true;
  } catch {
    // The existing writer reports validation details when the author reviews.
  }
  return {exit:currentPlacement(draft.exit,note.departure),arrival:currentPlacement(draft.arrival,note.arrival),
    complete,sameActor:draft.actor===note.actor.id};
}
