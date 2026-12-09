import { ROLE_REVIEW_LIMIT, type ApprovedRoleReference } from "./storyRoleAdoption";

const SHA = /^[a-f0-9]{64}(?![\s\S])/u;
export const ROLE_HANDOFF_BYTES=2048;
export type RoleHandoff = Readonly<{
  surum:1; islem:"rol-oner"|"kadro-taslagi"; kaynak_sha256:string; rol_sayisi:number|null; rol_sha256:string|null;
}>;
export const ROLE_HANDOFF_NAMES={
  "rol-oner":{ job:"rol-onerisi-istegi.json",result:"rol-onerisi.json" },
  "kadro-taslagi":{ job:"kadro-taslagi-istegi.json",result:"kadro-taslagi.json" },
} as const;

export function proposeHandoff(source:string,wanted:number|undefined) {
  if(!SHA.test(source)) throw Error("Önce kurgu başlangıcının tam izini hesapla.");
  if (wanted!==undefined && (!Number.isInteger(wanted)||wanted<1||wanted>ROLE_REVIEW_LIMIT)) {
    throw Error(`Bir öneri dosyası için 1–${ROLE_REVIEW_LIMIT} arası bir tam sayı gir.`);
  }
  return {surum:1,islem:"rol-oner",kaynak_sha256:source,rol_sayisi:wanted??null,rol_sha256:null} satisfies RoleHandoff;
}

export function adoptionHandoff(reference:ApprovedRoleReference) {
  if(!SHA.test(reference.sourceSha)||!SHA.test(reference.roleSha)) throw Error("Önce tam rol ve kaynak izini doğrula.");
  const count=reference.proposal.roles.length;
  if(count<1||count>ROLE_REVIEW_LIMIT||(reference.requested!==undefined&&count!==reference.requested)) {
    throw Error("Seçilen roller tam incelenen sayıyla eşleşmeli.");
  }
  return {surum:1,islem:"kadro-taslagi",kaynak_sha256:reference.sourceSha,rol_sayisi:count,rol_sha256:reference.roleSha} satisfies RoleHandoff;
}

export async function inspectHandoff(plan:RoleHandoff):Promise<Readonly<{ plan:RoleHandoff; sha:string; bytes:ArrayBuffer }>> {
  if(!globalThis.crypto?.subtle) throw Error("İşlem belgesini güvenli AURA oturumunda hazırla.");
  const bytes=new TextEncoder().encode(JSON.stringify(plan)+"\n");
  if(bytes.byteLength>ROLE_HANDOFF_BYTES) throw Error("İşlem belgesi yerel boyut sınırını aşıyor.");
  const hashed=await crypto.subtle.digest("SHA-256",bytes);
  const sha=Array.from(new Uint8Array(hashed),value=>value.toString(16).padStart(2,"0")).join("");
  return {plan,sha,bytes:bytes.buffer};
}

export function localCommand(review:Awaited<ReturnType<typeof inspectHandoff>>) {
  const name=ROLE_HANDOFF_NAMES[review.plan.islem];
  if(!SHA.test(review.sha)||!name) throw Error("Önce kesin işlem belgesini incele.");
  // No source text, model ID, uploaded filename or other untrusted contents are interpolated.
  return `python core/scripts/story_narrative_ollama.py --oyku oyku-baslangici.txt --plan ${name.result} --model KURULU_MODEL:ETIKET --islem-belgesi ${name.job} --islem-onayi ${review.sha}`
    +(review.plan.islem==="kadro-taslagi"?" --rol-dosyasi incelenen-roller.json":"");
}
