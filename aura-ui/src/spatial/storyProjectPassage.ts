/** Produce a single review-only handoff for an already-approved native workspace.
 * The app does not load native assets or decide whether the floor is walkable.
 */
import type { CheckedStoryProject } from "./storyProjectPackages";

export const PROJECT_PASSAGE_FILE = "aura-paket-gecidi.json";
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

function endpoint(proof: CheckedStoryProject,side: PassageSide,label: string) {
  const pack=passageBatch(proof,side.package);
  if (!pack) throw Error(`${label} için bir paket seç.`);
  const room=pack.story.locations.find(place=>place.id===side.room);
  if (!room) throw Error(`${label} için seçili paketten bir mekân dilimi seç.`);
  const display=side.name.trim().normalize("NFC");
  if (UNSAFE_NAME.test(side.name) || !LABEL.test(display) || Array.from(display).length>48) {
    throw Error(`${label} adı 1–48 görünür karakter olmalı.`);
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

export async function makePassageReceipt(verified: PassageReview): Promise<PassageReceipt> {
  if(!globalThis.crypto?.subtle)throw Error("Geçit makbuzu için güvenli bir yerel AURA oturumu gerekli.");
  // The byte hash, including newline/order, is the owner's explicit approval;
  // the native builder independently verifies the selected source and plan.
  const byteView=encoder.encode(JSON.stringify(verified.plan)+"\n");
  const check=new Uint8Array(await crypto.subtle.digest("SHA-256",byteView));
  const sha256=[...check].map(value=>value.toString(16).padStart(2,"0")).join("");
  return {byteView,sha256,verified};
}
