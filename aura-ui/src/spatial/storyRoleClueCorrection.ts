import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { clueText, type CluePoint } from "./storyProjectClueRoute";
import { PROJECT_PASSAGE_BOUNDS, PROJECT_ROUTE_LIMITS, passageActors, type PassageEndpoint } from "./storyProjectPassage";
import type { CheckedStoryProject } from "./storyProjectPackages";
import type { RoleRouteAudit } from "./storyRoleRouteAudit";

export const CLUE_CORRECTION_FILE="aura-ipuclu-rota-duzeltme-notu.json";
export const CLUE_CORRECTION_BYTES=16*1024;
const shaPattern=/^[a-f0-9]{64}$/u;
const edgePattern=/^[a-z][a-z0-9-]{0,23}$/u;
const idPattern=/^[a-z][a-z0-9-]{0,31}$/u;
const profile="ipuclu-rota-duzeltme-notu";
type RefEdge=Readonly<{kimlik:string;cikis:PassageEndpoint;varis:PassageEndpoint}>;

function row(value:unknown,keys:readonly string[],label:string):Record<string,unknown> {
  if(typeof value!=="object"||value===null||Array.isArray(value)||Object.keys(value).length!==keys.length
    ||keys.some(key=>!Object.hasOwn(value,key)))throw Error(label+" alanları geçersiz.");
  return value as Record<string,unknown>;
}

function exact(value:unknown,pattern:RegExp,label:string):string {
  if(typeof value!=="string"||!pattern.test(value)||value!==value.trim())throw Error(label+" geçersiz.");
  return value;
}

function integer(value:unknown,min:number,max:number,label:string):number {
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)throw Error(label+" sınır dışında.");
  return value;
}

const endpointKeys=["paket","mekan","ad","x_cm","derinlik_cm"] as const;
function point(item:Record<string,unknown>):PassageEndpoint {
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  const ad=clueText(item.ad,64,"İşaret adı");
  if(ad!==item.ad)throw Error("İşaret adı boşlukla başlamamalı veya bitmemeli.");
  return {paket:integer(item.paket,1,9999,"Paket"),mekan:exact(item.mekan,idPattern,"Mekân"),
    ad,x_cm:integer(item.x_cm,xMin,xMax,"Yatay"),derinlik_cm:integer(item.derinlik_cm,depthMin,depthMax,"Derinlik")};
}
const slice=(part:Pick<PassageEndpoint,"paket"|"mekan">)=>`p${String(part.paket).padStart(4,"0")}-${part.mekan}`;

async function digest(bytes:ArrayBuffer):Promise<string> {
  if(!globalThis.crypto?.subtle)throw Error("Not izi için güvenli yerel AURA oturumu gerekli.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
}

export async function makeClueCorrection(audit:RoleRouteAudit,revisedSource:string) {
  if(audit.version!==3||audit.priorClues.length!==audit.edges.length+1||revisedSource!==audit.after.source) {
    throw Error("Not için doğrulanmış Sürüm 3 sıralı ipuçlu rota ve aynı yeni kadro gerekir.");
  }
  const transfer=(part:RoleRouteAudit["edges"][number]["departure"]):PassageEndpoint=>({
    paket:part.packet as number,mekan:part.room,ad:part.name,x_cm:part.x,derinlik_cm:part.depth,
  });
  const bytes=new TextEncoder().encode(JSON.stringify({
    surum:1,profil:profile,onceki_rota_sha256:audit.routeSha,rapor_sha256:audit.digest,
    onceki_teslim_sha256:audit.before.receipt,sonraki_teslim_sha256:audit.after.receipt,
    sonraki_kadro_sha256:revisedSource,sonraki_dizin_sha256:audit.after.index,
    oyuncu:audit.player.id,yeni_oyuncu_dilimi:audit.player.newScene,
    onceki_gecitler:audit.edges.map(edge=>({kimlik:edge.id,cikis:transfer(edge.departure),varis:transfer(edge.arrival)})),
    onceki_ipuclari:audit.priorClues,
  })+"\n");
  if(bytes.byteLength>CLUE_CORRECTION_BYTES)throw Error("İpuçlu rota düzeltme notu 16 KiB sınırını aştı.");
  return {bytes,digest:await digest(bytes.buffer)};
}

export async function readClueCorrection(raw:ArrayBuffer,expected:string,proof:CheckedStoryProject,workspace:string) {
  exact(expected,shaPattern,"İncelenen not izi");
  const bytes=raw.slice(0);
  const doc=row(decodeBoundedLocalStoryObject(bytes,CLUE_CORRECTION_BYTES),[
    "surum","profil","onceki_rota_sha256","rapor_sha256","onceki_teslim_sha256","sonraki_teslim_sha256","sonraki_kadro_sha256",
    "sonraki_dizin_sha256","oyuncu","yeni_oyuncu_dilimi","onceki_gecitler","onceki_ipuclari",
  ],"Yerel ipuçlu rota düzeltme notu");
  if(await digest(bytes)!==expected)throw Error("İpuçlu not seçilen kesin iz ile eşleşmiyor.");
  const oldWorkspace=exact(doc.onceki_teslim_sha256,shaPattern,"Önceki teslim izi");
  if(doc.surum!==1||doc.profil!==profile||oldWorkspace===workspace||doc.sonraki_teslim_sha256!==workspace
    ||doc.sonraki_kadro_sha256!==proof.sourceSha||doc.sonraki_dizin_sha256!==proof.indexSha) {
    throw Error("İpuçlu not yalnız aynı doğrulanmış yeni teslimde açılır.");
  }
  const {minEdges,maxEdges,stagingCm}=PROJECT_ROUTE_LIMITS;
  if(!Array.isArray(doc.onceki_gecitler)||doc.onceki_gecitler.length<minEdges||doc.onceki_gecitler.length>maxEdges) {
    throw Error("Önceki sıralı geçitler eksik veya fazla.");
  }
  const edges:RefEdge[]=doc.onceki_gecitler.map(rawEdge=>{
    const edge=row(rawEdge,["kimlik","cikis","varis"],"Önceki geçit");
    return {kimlik:exact(edge.kimlik,edgePattern,"Geçit kimliği"),cikis:point(row(edge.cikis,endpointKeys,"Çıkış")),
      varis:point(row(edge.varis,endpointKeys,"Varış"))};
  });
  const places=[edges[0].cikis,...edges.map(edge=>edge.varis)];
  if(new Set(edges.map(edge=>edge.kimlik)).size!==edges.length||new Set(places.map(slice)).size!==places.length
    ||edges.some((edge,i)=>edge.cikis.paket===edge.varis.paket||slice(edge.cikis)!==slice(places[i])||
      (i>0&&Math.hypot(edge.cikis.x_cm-places[i].x_cm,edge.cikis.derinlik_cm-places[i].derinlik_cm)<stagingCm))) {
    throw Error("Önceki işaretler bağlantılı, ayrı ve tek yönlü bir rota değil.");
  }
  if(!Array.isArray(doc.onceki_ipuclari)||doc.onceki_ipuclari.length!==places.length)throw Error("Her eski dilimin tam bir ipucu olmalı.");
  const player=exact(doc.oyuncu,idPattern,"Oyuncu");
  const clues:CluePoint[]=doc.onceki_ipuclari.map((rawClue,i)=>{
    const clue=row(rawClue,[...endpointKeys,"metin","karakter"],"Önceki ipucu");
    const site=point(clue);
    const resident=clue.karakter===null?null:exact(clue.karakter,idPattern,"İpucu kişisi");
    const metin=clueText(clue.metin,220,"İpucu metni");
    if(slice(site)!==slice(places[i])||resident===player||metin!==clue.metin||
      [edges[i-1]?.varis,edges[i]?.cikis].some(gate=>gate&&Math.hypot(site.x_cm-gate.x_cm,site.derinlik_cm-gate.derinlik_cm)<80)) {
      throw Error("Önceki ipucunun mekân, kişi veya eşik ilişkisi geçersiz.");
    }
    return {...site,metin,karakter:resident};
  });
  const newStart=Array.from(proof.batches).flatMap(batch=>batch.story.locations.map(room=>({
    paket:batch.number,mekan:room.id,label:room.label,
  }))).find(place=>slice(place)===doc.yeni_oyuncu_dilimi);
  const actor=newStart&&passageActors(proof,{package:String(newStart.paket),room:newStart.mekan,name:"",x:"",depth:""})
    .find(candidate=>candidate.id===player);
  if(!newStart||!actor)throw Error("Oyuncu bu notun kesin yeni başlangıç diliminde yok.");
  return {digest:expected,oldWorkspace,workspace,route:exact(doc.onceki_rota_sha256,shaPattern,"Önceki rota izi"),
    audit:exact(doc.rapor_sha256,shaPattern,"Etki raporu izi"),actor:{id:player,name:actor.name,place:newStart},
    edges,clues};
}
export type ClueCorrection=Awaited<ReturnType<typeof readClueCorrection>>;
