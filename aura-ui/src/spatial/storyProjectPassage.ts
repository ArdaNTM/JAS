/** Produce a single review-only handoff for an already-approved native workspace.
 * The app does not load native assets or decide whether the floor is walkable.
 */
import type { CheckedStoryProject } from "./storyProjectPackages";

export const PROJECT_PASSAGE_FILE = "aura-paket-gecidi.json";
export const PROJECT_ROUTE_FILE = "aura-paket-rotasi.json";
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

async function sealReview<T extends { plan: ProjectPassagePlan|ProjectRoutePlan }>(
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
