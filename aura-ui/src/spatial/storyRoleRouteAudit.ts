/** Compare an exact previous route with a local native audit; never grant a new route. */
import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { PROJECT_PASSAGE_BOUNDS } from "./storyProjectPassage";
import { clueText, type CluePoint } from "./storyProjectClueRoute";
import type { ApprovedRoleReference, RoleStoryReceipt } from "./storyRoleAdoption";

export const ROLE_ROUTE_AUDIT_BYTES=56*1024;
export const ROLE_OLD_ROUTE_BYTES=32*1024;
export const ROLE_ROUTE_FINDINGS=Object.freeze({
  "dilim-yok":"Aynı mekân dilimi yeni teslimde yok",
  "duzen-degisti":"3B düzen değişti",
  "kadro-degisti":"Mekân diliminin kadrosu değişti",
  "sahne-dosyasi-degisti":"Paketli sahnenin dosya izi değişti",
});
type Row=Record<string,unknown>;
type Side="cikis"|"varis";
type RouteFinding=keyof typeof ROLE_ROUTE_FINDINGS;
const digest=/^[a-f0-9]{64}(?![\s\S])/u;
const identifier=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const sceneId=/^p(?!0000)[0-9]{4}-[a-z][a-z0-9-]{0,31}(?![\s\S])/u;

function row(value:unknown,keys:readonly string[],title:string):Row {
  if(typeof value!=="object"||value===null||Array.isArray(value)||Object.keys(value).length!==keys.length
    ||!keys.every(key=>Object.hasOwn(value,key)))throw Error(title+": eksik veya beklenmeyen alan var.");
  return value as Row;
}
function list(value:unknown,min:number,max:number,title:string):unknown[] {
  if(!Array.isArray(value)||value.length<min||value.length>max)throw Error(title+": liste sınırı aşıldı.");
  return value;
}
function word(value:unknown,pattern:RegExp,label:string):string {
  if(typeof value!=="string"||!pattern.test(value))throw Error(label+" geçersiz.");
  return value;
}
function count(value:unknown,min:number,max:number,label:string):number {
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)throw Error(label+" sınırın dışında.");
  return value;
}
function title(value:unknown):string {
  if(typeof value!=="string"||!value.trim()||Array.from(value.trim()).length>64
    ||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value))throw Error("Rota öğesi adı görünür düz metin olmalı.");
  return value.trim();
}
function scene(packet:unknown,room:unknown) {
  return `p${String(count(packet,1,9999,"Mekân paket sırası")).padStart(4,"0")}-${word(room,identifier,"Mekân kimliği")}`;
}
function distinct(values:string[],label:string) {
  if(new Set(values).size!==values.length)throw Error(label+" yinelenemez.");
  return values;
}
function nativeDelivery(value:unknown,source:RoleStoryReceipt) {
  const given=row(value,["kadro_sha256","teslim_sha256","dizin_sha256","karakter_sayisi","sahne_sayisi"],"Godot teslim bilgisi");
  if(given.kadro_sha256!==source.sha||given.karakter_sayisi!==source.characters.length)throw Error("Teslim açık kadro kaynağına ait değil.");
  return {source:source.sha,receipt:word(given.teslim_sha256,digest,"Teslim izi"),index:word(given.dizin_sha256,digest,"Dizin izi"),
    scenes:count(given.sahne_sayisi,source.locations.length,source.characters.length,"Sahne sayısı")};
}
function body(value:unknown,source:RoleStoryReceipt,room:string|null) {
  const identity=word(value,identifier,"Karakter kimliği");
  const actor=source.characters.find(actor=>actor.id===identity);
  if(!actor||(room!==null&&actor.location!==room))throw Error("Rapor karakteri açık kadrodaki mekânında bulamadı.");
  return actor;
}
function ids(value:unknown,source:RoleStoryReceipt,room:string) {
  return distinct(list(value,1,25,"Mekân kadrosu").map(value=>body(value,source,room).id),"Mekân kadrosu");
}
function readPoint(value:unknown) {
  const item=row(value,["paket","mekan","ad","x_cm","derinlik_cm"],"Önceki rota işareti");
  const {xMin,xMax,depthMin,depthMax}=PROJECT_PASSAGE_BOUNDS;
  return {scene:scene(item.paket,item.mekan),room:word(item.mekan,identifier,"Mekân kimliği"),packet:item.paket,
    name:title(item.ad),x:count(item.x_cm,xMin,xMax,"Yatay konum"),
    depth:count(item.derinlik_cm,depthMin,depthMax,"Derinlik")};
}
function impact(value:unknown, prior:ReturnType<typeof readPoint>,old:RoleStoryReceipt,updated:RoleStoryReceipt) {
  const item=row(value,["sahne","mekan","paket","ad","x_cm","derinlik_cm","onceki_duzen","sonraki_duzen",
    "onceki_kadro","sonraki_kadro","sonraki_ayni_mekan_dilimleri","bulgular"],"Rota işaretinin etkisi");
  if(item.sahne!==prior.scene||item.mekan!==prior.room||item.paket!==prior.packet||item.ad!==prior.name
    ||item.x_cm!==prior.x||item.derinlik_cm!==prior.depth)throw Error("Rapor eski rotanın kesin işaret ve konumuyla eşleşmiyor.");
  const oldRoom=old.locations.find(room=>room.id===prior.room);
  const newRoom=updated.locations.find(room=>room.id===prior.room);
  if(!oldRoom||!newRoom||item.onceki_duzen!==oldRoom.kind||item.sonraki_duzen!==newRoom.kind) {
    throw Error("Rapor açık kadrolardaki gerçek mekân düzenlerinden farklı.");
  }
  const sources=distinct(list(item.sonraki_ayni_mekan_dilimleri,1,updated.characters.length,"Yeni eş kimlikli mekân dilimleri")
    .map(value=>word(value,sceneId,"Yeni mekân dilimi")),"Yeni dilimler");
  if(sources.some(name=>!name.endsWith("-"+prior.room)||name.slice(6)!==prior.room))throw Error("Rapor başka mekânı eş kimlikle karıştırıyor.");
  const oldPeople=ids(item.onceki_kadro,old,prior.room);
  const newPeople=item.sonraki_kadro===null?null:ids(item.sonraki_kadro,updated,prior.room);
  if(sources.includes(prior.scene)!==(newPeople!==null))throw Error("Yeni mekân dilimi ile raporlanan kadro durumu tutarsız.");
  const findings=distinct(list(item.bulgular,0,4,"Rota bulguları").map(value=>{
    if(typeof value!=="string"||!Object.hasOwn(ROLE_ROUTE_FINDINGS,value))throw Error("Tanınmayan rota bulgusu.");
    return value;
  }),"Rota bulguları") as RouteFinding[];
  const required:RouteFinding[]=[];
  if(newPeople===null)required.push("dilim-yok");
  if(oldRoom.kind!==newRoom.kind)required.push("duzen-degisti");
  if(newPeople!==null&&JSON.stringify(oldPeople)!==JSON.stringify(newPeople))required.push("kadro-degisti");
  if(findings.filter(item=>item!=="sahne-dosyasi-degisti").join(",")!==required.join(",")
    ||(findings.includes("sahne-dosyasi-degisti")&&newPeople===null))throw Error("Rota bulguları açık kadro ve düzenle uyuşmuyor.");
  return {...prior,oldLayout:oldRoom.kind,newLayout:newRoom.kind,oldPeople,newPeople,sources,findings};
}

async function hash(raw:ArrayBuffer) {
  if(!globalThis.crypto?.subtle)throw Error("Rota etki raporunu güvenli AURA oturumunda incele.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),
    part=>part.toString(16).padStart(2,"0")).join("");
}
function readOldRoute(raw:ArrayBuffer,receipt:string) {
  const parsed=decodeBoundedLocalStoryObject(raw,ROLE_OLD_ROUTE_BYTES);
  const version=count(parsed.surum,1,7,"Eski rota sürümü");
  if(parsed.calisma_sha256!==receipt)throw Error("Eski rota rapordaki orijinal Godot teslimine ait değil.");
  const root=row(parsed,["surum","calisma_sha256","oyuncu","baglantilar",
    ...(version>=3?["ipuclari"]:[]),...(version===7?["yol"]:[])],"Eski rota");
  const player=row(root.oyuncu,["paket","kimlik","tasima"],"Rota oyuncusu");
  if(player.tasima!==true)throw Error("Eski rotada açık oyuncu seçimi yok.");
  const edges=list(root.baglantilar,version===1?1:version===7?4:2,version===1?1:version===7?4:6,"Önceki geçitler")
    .map(value=>row(value,["kimlik","cikis","varis"],"Önceki geçit"));
  const keyed=new Map(edges.map(item=>[word(item.kimlik,identifier,"Geçit kimliği"),item]));
  if(keyed.size!==edges.length)throw Error("Önceki geçit kimliği yinelenmiş.");
  let order=[...keyed.keys()];
  if(version===7) {
    const alternatives=row(root.yol,["secimler","donusler"],"Öykü ayrımı");
    order=distinct([...list(alternatives.secimler,2,2,"Ayrımlar"),...list(alternatives.donusler,2,2,"Birleşimler")]
      .map(value=>word(value,identifier,"Ayrım geçidi kimliği")),"Ayrım geçitleri");
    if(order.some(id=>!keyed.has(id)))throw Error("Önceki ayrım olmayan bir geçide bağlı.");
  }
  return {version,root,player,edges:order.map(id=>({id,cikis:readPoint(keyed.get(id)!.cikis),varis:readPoint(keyed.get(id)!.varis)}))};
}

export async function inspectRoleRouteAudit(file:ArrayBuffer,previousRoute:ArrayBuffer,expectedSha:string,
  old:RoleStoryReceipt,updated:RoleStoryReceipt,roles:ApprovedRoleReference) {
  word(expectedSha,digest,"Komuttaki rapor izi");
  const snapshot=file.slice(0),routeBytes=previousRoute.slice(0);
  const item=row(decodeBoundedLocalStoryObject(snapshot,ROLE_ROUTE_AUDIT_BYTES),
    ["surum","profil","oyku_sha256","rol_sha256","onceki","sonraki","rota_sha256","rota_surumu",
      "oyuncu","gecitler","gozlem_kisileri","karar_dayanaklari"],"Rota etki raporu");
  if(await hash(snapshot)!==expectedSha)throw Error("Komuttaki rapor izi seçilen dosyayla eşleşmiyor.");
  if(item.surum!==1||item.profil!=="yerel-rol-rota-etkisi-1"||item.oyku_sha256!==roles.sourceSha
    ||item.rol_sha256!==roles.roleSha||old.roleSha!==roles.roleSha||updated.roleSha!==roles.roleSha||old.sha===updated.sha) {
    throw Error("Rapor bu kısa öykü ve aynı incelenen rol kadrosuna ait değil.");
  }
  const before=nativeDelivery(item.onceki,old),after=nativeDelivery(item.sonraki,updated);
  if(before.receipt===after.receipt||item.rota_sha256!==await hash(routeBytes))throw Error("Seçilen önceki rota dosyası raporun kesin iziyle eşleşmiyor.");
  const route=readOldRoute(routeBytes,before.receipt);
  if(item.rota_surumu!==route.version)throw Error("Raporlanan eski rota sürümü farklı.");
  const edges=list(item.gecitler,route.edges.length,route.edges.length,"Raporlanan geçitler").map((value,index)=>{
    const end=row(value,["kimlik","cikis","varis"],"Geçit etkisi"), original=route.edges[index];
    if(end.kimlik!==original.id)throw Error("Raporlanan geçit sırası değişti.");
    const compare=(side:Side)=>impact(end[side],original[side],old,updated);
    return {id:original.id,departure:compare("cikis"),arrival:compare("varis")};
  });
  const player=row(item.oyuncu,["kimlik","onceki_sahne","sonraki_sahne","ilk_dilimde","varista_yinelenir"],"Oyuncu yerleşimi");
  const actor=body(route.player.kimlik,updated,null);
  const start=edges[0].departure;
  const next=word(player.sonraki_sahne,sceneId,"Yeni oyuncu dilimi");
  if(player.kimlik!==actor.id||player.onceki_sahne!==start.scene||next.slice(6)!==actor.location
    ||route.player.paket!==start.packet||!start.oldPeople.includes(actor.id)
    ||player.ilk_dilimde!==(next===start.scene)||player.varista_yinelenir!==edges.some(edge=>edge.arrival.scene===next)) {
    throw Error("Rapor oyuncunun önceki veya güncellenen bağını yanlış taşıyor.");
  }
  const endpoints=edges.flatMap(edge=>[edge.departure,edge.arrival]);
  const actorsExpected:{scene:string,name:string,id:string}[]=[];
  const priorClues:CluePoint[]=[];
  const recallsExpected:{scene:string,reference:string}[]=[];
  if(route.version>=3) {
    for(const entry of list(route.root.ipuclari,1,7,"Önceki gözlem mekânları")) {
      if(!entry||typeof entry!=="object"||Array.isArray(entry))throw Error("Önceki gözlem kaydı geçersiz.");
      const block=entry as Row;
      const location=scene(block.paket,block.mekan);
      if(route.version===3) {
        const original=row(block,["paket","mekan","ad","metin","x_cm","derinlik_cm","karakter"],"Önceki ipucu");
        const point=readPoint({paket:original.paket,mekan:original.mekan,ad:original.ad,x_cm:original.x_cm,derinlik_cm:original.derinlik_cm});
        priorClues.push({paket:point.packet as number,mekan:point.room,ad:point.name,x_cm:point.x,derinlik_cm:point.depth,
          metin:clueText(original.metin,220,"Önceki ipucu"),karakter:original.karakter===null?null:body(original.karakter,old,point.room).id});
      }
      const points=route.version===3?[block]:list(block.gozlemler,1,3,"Önceki yerel gözlemler");
      for(const value of points) {
        if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Önceki gözlem kaydı geçersiz.");
        const point=value as Row;
        if(point.karakter!==null)actorsExpected.push({scene:location,name:title(point.ad),id:body(point.karakter,old,block.mekan as string).id});
      }
      if(route.version>=6&&block.karar&&typeof block.karar==="object"&&!Array.isArray(block.karar)) {
        const recall=(block.karar as Row).hatirla;
        if(recall!==null) {
          const info=row(recall,["paket","mekan","yanitlar"],"Önceki karar dayanağı");
          recallsExpected.push({scene:location,reference:scene(info.paket,info.mekan)});
        }
      }
    }
  }
  const observations=list(item.gozlem_kisileri,actorsExpected.length,actorsExpected.length,"Gözlem kişileri").map((value,index)=>{
    const info=row(value,["sahne","ad","karakter","sonraki_sahne","yerinde"],"Gözlem kişisi etkisi");
    const prior=actorsExpected[index],actual=body(info.karakter,updated,null);
    const newScene=word(info.sonraki_sahne,sceneId,"Yeni gözlem kişisi dilimi");
    if(info.sahne!==prior.scene||info.ad!==prior.name||actual.id!==prior.id||newScene.slice(6)!==actual.location
      ||info.yerinde!==(newScene===prior.scene))throw Error("Rapor gözlem kişisinin kesin bağını değiştirdi.");
    return {...prior,person:actual.name,newScene,stayed:info.yerinde as boolean};
  });
  const recalls=list(item.karar_dayanaklari,recallsExpected.length,recallsExpected.length,"Karar dayanakları").map((value,index)=>{
    const info=row(value,["sahne","dayanak_sahne","dayanak_var"],"Karar dayanağı etkisi");
    const prior=recallsExpected[index];
    const reference=endpoints.find(point=>point.scene===prior.reference);
    if(info.sahne!==prior.scene||info.dayanak_sahne!==prior.reference||!reference
      ||info.dayanak_var!==(reference.newPeople!==null))throw Error("Rapor önceki karar dayanağını değiştirdi.");
    return {...prior,exists:info.dayanak_var as boolean};
  });
  return {digest:expectedSha,routeSha:item.rota_sha256 as string,version:route.version,before,after,edges,
    player:{id:actor.id,name:actor.name,oldScene:start.scene,newScene:next,stayed:player.ilk_dilimde as boolean,
      inArrival:player.varista_yinelenir as boolean},observations,recalls,priorClues,priorDiamond:route.version===7?route.root.ipuclari:null};
}
export type RoleRouteAudit=Awaited<ReturnType<typeof inspectRoleRouteAudit>>;
