import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { OBSERVATION_STYLES, PROJECT_DECISION_LIMITS, PROJECT_OBSERVATION_LIMITS, PROJECT_PASSAGE_BOUNDS,
  PROJECT_ROUTE_LIMITS, integerWithin,passageActors, type BranchDraft,type BranchGroups,
  type ObservationDraft,type ObservationGroups,type ProjectRouteDraft } from "./storyProjectPassage";
import { readCorrectionDraftSide,writeCorrectionDraftSide } from "./storyRoleRouteCorrectionProgress";
import type { DiamondCorrection } from "./storyRoleDiamondCorrection";
import type { CheckedStoryProject } from "./storyProjectPackages";

export const DIAMOND_PROGRESS_FILE="aura-ayrim-yarim-taslagi.json";
export const DIAMOND_PROGRESS_BYTES=32*1024;
const profile="yerel-onaysiz-ayrim-taslagi";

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
function list(value:unknown,max:number,label:string):unknown[] {
  if(!Array.isArray(value)||value.length>max)throw Error(label+" fazla veya geçersiz.");
  return value;
}

export function readDiamondProgress(bytes:ArrayBuffer,reference:DiamondCorrection,proof:CheckedStoryProject) {
  const record=row(decodeBoundedLocalStoryObject(bytes,DIAMOND_PROGRESS_BYTES),
    ["surum","profil","not_sha256","teslim_sha256","taslak_gecitler","taslak_duraklar","karakter"],"Yarım ayrım");
  if(record.surum!==1||record.profil!==profile||record.not_sha256!==reference.digest||record.teslim_sha256!==reference.workspace) {
    throw Error("Yarım ayrım yalnız aynı kesin not ve yeni teslimde açılır.");
  }
  const edges=list(record.taslak_gecitler,4,"Taslak ayrım geçitleri").map(raw=>{
    const ref=row(raw,["cikis","varis"],"Taslak ayrım geçidi");
    const exit=readCorrectionDraftSide(ref.cikis,proof,PROJECT_ROUTE_LIMITS.labelChars);
    const arrival=readCorrectionDraftSide(ref.varis,proof,PROJECT_ROUTE_LIMITS.labelChars);
    if(exit.package&&arrival.package&&exit.package===arrival.package)throw Error("Taslak ayrım geçidinde paketler ayrı olmalı.");
    return {exit,arrival};
  });
  if(edges.length!==4)throw Error("Yarım ayrım dört sıralı geçit taslağı gerektirir.");
  const actor=visible(record.karakter,32,"Taslak oyuncusu");
  if(actor&&!passageActors(proof,edges[0].exit).some(person=>person.id===actor)) {
    throw Error("Taslak oyuncusu kesin ilk mekânda bulunmadı.");
  }
  const roomKey=(side:typeof edges[number]["exit"])=>side.package+":"+side.room;
  const picked=new Map(edges.flatMap(edge=>[edge.exit,edge.arrival]).filter(side=>side.package&&side.room)
    .map(side=>[roomKey(side),side]));
  const start=edges[0].exit;
  const common=start.package&&start.room?roomKey(start):"";
  const seen=new Set<string>();
  const observations=new Map<string,readonly ObservationDraft[]>();
  const branches=new Map<string,BranchDraft>();
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  const wording=PROJECT_DECISION_LIMITS;
  for(const rawStop of list(record.taslak_duraklar,4,"Yarım ayrım durakları")) {
    const stop=row(rawStop,["dilim","gozlemler","secim_taslagi"],"Yarım durak");
    const id=visible(stop.dilim,37,"Durak dilimi");
    const place=picked.get(id);
    if(!place||seen.has(id))throw Error("Durak yinelenen veya açık taslakta seçilmemiş dilimde.");
    seen.add(id);
    const cast=passageActors(proof,place);
    const obs=list(stop.gozlemler,PROJECT_OBSERVATION_LIMITS.stations,"Yarım gözlemler").map(value=>{
      const part=row(value,["ad","metin","x","derinlik","kisi","tur"],"Yarım gözlem");
      const resident=visible(part.kisi,32,"Gözlem kişisi");
      const style=visible(part.tur,12,"Nesne türü");
      if(style&&!Object.hasOwn(OBSERVATION_STYLES,style))throw Error("Yarım gözlem nesnesi geçersiz.");
      if(resident&&(resident===actor||!cast.some(person=>person.id===resident)))throw Error("Yarım gözlem kişisi seçili dilime ait değil.");
      return {name:visible(part.ad,64,"Gözlem adı"),clue:visible(part.metin,220,"Gözlem metni"),resident,style,
        x:coord(part.x,xMin,xMax,"Gözlem yatayı"),depth:coord(part.derinlik,depthMin,depthMax,"Gözlem derinliği")};
    });
    if(obs.length)observations.set(id,obs);
    if(stop.secim_taslagi===null)continue;
    const choice=row(stop.secim_taslagi,["soru","bir","iki","bir_sonuc","iki_sonuc","dayanak","bir_ani","iki_ani"],"Yarım karar");
    const recall=visible(choice.dayanak,37,"Ortak ayrım dayanağı");
    const firstRecall=visible(choice.bir_ani,wording.reply,"Birinci anı");
    const secondRecall=visible(choice.iki_ani,wording.reply,"İkinci anı");
    if((recall&&(recall!==common||id===common))||(!recall&&(firstRecall||secondRecall))) {
      throw Error("Yarım karar yalnız seçili yeni ortak ayrımı dayanak alabilir.");
    }
    branches.set(id,{question:visible(choice.soru,wording.question,"Soru"),
      first:visible(choice.bir,wording.option,"Birinci seçenek"),second:visible(choice.iki,wording.option,"İkinci seçenek"),
      firstResult:visible(choice.bir_sonuc,wording.reply,"Birinci sonuç"),
      secondResult:visible(choice.iki_sonuc,wording.reply,"İkinci sonuç"),recall,firstRecall,secondRecall});
  }
  const draft:ProjectRouteDraft={edges,actor,portable:false};
  return {draft,observations:Object.fromEntries(observations) as ObservationGroups,
    branches:Object.fromEntries(branches) as BranchGroups};
}

export function writeDiamondProgress(draft:ProjectRouteDraft,observations:ObservationGroups,branches:BranchGroups,
  reference:DiamondCorrection,proof:CheckedStoryProject):ArrayBuffer {
  const keys=new Set([...Object.keys(observations),...Object.keys(branches)]);
  const bytes=new TextEncoder().encode(JSON.stringify({
    surum:1,profil:profile,not_sha256:reference.digest,teslim_sha256:reference.workspace,
    taslak_gecitler:draft.edges.map(edge=>({cikis:writeCorrectionDraftSide(edge.exit),varis:writeCorrectionDraftSide(edge.arrival)})),
    taslak_duraklar:[...keys].map(id=>{
      const branch=branches[id];
      return {dilim:id,gozlemler:(observations[id]??[]).map(obs=>({ad:obs.name,metin:obs.clue,x:obs.x,
        derinlik:obs.depth,kisi:obs.resident,tur:obs.style})),secim_taslagi:branch?{
        soru:branch.question,bir:branch.first,iki:branch.second,bir_sonuc:branch.firstResult,iki_sonuc:branch.secondResult,
        dayanak:branch.recall,bir_ani:branch.firstRecall,iki_ani:branch.secondRecall}:null};
    }),karakter:draft.actor,
  })+"\n");
  readDiamondProgress(bytes.buffer,reference,proof);
  return bytes.buffer;
}

/** Revising the common scene can retire a saved authoring reference, never
 * silently re-point a later decision or carry either alternative's history. */
export function retireChangedDiamondAnchors(input:BranchGroups,draft:ProjectRouteDraft) {
  const opening=draft.edges[0]?.exit;
  const shared=opening?.package&&opening.room?opening.package+":"+opening.room:"";
  let retired=0;
  const branches=Object.fromEntries(Object.entries(input).map(([id,choice])=>{
    if(!choice.recall||(choice.recall===shared&&id!==shared))return [id,choice];
    retired++;
    return [id,{...choice,recall:"",firstRecall:"",secondRecall:""}];
  }));
  return {branches,retired};
}
