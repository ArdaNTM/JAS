import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { PROPOSAL_BYTES, readLocalRoleProposal, type Role, type RoleSuggestion } from "./storyRoleAdoption";

export const ROLE_REVISION_FILE="duzenlenen-rol-onerisi.json";
export const ROLE_REVISION_FIELDS = {
  rol:{ label:"Rolün adı", max:74 },
  amac:{ label:"Öyküdeki somut amacı", max:160 },
  gerekce:{ label:"Bu role neden ihtiyaç var?", max:200 },
} as const;
export type RevisedRoleField=keyof typeof ROLE_REVISION_FIELDS;
export type RoleFields=Pick<Role,RevisedRoleField>;
export type RoleEdits=ReadonlyMap<string,RoleFields>;
export type RoleFieldDelta = Readonly<{
  id:string; order:number; field:RevisedRoleField; before:string; after:string;
}>;
const fields=Object.keys(ROLE_REVISION_FIELDS) as RevisedRoleField[];
const hashPattern=/^[a-f0-9]{64}(?![\s\S])/u;

export type RoleRevision = Readonly<{
  roles:RoleSuggestion;
  deltas:readonly RoleFieldDelta[];
  rationaleChanged:boolean;
  bytes:ArrayBuffer;
  originalSha:string;
  revisedSha:string;
}>;

export function candidateRoles(original:RoleSuggestion,changes:RoleEdits,rationale:string) {
  const valid=new Set(original.roles.map(role=>role.kimlik));
  if(Array.from(changes.keys()).some(id=>!valid.has(id))) {
    throw Error("Rol kimlikleri değiştirilmez; yalnız mevcut rollerin metnini düzenle.");
  }
  return {
    rationale:rationale.trim(),
    roles: original.roles.map(row=>{
      const pick=changes.get(row.kimlik)??row;
      return {kimlik:row.kimlik,rol:pick.rol.trim(),amac:pick.amac.trim(),gerekce:pick.gerekce.trim()};
    }),
  };
}

export function remainingLongRoles(rows:readonly Role[]) {
  return rows.filter(item=>Array.from(item.rol.trim()).length>ROLE_REVISION_FIELDS.rol.max);
}

function bytesOf(candidate:RoleSuggestion,source:string) {
  return new TextEncoder().encode(JSON.stringify({
    surum:1,kaynak_sha256:source,onerilen_sayi:candidate.roles.length,gerekce:candidate.rationale,roller:candidate.roles,
  })+"\n").buffer;
}

async function hash(raw:ArrayBuffer) {
  if(!globalThis.crypto?.subtle) throw Error("İnceleme izini güvenli AURA oturumunda hesapla.");
  const output=await crypto.subtle.digest("SHA-256",raw);
  return Array.from(new Uint8Array(output),b=>b.toString(16).padStart(2,"0")).join("");
}

export async function inspectRoleRevision(base:ArrayBuffer,source:string,requested:number|undefined,
  changes:RoleEdits,rationale:string):Promise<RoleRevision> {
  if(!hashPattern.test(source)) throw Error("Önce özgün kurgu başlangıcını doğrula.");
  const captured=base.slice(0);
  const original=readLocalRoleProposal(captured,source,requested);
  const draft=candidateRoles(original,changes,rationale);
  const over=remainingLongRoles(draft.roles);
  if(over.length) throw Error(`${over.length} rol adı 74 karakteri aşıyor; aktarım için önce kısalt.`);
  const raw=bytesOf(draft,source);
  if(raw.byteLength>PROPOSAL_BYTES) throw Error("Düzenlenen rol önerisi dosya sınırını aşıyor.");
  const next=readLocalRoleProposal(raw,source,requested);
  const deltas=original.roles.flatMap((originalRole,order)=>fields
    .filter(field=>originalRole[field]!==next.roles[order][field])
    .map(field=>({id:originalRole.kimlik,order:order+1,field,before:originalRole[field],after:next.roles[order][field]})));
  const rationaleChanged=next.rationale!==original.rationale;
  if(!deltas.length&&!rationaleChanged) throw Error("Önce en az bir rol metnini veya kadro gerekçesini düzenle.");
  const [originalSha,revisedSha]=await Promise.all([hash(captured),hash(raw)]);
  return {roles:next,deltas,rationaleChanged,bytes:raw,originalSha,revisedSha};
}

export const ROLE_REVISION_DRAFT_FILE="aura-rol-duzenleme-taslagi.json";
export const ROLE_REVISION_DRAFT_LIMIT=PROPOSAL_BYTES*2;

const draftText=(value:unknown,max:number):value is string =>
  typeof value==="string"&&Array.from(value).length<=max&&!/[\p{Cf}\p{Cs}]/u.test(value);

function draftRow(value:unknown,keys:readonly string[]) {
  if(typeof value!=="object"||value===null||Array.isArray(value)||Object.keys(value).length!==keys.length
    ||keys.some(key=>!Object.hasOwn(value,key))) throw Error("Rol düzenleme taslağında beklenmeyen veya eksik alan var.");
  return value as Record<string,unknown>;
}

export async function exportRoleRevisionDraft(raw:ArrayBuffer,source:string,requested:number|undefined,
  edits:RoleEdits,rationale:string):Promise<ArrayBuffer> {
  const base=raw.slice(0);
  const original=readLocalRoleProposal(base,source,requested);
  if(!hashPattern.test(source)) throw Error("Önce özgün kurgu başlangıcını doğrula.");
  candidateRoles(original,edits,rationale);
  const rows=original.roles.filter(item=>edits.has(item.kimlik)).map(item=>{
    const draft=edits.get(item.kimlik)!;
    return {kimlik:item.kimlik,rol:draft.rol,amac:draft.amac,gerekce:draft.gerekce};
  });
  const doc={surum:1,kaynak_sha256:source,ozgun_rol_sha256:await hash(base),
    kadro_gerekcesi:rationale===original.rationale?null:rationale,duzenlemeler:rows};
  const bytes=new TextEncoder().encode(JSON.stringify(doc)+"\n").buffer;
  await restoreRoleRevisionDraft(bytes,base,source,requested);
  return bytes;
}

export async function restoreRoleRevisionDraft(bytes:ArrayBuffer,raw:ArrayBuffer,source:string,requested:number|undefined) {
  const base=raw.slice(0);
  const original=readLocalRoleProposal(base,source,requested);
  const parsed=draftRow(decodeBoundedLocalStoryObject(bytes,ROLE_REVISION_DRAFT_LIMIT),
    ["surum","kaynak_sha256","ozgun_rol_sha256","kadro_gerekcesi","duzenlemeler"]);
  if(parsed.surum!==1||parsed.kaynak_sha256!==source||parsed.ozgun_rol_sha256!==await hash(base)) {
    throw Error("Düzenleme taslağı açık kurgu ve özgün rol dosyasının kesin izine ait değil.");
  }
  if(parsed.kadro_gerekcesi!==null&&!draftText(parsed.kadro_gerekcesi,960)) throw Error("Taslak kadro gerekçesi geçersiz.");
  if(!Array.isArray(parsed.duzenlemeler)||parsed.duzenlemeler.length>original.roles.length) throw Error("Taslak rol listesi geçersiz.");
  const allowed=new Map(original.roles.map((row,index)=>[row.kimlik,index]));
  let last=-1;
  const edits=new Map<string,RoleFields>();
  for(const entry of parsed.duzenlemeler) {
    const row=draftRow(entry,["kimlik","rol","amac","gerekce"]);
    const id=row.kimlik;
    if(typeof id!=="string"||!allowed.has(id)||allowed.get(id)!<=last) {
      throw Error("Taslakta yinelenen, yeri değişen veya özgün listede olmayan rol var.");
    }
    if(!draftText(row.rol,160)||!draftText(row.amac,320)||!draftText(row.gerekce,400)) {
      throw Error("Taslak rol metni görünmeyen karakter içeriyor veya düzenleme sınırını aşıyor.");
    }
    last=allowed.get(id)!;
    edits.set(id,{rol:row.rol,amac:row.amac,gerekce:row.gerekce});
  }
  return {edits,rationale:typeof parsed.kadro_gerekcesi==="string"?parsed.kadro_gerekcesi:original.rationale};
}
