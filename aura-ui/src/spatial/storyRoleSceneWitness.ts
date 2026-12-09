/** A native witness is evidence for two independently approved deliveries, not a permission or a plan. */
import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import type { ApprovedRoleReference, RoleStoryReceipt } from "./storyRoleAdoption";

export const ROLE_SCENE_WITNESS_BYTES = 56 * 1024;
const sha = /^[a-f0-9]{64}(?![\s\S])/u;
const identifier = /^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const hidden = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
type UnknownRecord = Record<string, unknown>;

function row(value: unknown, keys: readonly string[], label: string): UnknownRecord {
  if (typeof value !== "object" || !value || Array.isArray(value) || Object.keys(value).length !== keys.length
    || !keys.every(key => Object.hasOwn(value,key))) throw Error(label + ": beklenmeyen veya eksik alan var.");
  return value as UnknownRecord;
}
function text(value: unknown, maximum: number, label: string): string {
  if (typeof value !== "string" || value !== value.trim() || !value || Array.from(value).length > maximum || hidden.test(value)) {
    throw Error(label + ": görünür Türkçe metin bekleniyor.");
  }
  return value;
}
function hash(value: unknown): string {
  if (typeof value !== "string" || !sha.test(value)) throw Error("Tanıktaki SHA-256 izi geçersiz.");
  return value;
}
function number(value: unknown, low: number, high: number, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < low || value > high) {
    throw Error(label + ": sayı desteklenen aralığın dışında.");
  }
  return value;
}
function strings(value: unknown, min: number, max: number, limit: number, label: string): string[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw Error(label + ": liste sınırı aşıldı.");
  const found=value.map(item=>text(item,limit,label));
  if (new Set(found).size!==found.length) throw Error(label + ": aynı kayıt tekrar edilmiş.");
  return found;
}

function delivery(value: unknown, expected: RoleStoryReceipt) {
  const item=row(value,["kadro_sha256","teslim_sha256","dizin_sha256","karakter_sayisi","sahne_sayisi"],"Godot teslim tanığı");
  if (hash(item.kadro_sha256)!==expected.sha || item.karakter_sayisi!==expected.characters.length) {
    throw Error("Tanık başka bir kadro kaynağına ait veya farklı sayıda karakter taşıyor.");
  }
  const scenes=number(item.sahne_sayisi,expected.locations.length,expected.characters.length,"Godot sahne sayısı");
  return { sourceSha:expected.sha, receiptSha:hash(item.teslim_sha256), indexSha:hash(item.dizin_sha256), scenes };
}

function actorSide(value: unknown,id: string,source: RoleStoryReceipt) {
  const actor=source.characters.find(actor=>actor.id===id);
  if(!actor)throw Error("Tanık, açık kadroda olmayan karakter içeriyor.");
  const site=source.locations.find(room=>room.id===actor.location);
  if(!site)throw Error("Açık kadronun onaylı mekân dayanağı bulunamadı.");
  const item=row(value,["ad","mekan","mekan_adi","duzen","paket","sahne","kadro","sahne_sha256","karakter_sha256",
    "kemik_sayisi","klipler","ag_sayisi"],"Sahne ve oyuncu tanığı");
  const batch=number(item.paket,1,source.characters.length,"Üretim paketi");
  const scene=`p${String(batch).padStart(4,"0")}-${site.id}`;
  if(item.ad!==actor.name || item.mekan!==site.id || item.duzen!==site.kind || item.sahne!==scene
    || ![site.label,site.label+` · Paket ${batch}`].includes(item.mekan_adi as string)) {
    throw Error("Karakter adı, seçili mekân veya kesin sahne dilimi onaylı kadrodan farklı.");
  }
  const available=new Set(source.characters.filter(person=>person.location===site.id).map(person=>person.id));
  const cast=strings(item.kadro,1,Math.min(25,available.size),32,"Mekân dilimi kadrosu");
  if(!cast.includes(id)||cast.some(person=>!available.has(person))) {
    throw Error("Tanık karakteri yanlış doğrulanmış mekân kadrosuna yerleştiriyor.");
  }
  const clips=strings(item.klipler,2,8,80,"Yerel hareket klipleri");
  if(!clips.includes("Adım") || !clips.includes("Bekleme")) throw Error("Seçilen iskelette yürüme ve bekleme klipleri bulunmuyor.");
  return { actor:actor.name, room:site.id, roomName:item.mekan_adi as string, layout:site.kind, batch, scene, cast, clips,
    packedSceneSha:hash(item.sahne_sha256), packedActorSha:hash(item.karakter_sha256),
    bones:number(item.kemik_sayisi,16,36,"İskelet kemik sayısı"),
    meshes:number(item.ag_sayisi,6,1024,"Mekân ağ sayısı") };
}

export async function inspectRoleSceneWitness(bytes:ArrayBuffer, expectedSha:string, previous:RoleStoryReceipt,
  next:RoleStoryReceipt, roles:ApprovedRoleReference) {
  const expected=hash(expectedSha);
  if(!globalThis.crypto?.subtle)throw Error("Tanık izini güvenli AURA oturumunda incele.");
  // Copy before asynchronous work: decoded and hashed bytes must be one snapshot.
  const snapshot=bytes.slice(0);
  const witness=row(decodeBoundedLocalStoryObject(snapshot,ROLE_SCENE_WITNESS_BYTES),
    ["surum","profil","oyku_sha256","rol_sha256","onceki","sonraki","karakterler"],"Yerel sahne tanığı");
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",snapshot)),
    chunk=>chunk.toString(16).padStart(2,"0")).join("");
  if(digest!==expected)throw Error("Komuttan kaydettiğin tanık izi seçilen dosyayla eşleşmiyor.");
  if(witness.surum!==1 || witness.profil!=="yerel-rol-sahne-tanigi-1" || hash(witness.oyku_sha256)!==roles.sourceSha
    || hash(witness.rol_sha256)!==roles.roleSha || previous.roleSha!==roles.roleSha || next.roleSha!==roles.roleSha) {
    throw Error("Sahne tanığı bu kısa öyküye ve incelenen rollere ait değil.");
  }
  const before=delivery(witness.onceki,previous), after=delivery(witness.sonraki,next);
  if(before.sourceSha===after.sourceSha || before.receiptSha===after.receiptSha) {
    throw Error("Bir tanıkta iki ayrı Godot teslimi olmalı.");
  }
  if(!Array.isArray(witness.karakterler)||witness.karakterler.length<1||witness.karakterler.length>12) {
    throw Error("Tanıkta 1–12 açıkça seçilmiş karakter bulunmalı.");
  }
  const used=new Set<string>();
  const people=witness.karakterler.map(value=>{
    const item=row(value,["kimlik","rol","amac","onceki","sonraki"],"Karakterin iki sahne tanığı");
    const id=text(item.kimlik,32,"Karakter kimliği");
    const anchor=roles.proposal.roles.find(entry=>entry.kimlik===id);
    if(!identifier.test(id)||used.has(id)||!anchor||item.rol!==anchor.rol||item.amac!==anchor.amac) {
      throw Error("Tanıkta yinelenen veya incelenen rolle eşleşmeyen karakter var.");
    }
    used.add(id);
    return { id, role:anchor.rol, goal:anchor.amac,
      before:actorSide(item.onceki,id,previous),after:actorSide(item.sonraki,id,next) };
  });
  return { digest,before,after,people };
}

export type RoleSceneWitness = Awaited<ReturnType<typeof inspectRoleSceneWitness>>;

type ReviewedSide = RoleSceneWitness["before"];
type WitnessActor = RoleSceneWitness["people"][number];

function sameDelivery(left:ReviewedSide,right:ReviewedSide) {
  return left.sourceSha===right.sourceSha && left.receiptSha===right.receiptSha
    && left.indexSha===right.indexSha && left.scenes===right.scenes;
}

/** One comparison can assemble separate bounded files, but never mix studios. */
export function combineRoleSceneWitnesses(parts:readonly RoleSceneWitness[], roles:ApprovedRoleReference) {
  if(!parts.length)return null;
  const [basis]=parts;
  const seen=new Set<string>();
  const people=new Map<string,WitnessActor>();
  for(const item of parts) {
    if(!sameDelivery(item.before,basis.before)||!sameDelivery(item.after,basis.after)) {
      throw Error("Ek tanık dosyası karşılaştırılan aynı iki Godot teslimine ait değil.");
    }
    if(seen.has(item.digest))throw Error("Bu tanık dosyası zaten karşılaştırmaya eklendi.");
    seen.add(item.digest);
    for(const actor of item.people) {
      if(people.has(actor.id))throw Error("Bu karakter başka bir tanık dosyasında zaten seçildi.");
      people.set(actor.id,actor);
    }
  }
  const inRoleOrder=roles.proposal.roles.flatMap(row=>{
    const witness=people.get(row.kimlik);
    if(!witness)return [];
    if(witness.role!==row.rol||witness.goal!==row.amac)throw Error("Birleşik tanıkta rol veya amaç değişti.");
    return [witness];
  });
  if(inRoleOrder.length!==people.size)throw Error("Birleşik tanık açık kadrodan farklı bir kimlik taşıyor.");
  return { before:basis.before,after:basis.after,people:inRoleOrder,parts:parts.map(item=>({
    digest:item.digest,people:item.people.map(actor=>actor.id),
  })) };
}
