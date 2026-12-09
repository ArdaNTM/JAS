import { decodeBoundedLocalStoryObject } from "./storyCostumeDraft";
import { acceptsMouthMarkPosition, isMouthMarkTopic, type MouthMarkTopic } from "./storyPortraitMouthMarks";
import type { MouthPixel, MouthPixelChannels, RgbPose, RgbRegions } from "./storyPortraitMouthRgb";
import { MOUTH_HEIGHT, MOUTH_WIDTH } from "./storyPortraitMouth";

export const MOUTH_DOCKET_NAME="aura-portre-agiz-isaretleri.json";
export const MOUTH_DOCKET_PNG_SIDE=20;
export const MOUTH_DOCKET_SHOTS=["once-notr","sonra-notr","once-bicim","sonra-bicim"] as const;
export const MOUTH_DOCKET_POSES={dinlen:"Nötr",a:"A",e:"E",m:"M"} as const;
const PROFILE="ortak-kadraj-agiz-isaretleri-1", LIMIT=23_000, RADIUS=4, THRESHOLD=8, RING=8;
const SHA=/^[a-f0-9]{64}(?![\s\S])/u, ACTOR=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const TILE=9,PITCH=11,STRIDE=MOUTH_DOCKET_PNG_SIDE*3+1,PAYLOAD=STRIDE*MOUTH_DOCKET_PNG_SIDE;
const BYTES=PAYLOAD+68;
const GUTTER=[20,29,39] as const;
type Shot=typeof MOUTH_DOCKET_SHOTS[number];
type LocalFile=Pick<File,"name"|"size"|"arrayBuffer">;
type Rgb=Record<Shot,MouthPixelChannels>;
type Metric=Readonly<{samples:number;over:number;peak:number;p95:number;meanMilli:number}>;
type Center=Readonly<{shots:Rgb;raw:number;relative:number}>;
type Measures=Readonly<{raw:Metric;relative:Metric}>;
type Asset=Readonly<{name:string;bytes:number;sha256:string}>;
export type MouthDocketCard=Readonly<{
  id:number;pose:RgbPose["id"];topic:MouthMarkTopic;focus:MouthPixel;frame:MouthPixel;
  traces:Readonly<Record<Shot,string>>;center:Center;metrics:Measures;asset:Asset;
}>;
export type MouthDocket=Readonly<{
  manifestSha256:string;actor:string;focus:RgbRegions["focus"];
  origin:Readonly<{rgb:string;mouth:string;pair:string}>;
  selectionSha256:string;selectionContentSha256:string;cards:readonly MouthDocketCard[];
}>;
export type VerifiedMouthDocketCard=Readonly<{
  card:MouthDocketCard;blob:Blob;
  sample:(x:number,y:number)=>Center|null;
}>;

function row(value:unknown,keys:readonly string[],context:string):Record<string,unknown> {
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==keys.length||
    !keys.every(key=>Object.hasOwn(value,key)))throw Error(context+" biçimi geçersiz.");
  return value as Record<string,unknown>;
}

function int(value:unknown,min:number,max:number,context:string) {
  if(typeof value!=="number"||!Number.isInteger(value)||value<min||value>max)throw Error(context+" sınır dışında.");
  return value;
}

function sha(text:unknown,context:string) {
  if(typeof text!=="string"||!SHA.test(text))throw Error(context+" için geçerli tam dosya izi gerekli.");
  return text;
}

async function digest(bytes:ArrayBuffer|Uint8Array<ArrayBuffer>) {
  if(!globalThis.crypto?.subtle)throw Error("Yerel dosya izini denetlemek için güvenli bir AURA oturumu gerekli.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
}

function sampleTriplet(input:unknown) : MouthPixelChannels {
  if(!Array.isArray(input)||input.length!==3)throw Error("Örnek RGB kanalları geçersiz.");
  return [int(input[0],0,255,"Kırmızı kanal"),int(input[1],0,255,"Yeşil kanal"),int(input[2],0,255,"Mavi kanal")];
}

function point(value:unknown,w:number,h:number):MouthPixel {
  if(!Array.isArray(value)||value.length!==2)throw Error("İşaret koordinatı geçersiz.");
  return [int(value[0],0,w-1,"X koordinatı"),int(value[1],0,h-1,"Y koordinatı")];
}

function focusBox(raw:unknown):RgbRegions["focus"] {
  if(!Array.isArray(raw)||raw.length!==4)throw Error("Ağız odağı koordinatları geçersiz.");
  const [left,top,right,bottom]=[
    int(raw[0],RING,MOUTH_WIDTH-RING,"Odağın solu"),int(raw[1],RING,MOUTH_HEIGHT-RING,"Odağın üstü"),
    int(raw[2],RING,MOUTH_WIDTH-RING,"Odağın sağı"),int(raw[3],RING,MOUTH_HEIGHT-RING,"Odağın altı"),
  ];
  if(right-left<25||bottom-top<14)throw Error("Ağız odağının boyutu yerel paketle uyumlu değil.");
  return [left,top,right,bottom];
}

function readMetric(value:unknown,max:number):Metric {
  const shape=row(value,["piksel","esik_ustu","tepe","yuzdelik95","ortalama_q"],"Çevre ölçüsü");
  const samples=int(shape.piksel,81,81,"Çevre piksel sayısı");
  const over=int(shape.esik_ustu,0,samples,"Eşik üstü piksel sayısı");
  const peak=int(shape.tepe,0,max,"Tepe farkı");
  const p95=int(shape.yuzdelik95,0,peak,"%95 sınırı");
  const meanMilli=int(shape.ortalama_q,0,peak*1000,"Ortalama kanal farkı");
  if((peak>=THRESHOLD)!==(over>0)||(p95>=THRESHOLD)!==(over>=5)) {
    throw Error("Çevre ölçüsü eşik sayısıyla tutarlı değil.");
  }
  return {samples,over,peak,p95,meanMilli};
}

function measure(shot:Rgb):Center {
  const [a,b,c,d]=MOUTH_DOCKET_SHOTS.map(id=>shot[id]);
  let raw=0,relative=0;
  for(let channel=0;channel<3;channel++){
    const delta=d[channel]-c[channel];
    raw=Math.max(raw,Math.abs(delta));
    relative=Math.max(relative,Math.abs(delta-(b[channel]-a[channel])));
  }
  return {shots:shot,raw,relative};
}

function readCenter(raw:unknown):Center {
  const model=row(raw,["rgb","ham","notre_gore"],"Merkez ölçüsü");
  const colors=row(model.rgb,MOUTH_DOCKET_SHOTS,"Merkez RGB örneği");
  const shots=Object.fromEntries(MOUTH_DOCKET_SHOTS.map(key=>[key,sampleTriplet(colors[key])])) as Rgb;
  const rebuilt=measure(shots);
  if(model.ham!==rebuilt.raw||model.notre_gore!==rebuilt.relative)throw Error("Merkez kanal farkı kendi RGB değerleriyle eşleşmiyor.");
  return rebuilt;
}

function readCard(raw:unknown,index:number,focus:RgbRegions["focus"]):MouthDocketCard {
  const card=row(raw,["bicim","konu","konum","kare_xy","kare_izleri","merkez","cevre","levha"],"Yerel işaret");
  if(typeof card.bicim!=="string"||!Object.hasOwn(MOUTH_DOCKET_POSES,card.bicim)||
    typeof card.konu!=="string"||!isMouthMarkTopic(card.konu))throw Error("İşaretin ağız biçimi veya konusu desteklenmiyor.");
  const focusPoint=point(card.konum,MOUTH_WIDTH,MOUTH_HEIGHT);
  const frame=point(card.kare_xy,MOUTH_WIDTH,MOUTH_HEIGHT);
  if(!acceptsMouthMarkPosition(focus,focusPoint)||frame[0]!==focus[0]+focusPoint[0]||frame[1]!==focus[1]+focusPoint[1]) {
    throw Error("İşaretin yerel ve tam kare konumu uyuşmuyor.");
  }
  const sources=row(card.kare_izleri,MOUTH_DOCKET_SHOTS,"Tam kare izleri");
  const traces=Object.fromEntries(MOUTH_DOCKET_SHOTS.map(key=>[key,sha(sources[key],"Tam kare")])) as Record<Shot,string>;
  if(card.bicim==="dinlen"&&(traces["once-notr"]!==traces["once-bicim"]||traces["sonra-notr"]!==traces["sonra-bicim"])) {
    throw Error("Nötr işaret her teslimde aynı kaynak kareyi göstermeli.");
  }
  const center=readCenter(card.merkez);
  const neighborhood=row(card.cevre,["ham","notre_gore"],"Çevre ölçüleri");
  const metrics={raw:readMetric(neighborhood.ham,255),relative:readMetric(neighborhood.notre_gore,510)};
  if(center.raw>metrics.raw.peak||center.relative>metrics.relative.peak||card.bicim==="dinlen"&&metrics.relative.peak!==0) {
    throw Error("Merkez farkı çevre ölçüleriyle uyuşmuyor.");
  }
  const entry=row(card.levha,["dosya","bayt","sha256"],"İşaret levhası");
  const name=String(index+1).padStart(2,"0")+"-isaret.png";
  if(entry.dosya!==name)throw Error("Yalnız sıra numaralı, sabit işaret PNG’leri açılır.");
  return {id:index+1,pose:card.bicim as RgbPose["id"],topic:card.konu,focus:focusPoint,frame,traces,center,metrics,
    asset:{name,bytes:int(entry.bayt,BYTES,BYTES,"Kanonik işaret PNG’si"),sha256:sha(entry.sha256,"İşaret PNG’si")}};
}

export async function inspectMouthDocket(file:LocalFile,approval:string,active:()=>boolean):Promise<MouthDocket> {
  if(file.name!==MOUTH_DOCKET_NAME)throw Error(`Yalnız ${MOUTH_DOCKET_NAME} dosyasını seç.`);
  const expected=sha(approval.trim(),"İşaret makbuzu");
  const size=int(file.size,1,LIMIT,"İşaret makbuzu dosyası");
  if(!active())throw Error("Yerel işaret incelemesi kapatıldı.");
  const bytes=await file.arrayBuffer();
  if(bytes.byteLength!==size)throw Error("İşaret makbuzunun boyutu değişti.");
  if(!active())throw Error("Yerel işaret incelemesi kapatıldı.");
  const seen=await digest(bytes);
  if(seen!==expected)throw Error("İşaret makbuzu kayıtlı izle eşleşmiyor.");
  if(!active())throw Error("Yerel işaret incelemesi kapatıldı.");
  const input=row(decodeBoundedLocalStoryObject(bytes,LIMIT),[
    "surum","profil","karakter","kaynak","secim_dosya_sha256","secim_icerik_sha256",
    "kare_genislik","kare_yukseklik","odak","yari_cap","kanal_esigi","isaretler",
  ],"Yerel ağız işaret makbuzu");
  if(input.surum!==1||input.profil!==PROFILE||input.kare_genislik!==MOUTH_WIDTH||input.kare_yukseklik!==MOUTH_HEIGHT||
    input.yari_cap!==RADIUS||input.kanal_esigi!==THRESHOLD||typeof input.karakter!=="string"||!ACTOR.test(input.karakter)||
    !Array.isArray(input.isaretler)||input.isaretler.length<1||input.isaretler.length>6) {
    throw Error("Yerel ağız işareti makbuzunun biçimi desteklenmiyor.");
  }
  const actor=input.karakter;
  const source=row(input.kaynak,["rgb_sha256","agiz_sha256","cift_sha256"],"Kaynak izleri");
  const origin={rgb:sha(source.rgb_sha256,"Görüntü raporu"),mouth:sha(source.agiz_sha256,"Ağız raporu"),
    pair:sha(source.cift_sha256,"Ortak kadraj")};
  if(new Set(Object.values(origin)).size!==3)throw Error("Kaynak izleri birbirinden farklı olmalı.");
  const selectionSha256=sha(input.secim_dosya_sha256,"İlk seçim dosyası");
  const selectionContentSha256=sha(input.secim_icerik_sha256,"Sabit seçim içeriği");
  const focus=focusBox(input.odak);
  const cards=input.isaretler.map((item,index)=>readCard(item,index,focus));
  const distinct=new Set(cards.map(card=>[card.pose,...card.focus].join(":")));
  if(distinct.size!==cards.length)throw Error("Bir biçimde aynı işaret konumu yinelenemez.");
  const normalized=JSON.stringify({surum:1,karakter:actor,rgb_sha256:origin.rgb,
    isaretler:cards.map(card=>({bicim:card.pose,konu:card.topic,konum:card.focus}))})+"\n";
  if(await digest(new TextEncoder().encode(normalized))!==selectionContentSha256) {
    throw Error("İşaretlerin sabit seçim içeriği kayıtlı izle uyuşmuyor.");
  }
  if(!active())throw Error("Yerel işaret incelemesi kapatıldı.");
  return {manifestSha256:seen,actor,focus,origin,selectionSha256,selectionContentSha256,cards};
}

function crc32(view:Uint8Array,start:number,end:number) {
  let crc=-1;
  for(let cursor=start;cursor<end;cursor++){
    crc^=view[cursor];
    for(let bit=0;bit<8;bit++)crc=crc>>>1^((crc&1)?0xedb88320:0);
  }
  return (crc^-1)>>>0;
}

function adler32(bytes:Uint8Array,start:number,end:number) {
  let a=1,b=0;
  for(let cursor=start;cursor<end;cursor++) {
    a=(a+bytes[cursor])%65521;
    b=(b+a)%65521;
  }
  return ((b<<16)|a)>>>0;
}

/** Decode the native fixed-layout stored PNG directly: no opaque decoder, metadata, extra chunks or alternate encodings. */
export function readCanonicalMouthDocketPng(raw:ArrayBuffer) {
  const bytes=new Uint8Array(raw), view=new DataView(raw);
  const fail=()=>Error("İşaret levhası dört 9 × 9 piksel örneğinden oluşan kanonik RGB PNG olmalı.");
  const signature=[137,80,78,71,13,10,26,10];
  if(bytes.length!==BYTES||signature.some((byte,index)=>bytes[index]!==byte))throw fail();
  let end=8;
  function chunk(name:string,length:number) {
    const start=end;
    end=start+length+12;
    if(end>bytes.length||view.getUint32(start)!==length||
      Array.from(name).some((char,index)=>bytes[start+4+index]!==char.charCodeAt(0))||
      view.getUint32(end-4)!==crc32(bytes,start+4,end-4))throw fail();
    return start+8;
  }
  const header=chunk("IHDR",13);
  if(view.getUint32(header)!==MOUTH_DOCKET_PNG_SIDE||view.getUint32(header+4)!==MOUTH_DOCKET_PNG_SIDE||
    [8,2,0,0,0].some((byte,index)=>bytes[header+8+index]!==byte))throw fail();
  const packed=chunk("IDAT",PAYLOAD+11);
  if(view.getUint16(packed)!==0x7801||bytes[packed+2]!==1||view.getUint16(packed+3,true)!==PAYLOAD||
    view.getUint16(packed+5,true)!==(PAYLOAD^0xffff))throw fail();
  const pixels=packed+7;
  if(view.getUint32(pixels+PAYLOAD)!==adler32(bytes,pixels,pixels+PAYLOAD))throw fail();
  chunk("IEND",0);
  if(end!==bytes.length)throw fail();
  const fromBoard=(x:number,y:number):MouthPixelChannels=>{
    const i=pixels+y*STRIDE+1+3*x;
    return [bytes[i],bytes[i+1],bytes[i+2]];
  };
  for(let y=0;y<MOUTH_DOCKET_PNG_SIDE;y++){
    if(bytes[pixels+y*STRIDE]!==0)throw fail();
    for(let x=0;x<MOUTH_DOCKET_PNG_SIDE;x++){
      if((x>=TILE&&x<PITCH||y>=TILE&&y<PITCH)&&fromBoard(x,y).some((byte,i)=>byte!==GUTTER[i]))throw fail();
    }
  }
  return (x:number,y:number):Center|null=>{
    if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=TILE||y>=TILE)return null;
    const shots=Object.fromEntries(MOUTH_DOCKET_SHOTS.map((key,i)=>[key,fromBoard(x+PITCH*(i%2),y+PITCH*Math.floor(i/2))])) as Rgb;
    return measure(shots);
  };
}

function summarize(values:number[]):Metric {
  const sorted=[...values].sort((a,b)=>a-b),samples=sorted.length;
  // 81 samples cannot produce a half-way mean in milliunits; round matches native ties-to-even.
  return {samples,over:values.filter(code=>code>=THRESHOLD).length,peak:sorted[samples-1],p95:sorted[Math.ceil(samples*.95)-1],
    meanMilli:Math.round(1000*values.reduce((sum,value)=>sum+value,0)/samples)};
}

function compareCenter(a:Center,b:Center) {
  return a.raw===b.raw&&a.relative===b.relative&&MOUTH_DOCKET_SHOTS.every(key=>a.shots[key].every((code,i)=>code===b.shots[key][i]));
}

function compareMetric(a:Metric,b:Metric) {
  return a.samples===b.samples&&a.over===b.over&&a.peak===b.peak&&a.p95===b.p95&&a.meanMilli===b.meanMilli;
}

export async function inspectMouthDocketCard(file:LocalFile,card:MouthDocketCard,active:()=>boolean):Promise<VerifiedMouthDocketCard> {
  if(file.name!==card.asset.name||file.size!==card.asset.bytes)throw Error("İşaret PNG’si adı veya bayt sayısı makbuza uymuyor.");
  if(!active())throw Error("Yerel işaret incelemesi kapatıldı.");
  const bytes=await file.arrayBuffer();
  if(bytes.byteLength!==card.asset.bytes||await digest(bytes)!==card.asset.sha256)throw Error("İşaret PNG’sinin tam izi makbuzla eşleşmiyor.");
  if(!active())throw Error("Yerel işaret incelemesi kapatıldı.");
  const sample=readCanonicalMouthDocketPng(bytes), raw:number[]=[],relative:number[]=[];
  for(let y=0;y<TILE;y++)for(let x=0;x<TILE;x++){
    const value=sample(x,y)!;
    if(card.pose==="dinlen"&&(
      value.shots["once-notr"].some((code,i)=>code!==value.shots["once-bicim"][i])||
      value.shots["sonra-notr"].some((code,i)=>code!==value.shots["sonra-bicim"][i]))) {
      throw Error("Nötr işaretin her teslimindeki iki örnek aynı olmalı.");
    }
    raw.push(value.raw);relative.push(value.relative);
  }
  if(!compareCenter(sample(RADIUS,RADIUS)!,card.center)||!compareMetric(summarize(raw),card.metrics.raw)||
    !compareMetric(summarize(relative),card.metrics.relative))throw Error("Yerel işaretin pikselleri makbuzdaki merkez ve çevre ölçüleriyle eşleşmiyor.");
  return {card,blob:new Blob([bytes],{type:"image/png"}),sample};
}

export function selectMouthDocketCards(docket:MouthDocket, files:readonly LocalFile[]) {
  if(files.length>12)throw Error("Bir seferde en fazla 12 dosya seç.");
  const choices=new Map<string,LocalFile>();
  const known=new Set(docket.cards.map(card=>card.asset.name));
  let ignored=0;
  for(const file of files) {
    if(!known.has(file.name)){ignored++;continue;}
    if(choices.has(file.name))throw Error("Beklenen aynı adlı işaret PNG’si birden çok kez seçildi.");
    choices.set(file.name,file);
  }
  return {entries:docket.cards.flatMap(card=>{
    const found=choices.get(card.asset.name);return found?[{file:found,card}]:[];
  }),missing:docket.cards.filter(card=>!choices.has(card.asset.name)),ignored};
}
