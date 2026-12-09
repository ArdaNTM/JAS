import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import type { CheckedProjectBatch, CheckedStoryProject } from "./storyProjectPackages";

export const STATION_PLAN_FILE = "peron-kaplama.json";
export const STATION_MAX_BYTES = 2048;
export const STATION_PROFILES = { oyma: "Oyma ve kakma", yivli: "Kabartma yiv" } as const;
export const STATION_FINISHES = {
  cini: { label:"Çini", colors:["#2a8b86","#419a81","#b88b49","#285653"] },
  mese: { label:"Meşe", colors:["#8b532a","#ac713d","#734328","#5d3e2a"] },
  bazalt: { label:"Bazalt", colors:["#505662","#6c7076","#84827f","#393e47"] },
} as const;
export type StationProfile = keyof typeof STATION_PROFILES;
export type StationFinish = keyof typeof STATION_FINISHES;
export type StationSettings = Readonly<{
  baslangic_x_cm:number; genislik_cm:number; yukseklik_cm:number; goz_sayisi:number;
  profil:StationProfile; bitis:StationFinish;
}>;
export type StationPlan = Readonly<{
  surum:1; oyku_sha256:string; mekan:string;
} & StationSettings>;
export type StationEntry = Readonly<{ batch:CheckedProjectBatch; id:string; label:string; key:string }>;
export const STATION_DEFAULTS:StationSettings = {
  baslangic_x_cm:-423, genislik_cm:705, yukseklik_cm:127, goz_sayisi:7, profil:"oyma", bitis:"cini",
};
export const STATION_LIMITS = { left:-431, right:286, minSpan:135, maxSpan:715, minHeight:78, maxHeight:137, minBays:2, maxBays:10 } as const;
export const STATION_FIELDS = [
  ["baslangic_x_cm","Başlangıç X (cm)",STATION_LIMITS.left,-53],
  ["genislik_cm","Genişlik (cm)",STATION_LIMITS.minSpan,STATION_LIMITS.maxSpan],
  ["yukseklik_cm","Yükseklik (cm)",STATION_LIMITS.minHeight,STATION_LIMITS.maxHeight],
  ["goz_sayisi","Göz sayısı",STATION_LIMITS.minBays,STATION_LIMITS.maxBays],
] as const;
const EXACT_SHA = /^[a-f0-9]{64}(?![\s\S])/u;
const LOCAL_ID = /^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;

export function stationEntries(proof:CheckedStoryProject):readonly StationEntry[] {
  return proof.batches.flatMap(batch=>batch.story.locations
    .filter(room=>room.kind==="entry")
    .map(room=>({ batch, key:`${batch.number}:${room.id}`, id:room.id, label:room.label })));
}

export function stationIssue(settings:StationSettings):string|null {
  for (const [key,label,min,max] of STATION_FIELDS) {
    if (!Number.isInteger(settings[key]) || settings[key]<min || settings[key]>max) {
      return `${label}: ${min} ile ${max} arasında tam sayı gir.`;
    }
  }
  if (settings.baslangic_x_cm+settings.genislik_cm>STATION_LIMITS.right) {
    return "Sağ kenar 286 cm'yi geçemez; mevcut kemer ve geçiş alanı korunur.";
  }
  if (settings.genislik_cm < 58*settings.goz_sayisi || settings.genislik_cm > 148*settings.goz_sayisi) {
    return "Her gözün genişliği 58–148 cm olmalı. Genişliği veya göz sayısını değiştir.";
  }
  if (!Object.hasOwn(STATION_PROFILES,settings.profil)||!Object.hasOwn(STATION_FINISHES,settings.bitis)) {
    return "Listeden bir kaplama kesiti ve bir yüzey seç.";
  }
  return null;
}

export function planStation(entry:StationEntry,settings:StationSettings):StationPlan {
  const why=stationIssue(settings);
  if (why) throw new Error(why);
  if (!EXACT_SHA.test(entry.batch.sha)||!LOCAL_ID.test(entry.id)
      || !entry.batch.story.locations.some(room=>room.id===entry.id&&room.kind==="entry")) {
    throw new Error("Onaylı kaynak paketten bir giriş mekânı seç.");
  }
  const {baslangic_x_cm,genislik_cm,yukseklik_cm,goz_sayisi,profil,bitis}=settings;
  return {surum:1,oyku_sha256:entry.batch.sha,mekan:entry.id,baslangic_x_cm,genislik_cm,yukseklik_cm,goz_sayisi,profil,bitis};
}

export function stationText(plan:StationPlan):string {
  return JSON.stringify(plan)+"\n";
}

export async function stationApproval(plan:StationPlan):Promise<Readonly<{ plan:StationPlan; text:string; sha:string }>> {
  const text=stationText(plan);
  const bytes=new TextEncoder().encode(text);
  if (bytes.length>STATION_MAX_BYTES || !globalThis.crypto?.subtle) {
    throw new Error("Kaplama dosyası güvenli yerel oturumda incelenemedi.");
  }
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return {plan,text,sha:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")};
}

// Reopening only a canonical export means review can reproduce its *exact*
// source SHA, not silently approve a normalized/rewritten input file.
export function reopenStation(bytes:ArrayBuffer,entries:readonly StationEntry[]) {
  const data=decodeBoundedLocalStoryObject(bytes,STATION_MAX_BYTES);
  const fields=["surum","oyku_sha256","mekan","baslangic_x_cm","genislik_cm","yukseklik_cm","goz_sayisi","profil","bitis"];
  if (Object.keys(data).length!==fields.length || !fields.every(k=>Object.hasOwn(data,k)) || data.surum!==1) {
    throw new Error("Peron kaplaması dosyasında beklenmeyen veya eksik alan var.");
  }
  const sources=entries.filter(item=>item.id===data.mekan&&item.batch.sha===data.oyku_sha256);
  if (sources.length!==1) throw new Error("Kaplama açık teslimdeki kesin paket ve mekân izine ait değil.");
  const settings:StationSettings={
    baslangic_x_cm:data.baslangic_x_cm as number,genislik_cm:data.genislik_cm as number,
    yukseklik_cm:data.yukseklik_cm as number,goz_sayisi:data.goz_sayisi as number,
    profil:data.profil as StationProfile,bitis:data.bitis as StationFinish,
  };
  if(typeof settings.profil!=="string"||typeof settings.bitis!=="string") throw new Error("Kesit ve yüzey geçersiz.");
  const plan=planStation(sources[0],settings);
  const exact=stationText(plan);
  if(new TextEncoder().encode(exact).length!==bytes.byteLength||new TextDecoder().decode(bytes)!==exact){
    throw new Error("İndirilmiş özgün kaplama dosyasını seç. Değişen dosya yeniden incelenmeli.");
  }
  return {entry:sources[0],plan};
}
