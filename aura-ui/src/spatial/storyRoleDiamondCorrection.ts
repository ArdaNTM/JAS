import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { clueText } from "./storyProjectClueRoute";
import { OBSERVATION_STYLES, PROJECT_OBSERVATION_LIMITS, PROJECT_PASSAGE_BOUNDS, PROJECT_ROUTE_LIMITS,
  passageActors, type PassageEndpoint, type ProjectBranch, type ProjectObservation } from "./storyProjectPassage";
import type { CheckedStoryProject } from "./storyProjectPackages";
import type { RoleRouteAudit } from "./storyRoleRouteAudit";

export const DIAMOND_CORRECTION_FILE="aura-ayrim-duzeltme-notu.json";
export const DIAMOND_CORRECTION_BYTES=32*1024;
const hashPattern=/^[a-f0-9]{64}(?![\s\S])/u;
const idPattern=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const edgePattern=/^[a-z][a-z0-9-]{0,23}(?![\s\S])/u;
const profile="ayrim-rotasi-karsilastirma-notu";
type RefEdge=Readonly<{kimlik:string;cikis:PassageEndpoint;varis:PassageEndpoint}>;
type RefStop=Readonly<{paket:number;mekan:string;gozlemler:readonly ProjectObservation[];karar:ProjectBranch}>;

function row(value:unknown,keys:readonly string[],label:string) {
  if(typeof value!=="object"||value===null||Array.isArray(value)||Object.keys(value).length!==keys.length
    ||keys.some(key=>!Object.hasOwn(value,key)))throw Error(label+" alanları geçersiz.");
  return value as Record<string,unknown>;
}
function list(value:unknown,min:number,max:number,label:string):unknown[] {
  if(!Array.isArray(value)||value.length<min||value.length>max)throw Error(label+" yanlış sayıda öğe içeriyor.");
  return value;
}
function exact(value:unknown,pattern:RegExp,label:string):string {
  if(typeof value!=="string"||!pattern.test(value))throw Error(label+" geçersiz.");
  return value;
}
function int(value:unknown,min:number,max:number,label:string):number {
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)throw Error(label+" sınır dışında.");
  return value;
}
function text(value:unknown,max:number,label:string):string {
  const clean=clueText(value,max,label);
  if(clean!==value)throw Error(label+" görünür baş veya son boşluk taşımamalı.");
  return clean;
}
function location(raw:Record<string,unknown>) {
  return {paket:int(raw.paket,1,9999,"Mekân paketi"),mekan:exact(raw.mekan,idPattern,"Mekân kimliği")};
}
const slice=(part:Pick<PassageEndpoint,"paket"|"mekan">)=>`p${String(part.paket).padStart(4,"0")}-${part.mekan}`;
function coordinates(raw:Record<string,unknown>) {
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  return {x_cm:int(raw.x_cm,xMin,xMax,"Yatay konum"),derinlik_cm:int(raw.derinlik_cm,depthMin,depthMax,"Derinlik")};
}
function point(value:unknown):PassageEndpoint {
  const raw=row(value,["paket","mekan","ad","x_cm","derinlik_cm"],"Önceki eşik");
  return {...location(raw),ad:text(raw.ad,64,"Önceki eşik adı"),...coordinates(raw)};
}
const distance=(a:Pick<PassageEndpoint,"x_cm"|"derinlik_cm">,b:Pick<PassageEndpoint,"x_cm"|"derinlik_cm">)=>
  Math.hypot(a.x_cm-b.x_cm,a.derinlik_cm-b.derinlik_cm);
const key=(value:string)=>value.normalize("NFC").replaceAll("İ","i").replaceAll("I","ı").toLowerCase();
function pair(raw:unknown,max:number,label:string):[string,string] {
  const values=list(raw,2,2,label).map(value=>text(value,max,label));
  if(key(values[0])===key(values[1]))throw Error(label+" iki farklı metin olmalı.");
  return [values[0],values[1]];
}

function topology(raw:unknown):readonly RefEdge[] {
  const edges=list(raw,4,4,"Önceki ayrım geçitleri").map(value=>{
    const item=row(value,["kimlik","cikis","varis"],"Önceki ayrım geçidi");
    return {kimlik:exact(item.kimlik,edgePattern,"Geçit kimliği"),cikis:point(item.cikis),varis:point(item.varis)};
  });
  const [a,b,c,d]=edges;
  const nodes=[a.cikis,a.varis,b.varis,c.varis];
  const gates=[[a.cikis,b.cikis],[a.varis,c.cikis],[b.varis,d.cikis],[c.varis,d.varis]];
  if(new Set(nodes.map(slice)).size!==4||new Set(edges.map(edge=>edge.kimlik)).size!==4
    ||new Set(edges.flatMap(edge=>[key(edge.cikis.ad),key(edge.varis.ad)])).size!==8
    ||edges.some(edge=>edge.cikis.paket===edge.varis.paket)
    ||gates.some(([left,right])=>slice(left)!==slice(right)||distance(left,right)<PROJECT_ROUTE_LIMITS.stagingCm)) {
    throw Error("Önceki ayrım, sıralı iki farklı daldan aynı birleşime gitmeli; eşik adları ve yerleri ayrı olmalı.");
  }
  return edges;
}

export function inspectOldDiamondStops(raw:unknown,edges:readonly RefEdge[],oldActor:string):readonly RefStop[] {
  const [a,b,c,d]=edges;
  const places=[a.cikis,a.varis,b.varis,c.varis];
  const gates=[[a.cikis,b.cikis],[a.varis,c.cikis],[b.varis,d.cikis],[c.varis,d.varis]];
  return list(raw,4,4,"Önceki ayrım durakları").map((candidate,i)=>{
    const stop=row(candidate,["paket","mekan","gozlemler","karar"],"Önceki ayrım durağı");
    const place=location(stop);
    if(slice(place)!==slice(places[i]))throw Error("Önceki duraklar ayrım, birinci dal, ikinci dal ve birleşim sırasını izlemeli.");
    const found:ProjectObservation[]=[];
    const limits=PROJECT_OBSERVATION_LIMITS;
    for(const value of list(stop.gozlemler,1,limits.stations,"Önceki yerel gözlemler")) {
      const obs=row(value,["ad","metin","x_cm","derinlik_cm","karakter","tur"],"Önceki yerel gözlem");
      const resident=obs.karakter===null?null:exact(obs.karakter,idPattern,"Önceki gözlem kişisi");
      const coords=coordinates(obs);
      if(resident===oldActor||gates[i].some(gate=>distance(gate,coords)<limits.gateCm)
        ||found.some(other=>distance(other,coords)<limits.separationCm))throw Error("Önceki gözlem oyuncuya veya yanlış işarete bağlı.");
      if(typeof obs.tur!=="string"||!Object.hasOwn(OBSERVATION_STYLES,obs.tur))throw Error("Önceki gözlem nesnesi geçersiz.");
      found.push({ad:text(obs.ad,64,"Gözlem adı"),metin:text(obs.metin,220,"Gözlem metni"),...coords,
        karakter:resident,tur:obs.tur as ProjectObservation["tur"]});
    }
    const choice=row(stop.karar,["soru","secenekler","sonuclar","hatirla"],"Önceki ayrım kararı");
    const prompt=text(choice.soru,140,"Önceki ayrım sorusu");
    const alternatives=pair(choice.secenekler,100,"Önceki seçenekler"),outcomes=pair(choice.sonuclar,220,"Önceki sonuçlar");
    const recall=choice.hatirla===null?null:row(choice.hatirla,["paket","mekan","yanitlar"],"Önceki ortak kayıt");
    const remembered=recall?{...location(recall),yanitlar:pair(recall.yanitlar,220,"Önceki hatırlama")}:null;
    if(remembered&&(i===0||slice(remembered)!==slice(places[0])))throw Error("Yalnız iki dalın da gördüğü önceki ayrım hatırlanabilir.");
    return {...place,gozlemler:found,karar:{soru:prompt,secenekler:alternatives,sonuclar:outcomes,hatirla:remembered}};
  });
}

async function sha(bytes:ArrayBuffer) {
  if(!globalThis.crypto?.subtle)throw Error("Ayrım notu için güvenli yerel AURA oturumu gerekli.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
}

export async function makeDiamondCorrection(audit:RoleRouteAudit,newSource:string) {
  if(audit.version!==7||newSource!==audit.after.source)throw Error("Not yalnız kesin Sürüm 7 ve eşleşen yeni kadrodan üretilebilir.");
  const part=(value:RoleRouteAudit["edges"][number]["departure"]):PassageEndpoint=>({
    paket:value.packet as number,mekan:value.room,ad:value.name,x_cm:value.x,derinlik_cm:value.depth,
  });
  const edges=topology(audit.edges.map(edge=>({kimlik:edge.id,cikis:part(edge.departure),varis:part(edge.arrival)})));
  const stops=inspectOldDiamondStops(audit.priorDiamond,edges,audit.player.id);
  const bytes=new TextEncoder().encode(JSON.stringify({
    surum:1,profil:profile,onceki_rota_sha256:audit.routeSha,rapor_sha256:audit.digest,
    onceki_teslim_sha256:audit.before.receipt,sonraki_teslim_sha256:audit.after.receipt,
    sonraki_kadro_sha256:newSource,sonraki_dizin_sha256:audit.after.index,
    oyuncu:audit.player.id,yeni_oyuncu_dilimi:audit.player.newScene,
    onceki_gecitler:edges,onceki_duraklar:stops,
  })+"\n");
  if(bytes.byteLength>DIAMOND_CORRECTION_BYTES)throw Error("Ayrım düzeltme notu 32 KiB sınırını aştı.");
  return {bytes,digest:await sha(bytes.buffer)};
}

export async function readDiamondCorrection(raw:ArrayBuffer,expected:string,proof:CheckedStoryProject,workspace:string) {
  exact(expected,hashPattern,"Ayrım notu izi");
  const bytes=raw.slice(0);
  const doc=row(decodeBoundedLocalStoryObject(bytes,DIAMOND_CORRECTION_BYTES),[
    "surum","profil","onceki_rota_sha256","rapor_sha256","onceki_teslim_sha256","sonraki_teslim_sha256",
    "sonraki_kadro_sha256","sonraki_dizin_sha256","oyuncu","yeni_oyuncu_dilimi","onceki_gecitler","onceki_duraklar",
  ],"Ayrım düzeltme notu");
  if(await sha(bytes)!==expected)throw Error("Ayrım notu verilen kesin izle eşleşmiyor.");
  const old=exact(doc.onceki_teslim_sha256,hashPattern,"Önceki teslim izi");
  if(doc.surum!==1||doc.profil!==profile||old===workspace||doc.sonraki_teslim_sha256!==workspace
    ||doc.sonraki_kadro_sha256!==proof.sourceSha||doc.sonraki_dizin_sha256!==proof.indexSha) {
    throw Error("Ayrım notu yalnız kesin yeni teslimin kendi kadro dizininde açılır.");
  }
  const id=exact(doc.oyuncu,idPattern,"Önceki oyuncu");
  const edges=topology(doc.onceki_gecitler),stops=inspectOldDiamondStops(doc.onceki_duraklar,edges,id);
  const place=proof.batches.flatMap(pack=>pack.story.locations.map(room=>({paket:pack.number,mekan:room.id,label:room.label})))
    .find(location=>slice(location)===doc.yeni_oyuncu_dilimi);
  const player=place&&passageActors(proof,{package:String(place.paket),room:place.mekan,name:"",x:"",depth:""})
    .find(actor=>actor.id===id);
  if(!player||!place)throw Error("Önceki oyuncunun kesin yeni başlangıç kaydı yok.");
  return {digest:expected,workspace,old,route:exact(doc.onceki_rota_sha256,hashPattern,"Önceki rota izi"),
    audit:exact(doc.rapor_sha256,hashPattern,"Önceki rapor izi"),edges,stops,actor:{id,name:player.name,place}};
}
export type DiamondCorrection=Awaited<ReturnType<typeof readDiamondCorrection>>;
