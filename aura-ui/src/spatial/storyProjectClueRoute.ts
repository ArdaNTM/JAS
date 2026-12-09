import { inspectProjectRoute, integerWithin, observationRooms, passageActors, PROJECT_PASSAGE_BOUNDS,
  type ObservationRoom, type PassageEndpoint, type ProjectRouteDraft,
  type ProjectRoutePlan, type ProjectRouteReview } from "./storyProjectPassage";
import type { CheckedStoryProject } from "./storyProjectPackages";

export const PROJECT_CLUE_ROUTE_FILE="aura-ipuclu-paket-rotasi.json";
export const CLUE_ROUTE_BYTES=12*1024;
export const CLUE_ROUTE_CLEARANCE=80;
export type ClueDraft=Readonly<{name:string;clue:string;x:string;depth:string;resident:string}>;
export type CluePoint=PassageEndpoint & Readonly<{metin:string;karakter:string|null}>;
export type ProjectCluePlan=Omit<ProjectRoutePlan,"surum"> & Readonly<{surum:3;ipuclari:readonly CluePoint[]}>;
export type ProjectClueReview=Omit<ProjectRouteReview,"plan"> & Readonly<{plan:ProjectCluePlan;clueRooms:readonly ObservationRoom[]}>;
export type ProjectClueReceipt=Readonly<{byteView:Uint8Array<ArrayBuffer>;sha256:string;verified:ProjectClueReview}>;

export function blankClue():ClueDraft {
  return {name:"",clue:"",x:"",depth:"",resident:""};
}

export function clueText(value:unknown,limit:number,label:string):string {
  if(typeof value!=="string"||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)
    ||!value.trim()||Array.from(value.trim()).length>limit)throw Error(label+" görünür düz metin olmalı.");
  return value.trim();
}

export function inspectProjectClueRoute(proof:CheckedStoryProject,sha:string,draft:ProjectRouteDraft,
  groups:Readonly<Record<string,ClueDraft>>,approved:boolean):ProjectClueReview {
  const route=inspectProjectRoute(proof,sha,draft);
  const clueRooms=observationRooms(proof,draft);
  const links=route.plan.baglantilar;
  if(clueRooms.length!==links.length+1)throw Error("İpucu mekânları tam rotayı izlemeli.");
  if(Object.keys(groups).some(key=>!clueRooms.some(room=>room.key===key)))throw Error("Rota dışındaki ipucu kaldırılmalı.");
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  const clues=clueRooms.map((room,i)=>{
    const row=groups[room.key]??blankClue(), prefix=room.label+" ipucu";
    const ad=clueText(row.name,64,prefix+" adı"),metin=clueText(row.clue,220,prefix+" metni");
    const x=integerWithin(row.x,xMin,xMax),depth=integerWithin(row.depth,depthMin,depthMax);
    if(x===undefined||depth===undefined)throw Error(prefix+" sınır içinde tam santimetre olmalı.");
    const gates=[links[i-1]?.varis, links[i]?.cikis];
    if(gates.some(gate=>gate&&Math.hypot(gate.x_cm-x,gate.derinlik_cm-depth)<CLUE_ROUTE_CLEARANCE)) {
      throw Error(prefix+" yerel eşiklerden en az 80 cm ayrı olmalı.");
    }
    if(row.resident&&(row.resident===draft.actor||!passageActors(proof,room.side).some(person=>person.id===row.resident))) {
      throw Error(prefix+" yalnız bu dilimdeki başka gerçek kişiye bağlanabilir.");
    }
    return {paket:Number(room.side.package),mekan:room.side.room,ad,metin,x_cm:x,derinlik_cm:depth,karakter:row.resident||null};
  });
  if(!approved)throw Error("Her yeni ipucunun bu rotaya eklenmesini ayrıca onayla.");
  return {actorLabel:route.actorLabel,edges:route.edges,clueRooms,plan:{surum:3,calisma_sha256:sha,
    oyuncu:route.plan.oyuncu,baglantilar:links,ipuclari:clues}};
}

export async function makeClueRouteReceipt(verified:ProjectClueReview):Promise<ProjectClueReceipt> {
  const byteView=new TextEncoder().encode(JSON.stringify(verified.plan)+"\n");
  if(byteView.byteLength>CLUE_ROUTE_BYTES||!globalThis.crypto?.subtle)throw Error("İpucu izi güvenli AURA oturumu ve en çok 12 KiB gerektirir.");
  const digest=await crypto.subtle.digest("SHA-256",byteView);
  return {byteView,sha256:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join(""),verified};
}
