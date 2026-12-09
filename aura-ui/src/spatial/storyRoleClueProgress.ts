import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import type { CheckedStoryProject } from "./storyProjectPackages";
import {
  integerWithin, passageActors, PROJECT_PASSAGE_BOUNDS, PROJECT_ROUTE_LIMITS,
  type ObservationDraft, type ObservationGroups, type ProjectRouteDraft,
} from "./storyProjectPassage";
import type { ClueCorrection } from "./storyRoleClueCorrection";
import { readCorrectionDraftSide, writeCorrectionDraftSide } from "./storyRoleRouteCorrectionProgress";

export const CLUE_PROGRESS_FILE="aura-ipuclu-rota-yarim-taslagi.json";
export const CLUE_PROGRESS_BYTES=24*1024;
const profile="yerel-onaysiz-ipuclu-rota-taslagi";

function row(value:unknown,keys:readonly string[],label:string) {
  if(typeof value!=="object"||value===null||Array.isArray(value)||keys.length!==Object.keys(value).length
    ||keys.some(key=>!Object.hasOwn(value,key)))throw Error(label+" alanları geçersiz.");
  return value as Record<string,unknown>;
}
function visible(value:unknown,max:number,label:string):string {
  if(typeof value!=="string"||Array.from(value).length>max||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) {
    throw Error(label+" görünür metin sınırını aştı.");
  }
  return value;
}
function coord(value:unknown,min:number,max:number,label:string) {
  const part=visible(value,5,label);
  if(part&&integerWithin(part,min,max)===undefined)throw Error(label+" geçerli bir tam santimetre olmalı.");
  return part;
}

export function readClueProgress(bytes:ArrayBuffer,reference:ClueCorrection,proof:CheckedStoryProject) {
  const raw=row(decodeBoundedLocalStoryObject(bytes,CLUE_PROGRESS_BYTES),
    ["surum","profil","not_sha256","teslim_sha256","taslak_gecitler","taslak_ipuclari","karakter"],"Yarım ipuçlu rota");
  if(raw.surum!==1||raw.profil!==profile||raw.not_sha256!==reference.digest||raw.teslim_sha256!==reference.workspace) {
    throw Error("Yarım rota açık düzeltme notuna ve yeni teslimine ait değil.");
  }
  if(!Array.isArray(raw.taslak_gecitler)||raw.taslak_gecitler.length!==reference.edges.length) {
    throw Error("Yarım rota aynı sayıda geçit taslağı taşımalı.");
  }
  const edges=raw.taslak_gecitler.map(value=>{
    const item=row(value,["cikis","varis"],"Taslak geçit");
    const out=readCorrectionDraftSide(item.cikis,proof,PROJECT_ROUTE_LIMITS.labelChars);
    const into=readCorrectionDraftSide(item.varis,proof,PROJECT_ROUTE_LIMITS.labelChars);
    if(out.package&&into.package&&out.package===into.package)throw Error("Taslak çıkış ve varış ayrı paketlerde olmalı.");
    return {exit:out,arrival:into};
  });
  const actor=visible(raw.karakter,32,"Taslak oyuncusu");
  if(actor&&!passageActors(proof,edges[0].exit).some(person=>person.id===actor)) {
    throw Error("Taslak oyuncusu kesin yeni başlangıç diliminde yok.");
  }
  const draft:ProjectRouteDraft={edges,actor,portable:false};
  // A work sheet can contain clues for still-chosen rooms even while an
  // adjacent edge is temporarily incomplete. Full review still requires
  // complete, ordered topology before exposing a runnable route.
  const selected=new Map(edges.flatMap(edge=>[edge.exit,edge.arrival])
    .filter(side=>side.package&&side.room).map(side=>[side.package+":"+side.room,side]));
  if(!Array.isArray(raw.taslak_ipuclari)||raw.taslak_ipuclari.length>Math.min(reference.edges.length+1,selected.size)) {
    throw Error("Taslak ipuçları seçilen mekânlarla eşleşmiyor.");
  }
  const seen=new Set<string>();
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  const observations:ObservationGroups=Object.fromEntries(raw.taslak_ipuclari.map(value=>{
    const item=row(value,["dilim","ad","metin","x","derinlik","karakter"],"Taslak ipucu");
    const key=visible(item.dilim,37,"Taslak ipucu dilimi");
    const side=selected.get(key);
    if(!side||seen.has(key))throw Error("Yarım ipucu yinelenen veya açık rota dışındaki dilimde.");
    seen.add(key);
    const resident=visible(item.karakter,32,"İpucu kişisi");
    if(resident&&(resident===actor||!passageActors(proof,side).some(person=>person.id===resident))) {
      throw Error("Yarım ipucu yalnız kendi dilimindeki başka kişiye bağlanır.");
    }
    const clue:ObservationDraft={style:"",name:visible(item.ad,64,"İpucu adı"),clue:visible(item.metin,220,"İpucu metni"),
      x:coord(item.x,xMin,xMax,"Yatay konum"),depth:coord(item.derinlik,depthMin,depthMax,"Derinlik"),resident};
    return [key,[clue]];
  }));
  return {draft,observations};
}

export function writeClueProgress(draft:ProjectRouteDraft,observations:ObservationGroups,reference:ClueCorrection,proof:CheckedStoryProject) {
  const bytes=new TextEncoder().encode(JSON.stringify({
    surum:1,profil:profile,not_sha256:reference.digest,teslim_sha256:reference.workspace,
    taslak_gecitler:draft.edges.map(edge=>({cikis:writeCorrectionDraftSide(edge.exit),varis:writeCorrectionDraftSide(edge.arrival)})),
    taslak_ipuclari:Object.entries(observations).flatMap(([key,parts])=>parts.map(clue=>({
      dilim:key,ad:clue.name,metin:clue.clue,x:clue.x,derinlik:clue.depth,karakter:clue.resident,
    }))),
    karakter:draft.actor,
  })+"\n");
  readClueProgress(bytes.buffer,reference,proof);
  return bytes.buffer;
}
