/** Own room light placement as a bounded side plan; does not execute tools. */
import { inspectReviewedRoomObservations, type LedgerSlot, type ReviewedRoomObservations } from "./storyProjectLedgerDecor";
import type { CheckedStoryProject } from "./storyProjectPackages";

export {LEDGER_ROUTE_BYTES as LIGHTING_ROUTE_BYTES,validLedgerRouteStamp as validLightingRouteStamp} from "./storyProjectLedgerDecor";
export const LIGHTING_FILE="aura-sahne-isigi.json";
export const LIGHTING_ROOMS=3, LIGHTS_PER_ROOM=2, LIGHT_SEPARATION_CM=60;
export const LIGHT_BOUNDS={
  x: [-198,198], depth: [110,250], height: [170,245], range: [160,500], power: [12,180],
} as const;

export type LightDraft=Readonly<{
  id:string; x:string; depth:string; height:string; range:string;
  beforeColor:string; beforePower:string; afterColor:string; afterPower:string;
}>;
export type LightingSelection=Readonly<{slot:string; lights:readonly LightDraft[]}>;
export type LightComparison=Readonly<{
  id:string; x_cm:number; derinlik_cm:number; yukseklik_cm:number; menzil_cm:number;
  once:Readonly<{renk:string;guc:number}>; sonra:Readonly<{renk:string;guc:number}>;
}>;
export type LightingReceipt=Readonly<{
  bytes:Uint8Array<ArrayBuffer>; sha:string;
  rooms:readonly Readonly<{slot:LedgerSlot; lights:readonly LightComparison[]}>[];
}>;

export const blankRoomLight=(number:number):LightDraft=>({
  id:"isik-"+number,x:number===1?"-85":"85",depth:"175",height:"220",range:"320",
  beforeColor:"#f2c08a",beforePower:"45",afterColor:"#77a8ed",afterPower:"95",
});
const hash=/^[a-f0-9]{64}(?![\s\S])/u, ident=/^[a-z][a-z0-9-]{0,19}(?![\s\S])/u;
const shade=/^#[0-9a-f]{6}(?![\s\S])/u;
const whole=/^(?:0|[1-9]\d{0,3}|-[1-9]\d{0,3})(?![\s\S])/u;
const roomKey=(slot:LedgerSlot)=>slot.paket+":"+slot.mekan;

export function inspectLightingRoute(raw:ArrayBuffer,proof:CheckedStoryProject,workspace:string,stamp:string){
  return inspectReviewedRoomObservations(raw,proof,workspace,stamp);
}

function integer(raw:string,bounds:readonly [number,number],field:string):number {
  const parsed=Number(raw);
  if(!whole.test(raw)||!Number.isSafeInteger(parsed)||parsed<bounds[0]||parsed>bounds[1]) {
    throw Error(`${field}: ${bounds[0]} ile ${bounds[1]} arasında tam sayı gir.`);
  }
  return parsed;
}
function color(raw:string,field:string) {
  if(!shade.test(raw)||raw==="#000000")throw Error(`${field}: siyah olmayan altı basamaklı renk seç.`);
  return raw;
}
function inspectLight(item:LightDraft):LightComparison {
  if(!ident.test(item.id))throw Error("Işık kimliği küçük Latin harf, rakam ve tireyle 1–20 karakter olmalı.");
  const x_cm=integer(item.x,LIGHT_BOUNDS.x,"Yatay yer");
  const derinlik_cm=integer(item.depth,LIGHT_BOUNDS.depth,"Derinlik");
  const yukseklik_cm=integer(item.height,LIGHT_BOUNDS.height,"Yükseklik");
  const menzil_cm=integer(item.range,LIGHT_BOUNDS.range,"Işık menzili");
  const once={renk:color(item.beforeColor,"Önceki renk"),guc:integer(item.beforePower,LIGHT_BOUNDS.power,"Önceki güç")};
  const sonra={renk:color(item.afterColor,"Sonraki renk"),guc:integer(item.afterPower,LIGHT_BOUNDS.power,"Sonraki güç")};
  if(once.renk===sonra.renk&&once.guc===sonra.guc)throw Error("Gözlemden sonra en az renk veya güç değişmeli.");
  return {id:item.id,x_cm,derinlik_cm,yukseklik_cm,menzil_cm,once,sonra};
}
export function readLightingSelection(basis:ReviewedRoomObservations,selection:readonly LightingSelection[]){
  if(!hash.test(basis.sha)||!hash.test(basis.workspace)||!selection.length||selection.length>LIGHTING_ROOMS) {
    throw Error("Aynı onaylı rotada 1–3 ayrı mekân seç.");
  }
  const seen=new Set<string>();
  return selection.map(entry=>{
    const slot=basis.slots.find(item=>item.key===entry.slot);
    if(!slot||seen.has(roomKey(slot)))throw Error("Bir mekân için bu rotadaki tek bir gözlem seç.");
    seen.add(roomKey(slot));
    if(!entry.lights.length||entry.lights.length>LIGHTS_PER_ROOM)throw Error("Her mekâna 1–2 ışık ekle.");
    const lights=entry.lights.map(inspectLight);
    if(lights.length===2) {
      const [a,b]=lights;
      if(a.id===b.id)throw Error("Aynı mekândaki ışık kimlikleri farklı olmalı.");
      if(Math.hypot(a.x_cm-b.x_cm,a.derinlik_cm-b.derinlik_cm)<LIGHT_SEPARATION_CM) {
        throw Error("İki ışığın yatay yerleri arasında en az 60 cm bırak.");
      }
    }
    return {slot,lights};
  });
}
export async function exportLightingDecor(basis:ReviewedRoomObservations,selection:readonly LightingSelection[]):Promise<LightingReceipt>{
  const rooms=readLightingSelection(basis,selection);
  const plan={surum:1,calisma_sha256:basis.workspace,rota_sha256:basis.sha,mekanlar:rooms.map(({slot,lights})=>({
    paket:slot.paket,mekan:slot.mekan,gozlem:slot.gozlem,isiklar:lights,
  }))};
  const bytes=new TextEncoder().encode(JSON.stringify(plan)+"\n");
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  return {bytes,sha:Array.from(digest,value=>value.toString(16).padStart(2,"0")).join(""),rooms};
}
