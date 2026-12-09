/** Produce a single review-only handoff for an already-approved native workspace.
 * The app does not load native assets or decide whether the floor is walkable.
 */
import type { CheckedStoryProject } from "./storyProjectPackages";

export const PROJECT_PASSAGE_FILE = "aura-paket-gecidi.json";
export const PROJECT_ROUTE_FILE = "aura-paket-rotasi.json";
export const PROJECT_OBSERVATION_FILE = "aura-gozlem-rotasi.json";
export const PROJECT_DECISION_FILE = "aura-karar-rotasi.json";
export const PROJECT_BRANCH_FILE = "aura-sonuc-rotasi.json";
export const PROJECT_DIAMOND_FILE = "aura-ayrim-rotasi.json";
export const DIAMOND_EDGE_ROLES=Object.freeze(["İlk dalın ayrımı","İkinci dalın ayrımı","İlk dalın birleşimi","İkinci dalın birleşimi"]);
export const PROJECT_DECISION_LIMITS=Object.freeze({question:140,option:100,reply:220,bytes:32768});
export const PROJECT_OBSERVATION_LIMITS = Object.freeze({
  stations: 3, separationCm: 70, gateCm: 80, titleChars: 64, clueChars: 220, bytes: 24576,
});
export const OBSERVATION_STYLES = Object.freeze({defter:"Defter",mercek:"Mercek",numune:"Numune"});
export type ObservationStyle = keyof typeof OBSERVATION_STYLES;
export const PROJECT_ROUTE_LIMITS = Object.freeze({ minEdges: 2, maxEdges: 6, stagingCm: 60, labelChars: 64, bytes: 8192 });
export const PROJECT_PASSAGE_BOUNDS = Object.freeze({ xMin: -198, xMax: 198, depthMin: 110, depthMax: 210 });
const SHA = /^[a-f0-9]{64}(?![\s\S])/u;
const INTEGER = /^-?(?:0|[1-9][0-9]{0,2})(?![\s\S])/u;
const UNSAFE_NAME = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const LABEL = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’()-]*$/u;
const encoder = new TextEncoder();

export type PassageSide = Readonly<{ package: string; room: string; name: string; x: string; depth: string }>;
export type ProjectPassageDraft = Readonly<{ exit: PassageSide; arrival: PassageSide; actor: string; portable: boolean }>;
export type PassageEndpoint = Readonly<{ paket: number; mekan: string; ad: string; x_cm: number; derinlik_cm: number }>;
export type ProjectPassagePlan = Readonly<{
  surum: 1;
  calisma_sha256: string;
  oyuncu: Readonly<{ paket: number; kimlik: string; tasima: true }>;
  baglantilar: readonly [Readonly<{ kimlik: string; cikis: PassageEndpoint; varis: PassageEndpoint }>];
}>;
export type PassageReview = Readonly<{ plan: ProjectPassagePlan; sourceLabel: string; destinationLabel: string; actorLabel: string }>;
export type PassageReceipt = Readonly<{ byteView: Uint8Array<ArrayBuffer>; sha256: string; verified: PassageReview }>;

type PassageLink = Readonly<{ kimlik: string; cikis: PassageEndpoint; varis: PassageEndpoint }>;
export type ProjectRouteEdge = Readonly<{ exit: PassageSide; arrival: PassageSide }>;
export type ProjectRouteDraft = Readonly<{ edges: readonly ProjectRouteEdge[]; actor: string; portable: boolean }>;
export type ProjectRoutePlan = Readonly<{
  surum: 2;
  calisma_sha256: string;
  oyuncu: ProjectPassagePlan["oyuncu"];
  baglantilar: readonly PassageLink[];
}>;
type RoutePreviewEdge = Readonly<{
  sourceLabel: string; destinationLabel: string; stagingDistance?: number;
}>;
export type ProjectRouteReview = Readonly<{
  plan: ProjectRoutePlan;
  actorLabel: string;
  edges: readonly RoutePreviewEdge[];
}>;
export type ProjectRouteReceipt = Readonly<{ byteView: Uint8Array<ArrayBuffer>; sha256: string; verified: ProjectRouteReview }>;

export type ObservationDraft = Readonly<{ name: string; clue: string; x: string; depth: string; resident: string; style: string }>;
export type ObservationGroups = Readonly<Record<string,readonly ObservationDraft[]>>;
export type ObservationRoom = Readonly<{ key: string; side: PassageSide; label: string }>;
export type ProjectObservation = Readonly<{
  ad: string; metin: string; x_cm: number; derinlik_cm: number; karakter: string|null; tur: ObservationStyle;
}>;
export type ProjectObservationGroup = Readonly<{ paket: number; mekan: string; gozlemler: readonly ProjectObservation[] }>;
export type ProjectObservationPlan = Omit<ProjectRoutePlan,"surum"> & Readonly<{
  surum: 4; ipuclari: readonly ProjectObservationGroup[];
}>;
export type ProjectObservationReview = Readonly<{
  plan: ProjectObservationPlan; actorLabel: string; edges: readonly RoutePreviewEdge[]; rooms: readonly ObservationRoom[];
}>;
export type ProjectObservationReceipt = Readonly<{
  byteView: Uint8Array<ArrayBuffer>; sha256: string; verified: ProjectObservationReview;
}>;

export type DecisionDraft = Readonly<{question:string;first:string;second:string;right:string;retry:string;accept:string}>;
export type DecisionGroups = Readonly<Record<string,DecisionDraft>>;
export type ProjectDecision = Readonly<{
  soru:string;secenekler:readonly [string,string];dogru:0|1;yanlis_yanit:string;dogru_yanit:string;
}>;
export type ProjectDecisionPlan = Omit<ProjectObservationPlan,"surum"|"ipuclari"> & Readonly<{
  surum:5; ipuclari:readonly (ProjectObservationGroup & Readonly<{karar:ProjectDecision}>)[];
}>;
export type ProjectDecisionReview = Omit<ProjectObservationReview,"plan"> & Readonly<{plan:ProjectDecisionPlan}>;
export type ProjectDecisionReceipt = Readonly<{
  byteView:Uint8Array<ArrayBuffer>;sha256:string;verified:ProjectDecisionReview;
}>;

export type BranchDraft=Readonly<{question:string;first:string;second:string;firstResult:string;secondResult:string;
  recall:string;firstRecall:string;secondRecall:string}>;
export type BranchGroups=Readonly<Record<string,BranchDraft>>;
export type ProjectBranch=Readonly<{soru:string;secenekler:readonly [string,string];sonuclar:readonly [string,string];
  hatirla:null|Readonly<{paket:number;mekan:string;yanitlar:readonly [string,string]}>}>;
export type ProjectBranchPlan=Omit<ProjectObservationPlan,"surum"|"ipuclari"> & Readonly<{
  surum:6;ipuclari:readonly (ProjectObservationGroup & Readonly<{karar:ProjectBranch}>)[];
}>;
export type ProjectBranchReview=Omit<ProjectObservationReview,"plan"> & Readonly<{plan:ProjectBranchPlan}>;
export type ProjectBranchReceipt=Readonly<{
  byteView:Uint8Array<ArrayBuffer>;sha256:string;verified:ProjectBranchReview;
}>;

export type ProjectDiamondPlan=Omit<ProjectBranchPlan,"surum"> & Readonly<{
  surum:7;yol:Readonly<{secimler:readonly [string,string];donusler:readonly [string,string]}>;
}>;
export type ProjectDiamondReview=Omit<ProjectBranchReview,"plan"> & Readonly<{plan:ProjectDiamondPlan}>;
export type ProjectDiamondReceipt=Readonly<{
  byteView:Uint8Array<ArrayBuffer>;sha256:string;verified:ProjectDiamondReview;
}>;


function blankSide(): PassageSide {
  return { package: "", room: "", name: "", x: "", depth: "" };
}

export function emptyProjectPassage(): ProjectPassageDraft {
  return { exit: blankSide(), arrival: blankSide(), actor: "", portable: false };
}

const key = (name: string) => name.normalize("NFKC").replace(/ +/g," ").trim().toLocaleLowerCase("tr-TR");

export function integerWithin(raw: string, low: number, high: number): number | undefined {
  if (!INTEGER.test(raw)) return;
  const number=Number(raw);
  if (!Number.isSafeInteger(number) || number<low || number>high) return;
  return number===0?0:number;
}

export function passageBatch(proof: CheckedStoryProject, value: string) {
  return proof.batches.find(batch => String(batch.number)===value);
}

export function passageActors(proof: CheckedStoryProject, side: PassageSide) {
  return passageBatch(proof,side.package)?.story.characters.filter(actor => actor.location===side.room) ?? [];
}

type Edit = Readonly<{
  side: "exit" | "arrival";
  field: keyof PassageSide;
  value: string;
}>;

/** Clearing a selected slice invalidates any assumptions about its floor or actor.
 * If the destination turns out to collide with the source, make it unselected,
 * never substitute another package or carry the user's old measurements across.
 */
export function editPassage(draft:ProjectPassageDraft, edit:Edit): ProjectPassageDraft {
  const prior=draft[edit.side];
  if (prior[edit.field]===edit.value) return draft;
  let next={ ...prior,[edit.field]:edit.value };
  if (edit.field==="package") {
    next={...blankSide(),package:edit.value};
  } else if (edit.field==="room") {
    next={...blankSide(),package:prior.package,room:edit.value};
  }
  if (edit.side==="arrival") {
    return { ...draft,arrival:next,portable:false };
  }
  const movingSource=edit.field==="package"||edit.field==="room";
  const pairCollision=edit.field==="package"&&edit.value===draft.arrival.package;
  return { ...draft,exit:next,arrival:pairCollision?blankSide():draft.arrival,
    actor:movingSource?"":draft.actor,portable:false };
}

function endpoint(proof: CheckedStoryProject,side: PassageSide,label: string,format:"passage"|"route"="passage") {
  const maxChars=format==="route"?PROJECT_ROUTE_LIMITS.labelChars:48;
  const pack=passageBatch(proof,side.package);
  if (!pack) throw Error(`${label} için bir paket seç.`);
  const room=pack.story.locations.find(place=>place.id===side.room);
  if (!room) throw Error(`${label} için seçili paketten bir mekân dilimi seç.`);
  const display=side.name.trim().normalize("NFC");
  if (UNSAFE_NAME.test(side.name) || !display || (format==="passage"&&!LABEL.test(display))
      || Array.from(display).length>maxChars) {
    throw Error(`${label} adı 1–${maxChars} görünür karakter olmalı.`);
  }
  const { xMin,xMax,depthMin,depthMax }=PROJECT_PASSAGE_BOUNDS;
  const x=integerWithin(side.x,xMin,xMax);
  const z=integerWithin(side.depth,depthMin,depthMax);
  if(x===undefined||z===undefined)throw Error(`${label} için yatay konumu ${xMin}–${xMax}, derinliği ${depthMin}–${depthMax} cm arasında tam sayı gir.`);
  return {
    selection: {paket:pack.number,mekan:room.id,ad:display,x_cm:x,derinlik_cm:z} satisfies PassageEndpoint,
    label: `${room.label} · Paket ${pack.number}`,
  };
}

export function inspectProjectPassage(proof: CheckedStoryProject,workspaceSha:string,draft: ProjectPassageDraft): PassageReview {
  if (!SHA.test(workspaceSha)) throw Error("Önce asıl Godot teslim izini kontrol et.");
  const source=endpoint(proof,draft.exit,"Çıkış");
  const target=endpoint(proof,draft.arrival,"Varış");
  if (source.selection.paket===target.selection.paket) throw Error("Geçit iki ayrı üretim paketini bağlamalı.");
  if (key(source.selection.ad)===key(target.selection.ad)) throw Error("Çıkış ve varışa birbirinden farklı adlar ver.");
  const actor=passageActors(proof,draft.exit).find(candidate=>candidate.id===draft.actor);
  if(!actor)throw Error("Çıkış dilimindeki karakterlerden birini seç.");
  if(!draft.portable)throw Error("Bu karakterin varış dilimine geçmesine açıkça izin ver.");
  return {
    plan: {surum:1,calisma_sha256:workspaceSha,oyuncu:{paket:source.selection.paket,kimlik:actor.id,tasima:true},
      baglantilar:[{kimlik:"paket-gecidi",cikis:source.selection,varis:target.selection}]},
    sourceLabel:source.label,destinationLabel:target.label,actorLabel:actor.name,
  };
}

async function sealReview<T extends { plan: ProjectPassagePlan|ProjectRoutePlan|ProjectObservationPlan|ProjectDecisionPlan|ProjectBranchPlan|ProjectDiamondPlan }>(
  verified:T, missingCrypto:string, tooManyBytes?:{ limit:number; error:string },
):Promise<Readonly<{ byteView: Uint8Array<ArrayBuffer>; sha256: string; verified:T }>> {
  if(!globalThis.crypto?.subtle)throw Error(missingCrypto);
  // The byte hash, including newline/order, is the owner's explicit approval;
  // the native builder independently verifies the selected source and plan.
  const byteView=encoder.encode(JSON.stringify(verified.plan)+"\n");
  if (tooManyBytes&&byteView.byteLength>tooManyBytes.limit) throw Error(tooManyBytes.error);
  const check=new Uint8Array(await crypto.subtle.digest("SHA-256",byteView));
  const sha256=[...check].map(value=>value.toString(16).padStart(2,"0")).join("");
  return {byteView,sha256,verified};
}

export function makePassageReceipt(verified: PassageReview): Promise<PassageReceipt> {
  return sealReview(verified,"Geçit makbuzu için güvenli bir yerel AURA oturumu gerekli.");
}


function blankEdge(): ProjectRouteEdge { return {exit:blankSide(),arrival:blankSide()}; }

export function emptyProjectRoute(): ProjectRouteDraft {
  return {edges:[blankEdge(),blankEdge()],actor:"",portable:false};
}

export function emptyProjectDiamond():ProjectRouteDraft {
  return {...emptyProjectRoute(),edges:[blankEdge(),blankEdge(),blankEdge(),blankEdge()]};
}

export function changeRouteLength(draft:ProjectRouteDraft, change:"append"|"remove-last"):ProjectRouteDraft {
  const size=draft.edges.length;
  if (change==="append" && size<PROJECT_ROUTE_LIMITS.maxEdges) {
    return {...draft,edges:[...draft.edges,blankEdge()],portable:false};
  }
  if (change==="remove-last" && size>PROJECT_ROUTE_LIMITS.minEdges) {
    return {...draft,edges:draft.edges.slice(0,-1),portable:false};
  }
  return draft;
}

/** Never silently copy placement or reconnect the following edge. The user
 * must choose its exact departure slice again if the former link no longer fits. */
export function editRouteEdge(draft:ProjectRouteDraft,index:number,edit:Edit):ProjectRouteDraft {
  const edge=draft.edges[index];
  if (!edge || edge[edit.side][edit.field]===edit.value) return draft;
  const edited=editPassage({...edge,actor:index===0?draft.actor:"",portable:false},edit);
  const updated={exit:edited.exit,arrival:edited.arrival};
  return {...draft,edges:draft.edges.map((item,slot)=>slot===index?updated:item),
    actor:index===0?edited.actor:draft.actor,portable:false};
}

export function pickRouteActor(draft:ProjectRouteDraft, actor:string):ProjectRouteDraft {
  return draft.actor===actor?draft:{...draft,actor,portable:false};
}

const sameSlice = (left:PassageEndpoint,right:PassageEndpoint) => left.paket===right.paket&&left.mekan===right.mekan;
const sliceKey = (part:PassageEndpoint) => `${part.paket}:${part.mekan}`;
// Match story_project_connector's V2 comparison; V1's name rules stay unchanged.
const nativeNameKey = (name:string) => name.normalize("NFC").replace(/[Iİ]/gu,letter=>letter==="I"?"ı":"i").toLowerCase();
const boundaryDistance = (arrival:PassageEndpoint,departure:PassageEndpoint) =>
  Math.hypot(arrival.x_cm-departure.x_cm,arrival.derinlik_cm-departure.derinlik_cm);

export function inspectProjectRoute(proof:CheckedStoryProject,workspaceSha:string,draft:ProjectRouteDraft):ProjectRouteReview {
  if (!SHA.test(workspaceSha)) throw Error("Önce asıl Godot teslim izini kontrol et.");
  const {minEdges,maxEdges,stagingCm}=PROJECT_ROUTE_LIMITS;
  if (!Array.isArray(draft.edges) || draft.edges.length<minEdges || draft.edges.length>maxEdges) {
    throw Error(`Rota ${minEdges}–${maxEdges} sıralı geçit içermeli.`);
  }
  const names=new Set<string>();
  const scenes=new Set<string>();
  const edges:RoutePreviewEdge[]=[];
  const links:PassageLink[]=[];
  for (const [index,edge] of draft.edges.entries()) {
    const step=index+1;
    const departure=endpoint(proof,edge.exit,`${step}. geçidin çıkışı`,"route");
    const arrival=endpoint(proof,edge.arrival,`${step}. geçidin varışı`,"route");
    const source=departure.selection,target=arrival.selection;
    if (source.paket===target.paket) throw Error(`${step}. geçit iki ayrı üretim paketini bağlamalı.`);
    const outName=nativeNameKey(source.ad),inName=nativeNameKey(target.ad);
    if (outName===inName||names.has(outName)||names.has(inName)) {
      throw Error(`${step}. geçitteki tüm çıkış ve varış işaretleri rota boyunca benzersiz olmalı.`);
    }
    names.add(outName); names.add(inName);
    // Previous target is collected independently of the visible room label.
    const previous=links.at(-1)?.varis;
    let stagingDistance: number|undefined;
    if (!previous) scenes.add(sliceKey(source));
    else {
      if (!sameSlice(previous,source)) throw Error(`${step}. çıkış önceki varışla aynı paket ve mekân diliminde olmalı.`);
      stagingDistance=boundaryDistance(previous,source);
      if (stagingDistance<stagingCm) {
        throw Error(`${step}. çıkış önceki varış işaretinden en az ${stagingCm} cm uzakta olmalı.`);
      }
    }
    if (scenes.has(sliceKey(target))) throw Error(`${step}. geçit daha önce kullanılan mekân dilimine geri dönemez.`);
    scenes.add(sliceKey(target));
    edges.push({sourceLabel:departure.label,destinationLabel:arrival.label,
      ...(stagingDistance===undefined?{}:{stagingDistance})});
    links.push({kimlik:`rota-gecidi-${step}`,cikis:source,varis:target});
  }
  const actor=passageActors(proof,draft.edges[0].exit).find(person=>person.id===draft.actor);
  if (!actor) throw Error("İlk çıkış dilimindeki karakterlerden birini seç.");
  if (draft.edges.some(edge=>passageActors(proof,edge.arrival).some(person=>person.id===actor.id))) {
    throw Error("Taşınan oyuncu varış dilimlerinden birinde zaten bulunuyor.");
  }
  if (!draft.portable) throw Error("Bu karakterin yalnız onaylanan rota boyunca taşınmasına açıkça izin ver.");
  return {
    actorLabel:actor.name,edges,plan:{surum:2,calisma_sha256:workspaceSha,
      oyuncu:{paket:links[0].cikis.paket,kimlik:actor.id,tasima:true},baglantilar:links},
  };
}

export function makeRouteReceipt(verified:ProjectRouteReview):Promise<ProjectRouteReceipt> {
  return sealReview(verified,"Rota makbuzu için güvenli bir yerel AURA oturumu gerekli.",
    {limit:PROJECT_ROUTE_LIMITS.bytes,error:"Paket rotası 8 KiB sınırını aştı."});
}


export function blankObservation(): ObservationDraft {
  return {name:"",clue:"",x:"",depth:"",resident:"",style:""};
}

/** No fallback based on visible labels. An incomplete or disconnected topology
 * does not supply an observation room, and a repeated variant never aliases. */
export function observationRooms(proof:CheckedStoryProject,draft:ProjectRouteDraft): readonly ObservationRoom[] {
  const prior=new Set<string>();
  const rooms:ObservationRoom[]=[];
  if (!draft.edges.length) return rooms;
  for (const [index,edge] of draft.edges.entries()) {
    if (!edge.exit.package || !edge.exit.room || !edge.arrival.package || !edge.arrival.room) return [];
    if (edge.exit.package===edge.arrival.package) return [];
    const previous=draft.edges[index-1]?.arrival;
    if (previous&&(previous.package!==edge.exit.package || previous.room!==edge.exit.room)) return [];
    for (const side of index===0?[edge.exit,edge.arrival]:[edge.arrival]) {
      const roomKey=side.package+":"+side.room;
      const pack=passageBatch(proof,side.package);
      const room=pack?.story.locations.find(candidate=>candidate.id===side.room);
      if (!room || prior.has(roomKey)) return [];
      prior.add(roomKey);
      rooms.push({key:roomKey,side,label:`${room.label} · Paket ${side.package} · ${side.room}`});
    }
  }
  return rooms;
}

export function diamondRooms(proof:CheckedStoryProject,draft:ProjectRouteDraft):readonly ObservationRoom[] {
  if (draft.edges.length!==4) return [];
  const [a,b,c,d]=draft.edges;
  const same=(left:PassageSide,right:PassageSide)=>left.package===right.package&&left.room===right.room;
  if (!same(a.exit,b.exit)||!same(a.arrival,c.exit)||!same(b.arrival,d.exit)||!same(c.arrival,d.arrival)) return [];
  const rooms:ObservationRoom[]=[];
  for (const side of [a.exit,a.arrival,b.arrival,c.arrival]) {
    const room=passageBatch(proof,side.package)?.story.locations.find(candidate=>candidate.id===side.room);
    if (!room) return [];
    rooms.push({key:side.package+":"+side.room,side,label:`${room.label} · Paket ${side.package} · ${side.room}`});
  }
  return new Set(rooms.map(room=>room.key)).size===4?rooms:[];
}

export function pruneObservations<T>(
  groups:Readonly<Record<string,T>>,proof:CheckedStoryProject,next:ProjectRouteDraft,
):Readonly<Record<string,T>> {
  const keys=new Set<string>();
  for (const edge of next.edges) {
    for (const side of [edge.exit,edge.arrival]) {
      const room=passageBatch(proof,side.package)?.story.locations.find(candidate=>candidate.id===side.room);
      if (room) keys.add(side.package+":"+room.id);
    }
  }
  return Object.fromEntries([...keys].filter(key=>groups[key]!==undefined).map(key=>[key,groups[key]]));
}

function visibleText(raw:string,max:number,label:string) {
  const text=raw.trim().normalize("NFC");
  if (!text || Array.from(text).length>max || UNSAFE_NAME.test(raw)) {
    throw Error(`${label} 1–${max} görünür karakterlik düz metin olmalı.`);
  }
  return text;
}

export function inspectProjectObservations(
  proof:CheckedStoryProject, workspaceSha:string, draft:ProjectRouteDraft, groups:ObservationGroups, approved:boolean,
):ProjectObservationReview {
  const route=inspectProjectRoute(proof,workspaceSha,draft);
  const rooms=observationRooms(proof,draft);
  const links=route.plan.baglantilar;
  if (rooms.length!==links.length+1) throw Error("Gözlem odaları sıra ile asıl rota dilimleri olmalı.");
  const gates=rooms.map((_,index)=>[links[index-1]?.varis, links[index]?.cikis].filter(part=>part!==undefined));
  const approvedGroups=compileObservations(proof,rooms,gates,route.plan.oyuncu.kimlik,groups,approved);
  return {actorLabel:route.actorLabel,edges:route.edges,rooms,plan:{surum:4,
    calisma_sha256:workspaceSha,oyuncu:route.plan.oyuncu,baglantilar:links,ipuclari:approvedGroups}};
}

function compileObservations(proof:CheckedStoryProject,rooms:readonly ObservationRoom[],
  boundaries:readonly (readonly PassageEndpoint[])[],player:string,groups:ObservationGroups,approved:boolean,
):readonly ProjectObservationGroup[] {
  const {stations,separationCm,gateCm,titleChars,clueChars}=PROJECT_OBSERVATION_LIMITS;
  const approvedGroups=rooms.map((room,index)=>{
    const rows=groups[room.key] ?? [];
    if (!Array.isArray(rows) || rows.length<1 || rows.length>stations) {
      throw Error(`${room.label}: sırayla 1–${stations} yerel gözlem ekle.`);
    }
    const gates=boundaries[index];
    const residents=passageActors(proof,room.side).filter(actor=>actor.id!==player);
    const observations:ProjectObservation[]=[];
    for (const [i,row] of rows.entries()) {
      const prefix=`${room.label} · Gözlem ${i+1}`;
      const display=visibleText(row.name,titleChars,prefix+" adı");
      const clue=visibleText(row.clue,clueChars,prefix+" metni");
      if (!Object.hasOwn(OBSERVATION_STYLES,row.style)) throw Error(`${prefix}: bir nesne türü seç.`);
      const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
      const x=integerWithin(row.x,xMin,xMax), z=integerWithin(row.depth,depthMin,depthMax);
      if (x===undefined || z===undefined) throw Error(`${prefix}: sınırlar içinde tam santimetre gir.`);
      const distant=(part:{x_cm:number;derinlik_cm:number})=>Math.hypot(part.x_cm-x,part.derinlik_cm-z);
      if (gates.some(gate=>distant(gate)<gateCm)) throw Error(`${prefix}: her onaylı eşikten en az ${gateCm} cm uzakta olmalı.`);
      if (observations.some(prior=>distant(prior)<separationCm)) {
        throw Error(`${prefix}: aynı mekândaki diğer gözlemlerden en az ${separationCm} cm uzakta olmalı.`);
      }
      if (row.resident && !residents.some(actor=>actor.id===row.resident)) {
        throw Error(`${prefix}: yalnız bu dilimdeki başka gerçek bir kişiye bağlanabilir.`);
      }
      observations.push({ad:display,metin:clue,x_cm:x,derinlik_cm:z,karakter:row.resident||null,tur:row.style as ObservationStyle});
    }
    return {paket:Number(room.side.package),mekan:room.side.room,gozlemler:observations};
  });
  if (!approved) throw Error("Yerel dosyaya bu gözlemlerin eklenmesini açıkça onayla.");
  return approvedGroups;
}

export function makeObservationReceipt(verified:ProjectObservationReview):Promise<ProjectObservationReceipt> {
  return sealReview(verified,"Gözlem izi için güvenli bir yerel AURA oturumu gerekli.",
    {limit:PROJECT_OBSERVATION_LIMITS.bytes,error:"Gözlem rotası 24 KiB sınırını aştı."});
}

export function blankDecision():DecisionDraft {
  return {question:"",first:"",second:"",right:"",retry:"",accept:""};
}

export function inspectProjectDecisions(proof:CheckedStoryProject,workspaceSha:string,draft:ProjectRouteDraft,
  observations:ObservationGroups, observationsApproved:boolean, decisions:DecisionGroups, decisionsApproved:boolean,
):ProjectDecisionReview {
  const inspected=inspectProjectObservations(proof,workspaceSha,draft,observations,observationsApproved);
  const {question,option,reply}=PROJECT_DECISION_LIMITS;
  const evaluated=inspected.plan.ipuclari.map((group,index)=>{
    const room=inspected.rooms[index];
    const current=decisions[room.key]??blankDecision();
    const prefix=room.label+" · karar";
    const prompt=visibleText(current.question,question,prefix+" sorusu");
    const first=visibleText(current.first,option,prefix+" birinci seçeneği");
    const second=visibleText(current.second,option,prefix+" ikinci seçeneği");
    if (nativeNameKey(first)===nativeNameKey(second)) throw Error(`${prefix}: iki seçenek birbirinden farklı olmalı.`);
    if (current.right!=="0"&&current.right!=="1") throw Error(`${prefix}: dayanaklı seçeneği açıkça işaretle.`);
    const retry=visibleText(current.retry,reply,prefix+" tekrar yanıtı");
    const accept=visibleText(current.accept,reply,prefix+" dayanaklı yanıtı");
    if (nativeNameKey(retry)===nativeNameKey(accept)) throw Error(`${prefix}: karar ve tekrar yanıtları birbirinden farklı olmalı.`);
    const decision:ProjectDecision={soru:prompt,secenekler:[first,second],dogru:current.right==="0"?0:1,
      yanlis_yanit:retry,dogru_yanit:accept};
    return {...group,karar:decision};
  });
  if (!decisionsApproved) throw Error("Bu kararlara ve iki yanıtına yerel dosya için açıkça izin ver.");
  return {...inspected,plan:{...inspected.plan,surum:5,ipuclari:evaluated}};
}

export function makeDecisionReceipt(verified:ProjectDecisionReview):Promise<ProjectDecisionReceipt> {
  return sealReview(verified,"Karar izi için güvenli bir yerel AURA oturumu gerekli.",
    {limit:PROJECT_DECISION_LIMITS.bytes,error:"Karar rotası 32 KiB sınırını aştı."});
}

export function blankBranch():BranchDraft {
  return {question:"",first:"",second:"",firstResult:"",secondResult:"",recall:"",firstRecall:"",secondRecall:""};
}

function narrativePair(first:string,second:string,max:number,prefix:string):readonly [string,string] {
  const values=[visibleText(first,max,prefix+" birinci metni"),visibleText(second,max,prefix+" ikinci metni")] as const;
  if (nativeNameKey(values[0])===nativeNameKey(values[1])) throw Error(`${prefix}: iki metin birbirinden farklı olmalı.`);
  return values;
}

export function inspectProjectBranches(proof:CheckedStoryProject,workspaceSha:string,draft:ProjectRouteDraft,
  observations:ObservationGroups,observationsApproved:boolean,branches:BranchGroups,branchesApproved:boolean,
):ProjectBranchReview {
  const inspected=inspectProjectObservations(proof,workspaceSha,draft,observations,observationsApproved);
  const compiled=compileBranches(inspected.plan.ipuclari,inspected.rooms,branches,branchesApproved);
  return {...inspected,plan:{...inspected.plan,surum:6,ipuclari:compiled}};
}

function compileBranches(groups:readonly ProjectObservationGroup[],rooms:readonly ObservationRoom[],
  branches:BranchGroups,approved:boolean,diamond=false,
):readonly (ProjectObservationGroup & Readonly<{karar:ProjectBranch}>)[] {
  const {question,option,reply}=PROJECT_DECISION_LIMITS;
  const compiled=groups.map((group,index)=>{
    const room=rooms[index];
    const branch=branches[room.key]??blankBranch();
    const prefix=room.label+" · sonuç";
    const prompt=visibleText(branch.question,question,prefix+" sorusu");
    const choices=narrativePair(branch.first,branch.second,option,prefix+" seçenekleri");
    const outcomes=narrativePair(branch.firstResult,branch.secondResult,reply,prefix+" yanıtları");
    const earlier=branch.recall?rooms.slice(0,diamond?Math.min(index,1):index).find(prior=>prior.key===branch.recall):undefined;
    if (branch.recall&&!earlier) throw Error(`${prefix}: yalnız daha önceki tam onaylı mekânın kararını hatırlayabilirsin.`);
    const recall=earlier?{paket:Number(earlier.side.package),mekan:earlier.side.room,
      yanitlar:narrativePair(branch.firstRecall,branch.secondRecall,reply,prefix+" geçmiş sonuçları")}:null;
    return {...group,karar:{soru:prompt,secenekler:choices,sonuclar:outcomes,hatirla:recall}};
  });
  if (!approved) throw Error("Bu seçimlerin sonuçlarına ve seçilen geçmiş dayanağına yerel dosya için açıkça izin ver.");
  return compiled;
}

export function makeBranchReceipt(verified:ProjectBranchReview):Promise<ProjectBranchReceipt> {
  return sealReview(verified,"Sonuç izi için güvenli bir yerel AURA oturumu gerekli.",
    {limit:PROJECT_DECISION_LIMITS.bytes,error:"Sonuç rotası 32 KiB sınırını aştı."});
}

export function inspectProjectDiamond(proof:CheckedStoryProject,workspaceSha:string,draft:ProjectRouteDraft,
  observations:ObservationGroups,observationsApproved:boolean,branches:BranchGroups,branchesApproved:boolean,
):ProjectDiamondReview {
  const rooms=diamondRooms(proof,draft);
  if (rooms.length!==4) throw Error("Dört geçit aynı ayrım, iki farklı dal ve aynı birleşimden oluşmalı.");
  const first=inspectProjectRoute(proof,workspaceSha,{...draft,edges:[draft.edges[0],draft.edges[2]]});
  const second=inspectProjectRoute(proof,workspaceSha,{...draft,edges:[draft.edges[1],draft.edges[3]]});
  const [a,b,c,d]=[first.plan.baglantilar[0],second.plan.baglantilar[0],
                   first.plan.baglantilar[1],second.plan.baglantilar[1]];
  const names=[a,b,c,d].flatMap(edge=>[nativeNameKey(edge.cikis.ad),nativeNameKey(edge.varis.ad)]);
  if (new Set(names).size!==names.length) throw Error("Dört geçidin sekiz işaret adı birbirinden farklı olmalı.");
  const boundaries=[[a.cikis,b.cikis],[a.varis,c.cikis],[b.varis,d.cikis],[c.varis,d.varis]];
  for (const [i,[one,two]] of boundaries.entries()) {
    if(boundaryDistance(one,two)<PROJECT_ROUTE_LIMITS.stagingCm){
      throw Error(`${rooms[i].label}: iki onaylı işaret en az ${PROJECT_ROUTE_LIMITS.stagingCm} cm ayrı olmalı.`);
    }
  }
  const clues=compileObservations(proof,rooms,boundaries,first.plan.oyuncu.kimlik,observations,observationsApproved);
  const compiled=compileBranches(clues,rooms,branches,branchesApproved,true);
  const links=[a,b,c,d].map((edge,index)=>({...edge,kimlik:`ayrim-gecidi-${index+1}`}));
  return {actorLabel:first.actorLabel,edges:[first.edges[0],second.edges[0],first.edges[1],second.edges[1]],rooms,
    plan:{surum:7,calisma_sha256:workspaceSha,oyuncu:first.plan.oyuncu,baglantilar:links,ipuclari:compiled,
      yol:{secimler:[links[0].kimlik,links[1].kimlik],donusler:[links[2].kimlik,links[3].kimlik]}}};
}

export function makeDiamondReceipt(verified:ProjectDiamondReview):Promise<ProjectDiamondReceipt> {
  return sealReview(verified,"Ayrım izi için güvenli bir yerel AURA oturumu gerekli.",
    {limit:PROJECT_DECISION_LIMITS.bytes,error:"Ayrım rotası 32 KiB sınırını aştı."});
}
