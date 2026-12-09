import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { MOUTH_DOCKET_POSES, type MouthDocket, type MouthDocketCard, type VerifiedMouthDocketCard } from "./storyPortraitMouthDocket";
import { MOUTH_HEIGHT, MOUTH_WIDTH } from "./storyPortraitMouth";
import { MOUTH_RGB_NAME, RGB_ATLAS_HEIGHT, RGB_ATLAS_WIDTH, type MouthPixelChannels } from "./storyPortraitMouthRgb";

export const MOUTH_FOLLOWUP_NAME="aura-portre-agiz-izlem.json";
export const MOUTH_FOLLOWUP_THRESHOLD=3;
const PROFILE="ortak-baslangic-agiz-izlem-1";
const FIELDS=["ham","notre_gore"] as const;
const POSES=Object.keys(MOUTH_DOCKET_POSES) as (keyof typeof MOUTH_DOCKET_POSES)[];
const SHA=/^[a-f0-9]{64}(?![\s\S])/u;
const THRESHOLD=8, REGION_RING=8, N=9;

type FileRead=Pick<File,"name"|"size"|"arrayBuffer">;
type Board=Readonly<{docket:MouthDocket;boards:readonly VerifiedMouthDocketCard[]}>;
type ParentFrames=Readonly<{pose:MouthDocketCard["pose"];before:string;after:string}>;
export type MouthFollowupCase=Readonly<Board&{parent:Readonly<{
  story:string;baseline:string;candidate:string;frames:readonly ParentFrames[];
}>}>;

type Center=Readonly<{onceki_uzaklik:number;yeni_uzaklik:number;fark:number;iki_aday_farki:number}>;
type Trend=Readonly<{
  piksel:number;yaklasan:number;uzaklasan:number;esige_gore_ayni:number;ortalama_degisimi_q:number;en_az:number;en_cok:number;
}>;
type Distribution=Readonly<{piksel:number;esik_ustu:number;tepe:number;yuzdelik95:number;ortalama_q:number}>;
type Feature=Readonly<{merkez:Center;odaga_uzaklik_degisimi:Trend;iki_aday_dogrudan:Distribution}>;
type MarkMetrics=Readonly<{ham:Feature;notre_gore:Feature}>;
type MarkReport=Readonly<MarkMetrics&{
  bicim:MouthDocketCard["pose"];konu:MouthDocketCard["topic"];konum:MouthDocketCard["focus"];kare_xy:MouthDocketCard["frame"];
  onceki_levha_sha256:string;yeni_levha_sha256:string;
}>;
type SideReport=Readonly<{isaret_sha256:string;rgb_sha256:string;aday_glb_sha256:string}>;
export type MouthFollowupReport=Readonly<{
  surum:1;profil:typeof PROFILE;karakter:string;oyku_sha256:string;once_glb_sha256:string;
  onceki:SideReport;yeni:SideReport;odak:MouthDocket["focus"];kanal_degisim_esigi:typeof MOUTH_FOLLOWUP_THRESHOLD;
  isaretler:readonly MarkReport[];
}>;

function row(value:unknown,keys:readonly string[],context:string):Record<string,unknown> {
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==keys.length||
    !keys.every(key=>Object.hasOwn(value,key)))throw Error(context+" biçimi geçersiz.");
  return value as Record<string,unknown>;
}

function sha(text:unknown,context:string) {
  if(typeof text!=="string"||!SHA.test(text))throw Error(context+" için geçerli tam dosya izi gerekli.");
  return text;
}

function checkActive(active:()=>boolean) {
  if(!active())throw Error("Yerel izlem denetimi kapatıldı.");
}

async function pinnedJson(file:FileRead,name:string,pin:string,limit:number,active:()=>boolean) {
  if(file.name!==name)throw Error(`Yalnız ${name} dosyasını seç.`);
  if(!Number.isSafeInteger(file.size)||file.size<1||file.size>limit)throw Error("Yerel izlem dosyası boyut sınırını aşıyor.");
  checkActive(active);
  const bytes=await file.arrayBuffer();
  if(bytes.byteLength!==file.size)throw Error("Yerel dosyanın boyutu okunurken değişti.");
  checkActive(active);
  if(!globalThis.crypto?.subtle)throw Error("Yerel izlem için güvenli bir AURA oturumu gerekli.");
  const found=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
  checkActive(active);
  if(found!==pin)throw Error("Dosyanın tam izi kayıtlı onayla eşleşmiyor.");
  return decodeBoundedLocalStoryObject(bytes,limit);
}

function bounded(value:unknown,min:number,max:number):value is number {
  return typeof value==="number"&&Number.isInteger(value)&&value>=min&&value<=max;
}

function sameVector(actual:unknown,expected:readonly number[]) {
  return Array.isArray(actual)&&actual.length===expected.length&&actual.every((value,i)=>value===expected[i]);
}

function validateDocketBoards(source:Board) {
  if(source.boards.length!==source.docket.cards.length||
    source.docket.cards.some(card=>!source.boards.some(board=>board.card===card)))throw Error("İnceleme paketinin her yerel PNG’si yeniden sayılmalı.");
}

export async function inspectFollowupParent(file:FileRead,source:Board,active:()=>boolean):Promise<MouthFollowupCase> {
  validateDocketBoards(source);
  const {docket}=source;
  const bytes=await pinnedJson(file,MOUTH_RGB_NAME,docket.origin.rgb,25_000,active);
  const doc=row(bytes,[
    "surum","profil","agiz_sha256","cift_sha256","karakter","oyku_sha256","once_glb_sha256","sonra_glb_sha256",
    "kare_genislik","kare_yukseklik","levha_genislik","levha_yukseklik","kanal_esigi","odak_payi","cevre_payi","bolgeler","bicimler",
  ],"Görüntü raporu");
  if(doc.surum!==1||doc.profil!=="ortak-kadraj-agiz-rgb-1"||doc.karakter!==docket.actor||
    doc.agiz_sha256!==docket.origin.mouth||doc.cift_sha256!==docket.origin.pair||
    doc.kare_genislik!==MOUTH_WIDTH||doc.kare_yukseklik!==MOUTH_HEIGHT||doc.levha_genislik!==RGB_ATLAS_WIDTH||
    doc.levha_yukseklik!==RGB_ATLAS_HEIGHT||doc.kanal_esigi!==THRESHOLD||doc.odak_payi!==3||doc.cevre_payi!==REGION_RING) {
    throw Error("Görüntü raporu aynı karaktere, ortak kadraja ve ağız makbuzuna bağlanmıyor.");
  }
  const story=sha(doc.oyku_sha256,"Öykü"), baseline=sha(doc.once_glb_sha256,"Başlangıç GLB"), candidate=sha(doc.sonra_glb_sha256,"Aday GLB");
  if(baseline===candidate)throw Error("Başlangıç ve aday ayrı üretimler olmalı.");
  const shape=row(doc.bolgeler,["odak","cevre_disi"],"Görüntü bölgeleri");
  const [l,t,r,b]=docket.focus;
  const core=(r-l)*(b-t), ring=(r-l+2*REGION_RING)*(b-t+2*REGION_RING)-core;
  if(!sameVector(shape.odak,docket.focus)||!sameVector(shape.cevre_disi,[l-REGION_RING,t-REGION_RING,r+REGION_RING,b+REGION_RING])) {
    throw Error("Görüntü raporunun odak ve çevre sınırları işaretlerle uyuşmuyor.");
  }
  if(!Array.isArray(doc.bicimler)||doc.bicimler.length!==POSES.length)throw Error("Görüntü raporunda dört sabit biçim olmalı.");
  const frames=doc.bicimler.map((entry,i)=>{
    const area=row(entry,["kimlik","once_kare_sha256","sonra_kare_sha256","ham","notre_gore","levha"],"Yerel biçim");
    const level=row(area.levha,["dosya","bayt","sha256"],"RGB levhası");
    const pose=POSES[i];
    if(area.kimlik!==pose||level.dosya!==pose+"-rgb.png"||!bounded(level.bayt,1,550_000))throw Error("Görüntü raporundaki biçim veya levha geçersiz.");
    sha(level.sha256,"RGB levhası");
    for(const kind of FIELDS) {
      const blocks=row(area[kind],["odak","cevre"],"Görüntü ölçüleri");
      const max=kind==="ham"?255:510;
      for(const [key,pixels] of [["odak",core],["cevre",ring]] as const) {
        const sample=row(blocks[key],["piksel","esik_ustu","tepe","yuzdelik95","ortalama_q"],"Görüntü ölçüsü");
        if(sample.piksel!==pixels||!bounded(sample.esik_ustu,0,pixels)||!bounded(sample.tepe,0,max)||
          !bounded(sample.yuzdelik95,0,sample.tepe)||!bounded(sample.ortalama_q,0,sample.tepe*1000)) {
          throw Error("Görüntü ölçüleri sabit piksel sınırlarına uymuyor.");
        }
      }
    }
    return {pose,before:sha(area.once_kare_sha256,"Önceki kare"),after:sha(area.sonra_kare_sha256,"Sonraki kare")};
  });
  const neutral=frames[0];
  for(const card of docket.cards){
    const pose=frames.find(entry=>entry.pose===card.pose);
    if(!pose||card.traces["once-notr"]!==neutral.before||card.traces["sonra-notr"]!==neutral.after||
      card.traces["once-bicim"]!==pose.before||card.traces["sonra-bicim"]!==pose.after) {
      throw Error("İşaretlerin tam kare izleri onaylı görüntü raporuna uymuyor.");
    }
  }
  return {...source,parent:{story,baseline,candidate,frames}};
}

function deltas(before:MouthPixelChannels,after:MouthPixelChannels,neutralBefore:MouthPixelChannels,neutralAfter:MouthPixelChannels) {
  let raw=0,relative=0;
  for(let i=0;i<3;i++){
    const change=after[i]-before[i], baseline=neutralAfter[i]-neutralBefore[i];
    raw=Math.max(raw,Math.abs(change));
    relative=Math.max(relative,Math.abs(change-baseline));
  }
  return [raw,relative] as const;
}

function summary(values:readonly number[]):Distribution {
  const valuesSorted=[...values].sort((a,b)=>a-b), n=values.length;
  return {piksel:n,esik_ustu:values.filter(code=>code>=THRESHOLD).length,tepe:valuesSorted[n-1],
    yuzdelik95:valuesSorted[Math.ceil(n*95/100)-1],ortalama_q:Math.round(values.reduce((acc,n)=>acc+n,0)*1000/n)};
}

function trend(earlier:readonly number[],later:readonly number[]):Trend {
  const changes=later.map((value,i)=>value-earlier[i]), n=changes.length;
  const approaching=changes.filter(value=>value<=-MOUTH_FOLLOWUP_THRESHOLD).length;
  const distancing=changes.filter(value=>value>=MOUTH_FOLLOWUP_THRESHOLD).length;
  // For 81 pixels no mean in milliunits is exactly a half-integer, even when negative.
  const mean=Math.round(changes.reduce((acc,n)=>acc+n,0)*1000/n);
  return {piksel:n,yaklasan:approaching,uzaklasan:distancing,esige_gore_ayni:n-approaching-distancing,
    ortalama_degisimi_q:mean===0?0:mean,en_az:Math.min(...changes),en_cok:Math.max(...changes)};
}

const keyOf=(card:MouthDocketCard)=>[card.pose,...card.focus].join(":");

export function compareMouthFollowupCard(prior:VerifiedMouthDocketCard,current:VerifiedMouthDocketCard):MarkMetrics {
  const before=prior.card,after=current.card;
  if(keyOf(before)!==keyOf(after)||before.topic!==after.topic||!sameVector(before.frame,after.frame)){
    throw Error("İzlem işaretleri aynı biçim, etiket ve tam kare konumunda olmalı.");
  }
  const early:[number[],number[]]=[[],[]],late:[number[],number[]]=[[],[]],between:[number[],number[]]=[[],[]];
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const a=prior.sample(x,y),b=current.sample(x,y);
    if(!a||!b)throw Error("İki yerel işaretin 81 pikseli eksiksiz olmalı.");
    if(!sameVector(a.shots["once-notr"],b.shots["once-notr"])||!sameVector(a.shots["once-bicim"],b.shots["once-bicim"])) {
      throw Error("Ortak başlangıç izleri eşleşse bile iki yerel örneğin başlangıç pikselleri farklı.");
    }
    const direct=deltas(a.shots["sonra-bicim"],b.shots["sonra-bicim"],a.shots["sonra-notr"],b.shots["sonra-notr"]);
    early[0].push(a.raw);early[1].push(a.relative);
    late[0].push(b.raw);late[1].push(b.relative);
    between[0].push(direct[0]);between[1].push(direct[1]);
  }
  const center=4*N+4;
  function feature(i:0|1):Feature {
    return {merkez:{onceki_uzaklik:early[i][center],yeni_uzaklik:late[i][center],fark:late[i][center]-early[i][center],
      iki_aday_farki:between[i][center]},
      odaga_uzaklik_degisimi:trend(early[i],late[i]),iki_aday_dogrudan:summary(between[i])};
  }
  return {ham:feature(0),notre_gore:feature(1)};
}

export function buildMouthFollowup(prior:MouthFollowupCase,current:MouthFollowupCase):MouthFollowupReport {
  validateDocketBoards(prior);validateDocketBoards(current);
  const a=prior.docket,b=current.docket;
  if(a.actor!==b.actor||prior.parent.story!==current.parent.story||prior.parent.baseline!==current.parent.baseline) {
    throw Error("İki inceleme aynı karakter, öykü ve başlangıç GLB izini kullanmalı.");
  }
  if(a.manifestSha256===b.manifestSha256||a.origin.rgb===b.origin.rgb||a.origin.mouth===b.origin.mouth||
    a.origin.pair===b.origin.pair||prior.parent.candidate===current.parent.candidate) {
    throw Error("İzlem için aynı başlangıçtan çıkan iki ayrı aday gerekli.");
  }
  if(!sameVector(a.focus,b.focus)||prior.parent.frames.some((pose,i)=>{
    const next=current.parent.frames[i];
    return !next||pose.pose!==next.pose||pose.before!==next.before;
  })) throw Error("İki inceleme aynı odak kutusu ve birebir aynı başlangıç karelerini kullanmalı.");
  const newer=new Map(current.boards.map(item=>[keyOf(item.card),item]));
  if(newer.size!==prior.boards.length||prior.boards.some(item=>!newer.has(keyOf(item.card)))) {
    throw Error("İki inceleme aynı biçimlerde aynı işaret konumlarını seçmeli.");
  }
  const isaretler=prior.boards.map(item=>{
    const newerItem=newer.get(keyOf(item.card))!;
    const point=item.card;
    return {bicim:point.pose,konu:point.topic,konum:point.focus,kare_xy:point.frame,
      onceki_levha_sha256:point.asset.sha256,yeni_levha_sha256:newerItem.card.asset.sha256,...compareMouthFollowupCard(item,newerItem)};
  });
  const side=(value:MouthFollowupCase)=>({isaret_sha256:value.docket.manifestSha256,rgb_sha256:value.docket.origin.rgb,
    aday_glb_sha256:value.parent.candidate});
  return {surum:1,profil:PROFILE,karakter:a.actor,oyku_sha256:prior.parent.story,once_glb_sha256:prior.parent.baseline,
    onceki:side(prior),yeni:side(current),odak:a.focus,kanal_degisim_esigi:MOUTH_FOLLOWUP_THRESHOLD,isaretler};
}

function exact(value:unknown,proof:unknown):boolean {
  if(typeof proof!=="object"||!proof)return value===proof;
  if(!value||typeof value!=="object"||Array.isArray(value)!==Array.isArray(proof))return false;
  const left=value as Record<string,unknown>, right=proof as Record<string,unknown>;
  return Object.keys(left).length===Object.keys(right).length&&Object.keys(right).every(key=>Object.hasOwn(left,key)&&exact(left[key],right[key]));
}

export async function inspectMouthFollowupReport(file:FileRead,pin:string,proof:MouthFollowupReport,active:()=>boolean) {
  const expected=sha(pin.trim(),"İzlem makbuzu");
  const content=await pinnedJson(file,MOUTH_FOLLOWUP_NAME,expected,24_000,active);
  if(!exact(content,proof))throw Error("İzlem makbuzu onaylı iki incelemeden yeniden hesaplanan sonuçlarla eşleşmiyor.");
  return expected;
}
