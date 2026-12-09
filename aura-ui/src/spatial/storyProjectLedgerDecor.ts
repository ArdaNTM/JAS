/** Separate optional finish on exact owner-reviewed existing local story stations. */
import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { PROJECT_ROUTE_IMPORT_BYTES, readProjectRouteDraft } from "./storyProjectDiamondImport";
import type { CheckedStoryProject } from "./storyProjectPackages";

export const LEDGER_DECOR_FILE = "aura-defter-dekoru.json";
export const LEDGER_MAX_SLOTS = 6;
export const LEDGER_ANGLE = { min:35, max:80 } as const;
export const LEDGER_ROUTE_BYTES = Math.max(...[4,5,6,7].map(version=>PROJECT_ROUTE_IMPORT_BYTES[version as 4|5|6|7]));
export const LEDGER_FINISHES = {
  ceviz:{ label:"Ceviz", ink:"#9a694e" },
  mese:{ label:"Meşe", ink:"#c79857" },
  petrol:{ label:"Petrol yeşili", ink:"#448787" },
} as const;
export type LedgerFinish = keyof typeof LEDGER_FINISHES;
export type LedgerSlot = Readonly<{
  key:string; paket:number; mekan:string; gozlem:number; name:string; place:string; x:string; depth:string;
}>;
export type LedgerBasis = Readonly<{
  sha:string; workspace:string; version:4|5|6|7; slots:readonly LedgerSlot[];
}>;
export type LedgerChoice = Readonly<{key:string; angle:string; finish:LedgerFinish}>;
export type LedgerReceipt = Readonly<{
  bytes:Uint8Array<ArrayBuffer>; sha:string; rows:readonly {slot:LedgerSlot; finish:LedgerFinish; angle:number}[];
}>;

const exactSha = (value:string)=>/^[a-f0-9]{64}(?![\s\S])/u.test(value);
export const validLedgerRouteStamp = (input:string)=>exactSha(input.trim());
const hashBytes=async(input:BufferSource)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",input)),
  value=>value.toString(16).padStart(2,"0")).join("");

export type ReviewedRoomObservations = Omit<LedgerBasis,"slots"> & Readonly<{
  slots:readonly (LedgerSlot & Readonly<{kind:string}>)[];
}>;

export async function inspectReviewedRoomObservations(raw:ArrayBuffer, proof:CheckedStoryProject,
  workspaceSha:string, approvedRouteSha:string):Promise<ReviewedRoomObservations> {
  if(raw.byteLength<1||raw.byteLength>LEDGER_ROUTE_BYTES)throw Error("Rota dosyası boş veya boyut sınırını aşıyor.");
  const claimed=approvedRouteSha.trim();
  if (!exactSha(workspaceSha)||!exactSha(claimed)) throw Error("Tam Godot teslim ve rota izleri gerekli.");
  // Decode and hash the same private snapshot, including the final newline.
  const snapshot=raw.slice(0);
  const digest=await hashBytes(snapshot);
  if (digest!==claimed) throw Error("Rota dosyası sakladığın kesin izle eşleşmiyor.");
  const version=decodeBoundedLocalStoryObject(snapshot,LEDGER_ROUTE_BYTES).surum;
  if (version!==4&&version!==5&&version!==6&&version!==7) {
    throw Error("Sahne düzenlemek için sürüm 4, 5, 6 veya 7 gözlem rotası seç.");
  }
  const route=readProjectRouteDraft(snapshot,proof,workspaceSha,version);
  const slots:Array<LedgerSlot & {kind:string}>=[];
  for (const [location,observations] of Object.entries(route.observations)) {
    const [pack,room]=location.split(":");
    const number=Number(pack);
    const place=proof.batches.find(batch=>batch.number===number)?.story.locations.find(item=>item.id===room)?.label;
    if (!place) throw Error("Gözlem mekânı açık Godot tesliminde doğrulanamadı.");
    observations.forEach((observation,index)=>{
      slots.push({kind:observation.style,key:location+":"+(index+1),paket:number,mekan:room,
        gozlem:index+1,name:observation.name,place,x:observation.x,depth:observation.depth});
    });
  }
  return {sha:digest,workspace:workspaceSha,version,slots};
}

export async function inspectLedgerRoute(raw:ArrayBuffer, proof:CheckedStoryProject,
  workspaceSha:string, approvedRouteSha:string):Promise<LedgerBasis> {
  const basis=await inspectReviewedRoomObservations(raw,proof,workspaceSha,approvedRouteSha);
  return {...basis,slots:basis.slots.filter(slot=>slot.kind==="defter").map(({kind:_kind,...slot})=>slot)};
}

export async function exportLedgerDecor(basis:LedgerBasis, choices:readonly LedgerChoice[]):Promise<LedgerReceipt> {
  if (!exactSha(basis.sha)||!exactSha(basis.workspace)||!choices.length||choices.length>LEDGER_MAX_SLOTS) {
    throw Error("Aynı rotadan 1–6 ayrı defter seç.");
  }
  const used=new Set<string>();
  const rows=choices.map(({key,angle,finish})=>{
    const slot=basis.slots.find(candidate=>candidate.key===key);
    const degrees=Number(angle);
    if(!slot||used.has(key))throw Error("Yalnız bu rotada görünen farklı defterleri seç.");
    if(!/^\d{2}$/u.test(angle)||!Number.isInteger(degrees)||degrees<LEDGER_ANGLE.min||degrees>LEDGER_ANGLE.max
      ||!Object.hasOwn(LEDGER_FINISHES,finish))throw Error("Kapak açısı 35–80 tam derece ve kaplama listeden olmalı.");
    used.add(key);
    return {slot,finish,angle:degrees};
  });
  const plan={surum:1,calisma_sha256:basis.workspace,rota_sha256:basis.sha,defterler:rows.map(({slot,angle,finish})=>({
    paket:slot.paket,mekan:slot.mekan,gozlem:slot.gozlem,kapak_derece:angle,kaplama:finish,
  }))};
  const bytes=new TextEncoder().encode(JSON.stringify(plan)+"\n");
  return {bytes,sha:await hashBytes(bytes),rows};
}
