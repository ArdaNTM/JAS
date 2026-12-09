/** Local partial correction state. The file never carries a runnable route or a grant. */
import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import type { CheckedStoryProject } from "./storyProjectPackages";
import {
  integerWithin, passageActors, PROJECT_PASSAGE_BOUNDS, type PassageSide, type ProjectPassageDraft,
} from "./storyProjectPassage";
import type { RoleRouteCorrection } from "./storyRoleRouteCorrection";

export const ROLE_CORRECTION_PROGRESS_FILE="aura-gecit-duzeltme-taslagi.json";
export const ROLE_CORRECTION_PROGRESS_BYTES=8*1024;
type Row=Record<string,unknown>;
const PROFILE="yerel-onaysiz-gecit-taslagi-1";
const ID=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const NATURAL=/^[1-9][0-9]{0,3}(?![\s\S])/u;
const HIDDEN=/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

function row(raw:unknown,keys:readonly string[],title:string):Row {
  if(typeof raw!=="object"||raw===null||Array.isArray(raw)||Object.keys(raw).length!==keys.length
    ||keys.some(key=>!Object.hasOwn(raw,key)))throw Error(title+": beklenmeyen veya eksik alan var.");
  return raw as Row;
}
function text(raw:unknown,max:number,title:string):string {
  if(typeof raw!=="string"||Array.from(raw).length>max||HIDDEN.test(raw))throw Error(title+": görünür metin sınırını aştı.");
  return raw;
}
function position(value:unknown,min:number,max:number,title:string) {
  const clean=text(value,5,title);
  if(clean!==""&&integerWithin(clean,min,max)===undefined)throw Error(title+": geçerli bir tam santimetre gir.");
  return clean;
}
export function readCorrectionDraftSide(raw:unknown,proof:CheckedStoryProject,labelLimit=54):PassageSide {
  const point=row(raw,["paket","mekan","ad","x","derinlik"],"Yeni işaret taslağı");
  const packet=text(point.paket,4,"Taslak paketi");
  const room=text(point.mekan,32,"Taslak mekânı");
  const group=proof.batches.find(batch=>String(batch.number)===packet);
  if((packet!==""&&(!NATURAL.test(packet)||!group))
    ||(room!==""&&(!ID.test(room)||!group?.story.locations.some(item=>item.id===room)))) {
    throw Error("Yarım taslaktaki mekân açık yeni teslimin seçili paketine ait değil.");
  }
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  return {package:packet,room,name:text(point.ad,labelLimit,"Yeni işaret adı"),
    x:position(point.x,xMin,xMax,"Yatay konum"),depth:position(point.derinlik,depthMin,depthMax,"Derinlik")};
}
export function writeCorrectionDraftSide(value:PassageSide) {
  return {paket:value.package,mekan:value.room,ad:value.name,x:value.x,derinlik:value.depth};
}

export function readRoleCorrectionProgress(bytes:ArrayBuffer,reference:RoleRouteCorrection,proof:CheckedStoryProject):ProjectPassageDraft {
  const raw=row(decodeBoundedLocalStoryObject(bytes,ROLE_CORRECTION_PROGRESS_BYTES),
    ["surum","profil","not_sha256","teslim_sha256","cikis","varis","karakter"],"Geçit düzeltme taslağı");
  if(raw.surum!==1||raw.profil!==PROFILE||raw.not_sha256!==reference.digest||raw.teslim_sha256!==reference.workspace) {
    throw Error("Taslak açık düzeltme notuna ve yeni Godot teslimine ait değil.");
  }
  const exit=readCorrectionDraftSide(raw.cikis,proof),arrival=readCorrectionDraftSide(raw.varis,proof);
  if(exit.package&&arrival.package&&exit.package===arrival.package)throw Error("Yeni çıkış ve varış ayrı paketlerde olmalı.");
  const actor=text(raw.karakter,32,"Taslak oyuncusu");
  if(actor!==""&&(!ID.test(actor)||!passageActors(proof,exit).some(person=>person.id===actor))) {
    throw Error("Yarım taslağın oyuncusu kesin yeni çıkış diliminde değil.");
  }
  return {exit,arrival,actor,portable:false};
}

export function writeRoleCorrectionProgress(draft:ProjectPassageDraft,reference:RoleRouteCorrection,proof:CheckedStoryProject) {
  const raw=new TextEncoder().encode(JSON.stringify({
    surum:1,profil:PROFILE,not_sha256:reference.digest,teslim_sha256:reference.workspace,
    cikis:writeCorrectionDraftSide(draft.exit),varis:writeCorrectionDraftSide(draft.arrival),karakter:draft.actor,
  })+"\n");
  readRoleCorrectionProgress(raw.buffer,reference,proof);
  return raw.buffer;
}
