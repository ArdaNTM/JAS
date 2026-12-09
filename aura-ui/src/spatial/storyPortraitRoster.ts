import {decodeBoundedLocalStoryObject, STORY_LIMIT} from "./storyCostumeDraft";
import {readStoryCast} from "./storyCastDraft";
import {PORTRAIT_LIMIT} from "./storyPortraitDraft";
import {
  makePortraitProductionSelection, PORTRAIT_PRODUCTION_OPTIONS, validPortraitOutputName,
  type PortraitProductionChoice, type PortraitProductionProof, type PortraitProductionSelection,
} from "./storyPortraitProduction";

export const ROSTER_NAME="aura-portre-isleri.json";
export const ROSTER_STORY_NAME="oyku.json";
export const ROSTER_PROFILE="yerel-portre-isleri-1", ROSTER_ROLE_LIMIT=25;
const MANIFEST_LIMIT=70_000, STATUS_LIMIT=32_000;
const hashPattern=/^[a-f0-9]{64}(?![\s\S])/u;
const wire=new TextEncoder();
const manifestFields=[
  "surum","profil","secim_sha256","oyku_sha256","portreler_sha256","asama",
  "kaynak_taslak_sha256","teslim_secimi_sha256","isler",
] as const;
const roleFields=["karakter","cikti_adi","secenekler","mekan","portre_dosyasi","portre_sha256","izdusus_sha256"] as const;
const reportFields=["surum","profil","taslak_sha256","teslim_secimi_sha256","kapsam","isler"] as const;
const statusFields=["karakter","cikti_adi","secenekler","durum"] as const;
const completedFields=["makbuz_sha256","bildirim_sha256","dosya_adedi"] as const;
type Row=Record<string,unknown>;

export type RosterRole=Readonly<{
  actor:string; name:string; room:string; job:string;
  filename:string; portrait:string; projection:string; options:PortraitProductionChoice;
}>;
export type ReviewedRoster=Readonly<{
  digest:string; storyDigest:string; title:string; kind:"taslak"|"kalan"; original:string|null; selectedReceipts:string|null;
  roles:readonly RosterRole[];
}>;
export type RosterReport=Readonly<{
  digest:string; receiptSelection:string;
  roles:readonly (Readonly<{actor:string; state:"teslim_secilmedi"}> |
    Readonly<{actor:string; state:"dosyalar_eslesti"; receipt:string; manifest:string; files:number}>)[];
}>;

export function validRosterDigest(value:unknown):value is string {
  return typeof value==="string"&&hashPattern.test(value);
}
function digest(value:unknown) {
  if(!validRosterDigest(value))throw Error("Dosya izi 64 küçük onaltılık basamaktan oluşmalı.");
  return value;
}
function exact<T extends string>(input:unknown,keys:readonly T[]):Record<T,unknown> {
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).length!==keys.length
    ||!keys.every(key=>Object.hasOwn(input,key)))throw Error("Dosyada eksik, ek veya tanınmayan alan var.");
  return input as Record<T,unknown>;
}
export function exactRosterChoice(data:unknown):PortraitProductionChoice {
  if(!Array.isArray(data)||data.length>PORTRAIT_PRODUCTION_OPTIONS.length)throw Error("Üretim ayrıntıları geçersiz.");
  const found=PORTRAIT_PRODUCTION_OPTIONS.filter(value=>data.includes(value));
  if(found.length!==data.length||!found.every((value,index)=>value===data[index])) {
    throw Error("Üretim ayrıntıları sırasız, yinelenmiş veya tanınmıyor.");
  }
  return Object.freeze(found);
}
function cleanId(value:unknown) {
  if(typeof value!=="string"||!validPortraitOutputName(value))throw Error("Karakter, mekân veya çıktı kısa adı geçersiz.");
  return value;
}
export function digestBytes(bytes:ArrayBuffer):Promise<string> {
  if(!globalThis.crypto?.subtle)throw Error("Dosya izlerini güvenli yerel AURA oturumunda hesapla.");
  return crypto.subtle.digest("SHA-256",bytes).then(value=>[...new Uint8Array(value)].map(i=>i.toString(16).padStart(2,"0")).join(""));
}
export function stopIfStale(signal:AbortSignal) {
  if(signal.aborted)throw Error("Bu yerel dosya seçimi bırakıldı.");
}
export async function localBytes(file:File,max:number,signal:AbortSignal,name?:string) {
  stopIfStale(signal);
  if(name&&file.name!==name)throw Error("Yerel dosyayı beklenen özgün adıyla seç: "+name);
  if(!Number.isSafeInteger(file.size)||file.size<1||file.size>max)throw Error("Yerel dosya boş veya boyut sınırını aşıyor.");
  let buffer:ArrayBuffer;
  try{buffer=await file.arrayBuffer();}catch {throw Error("Seçilen yerel dosya okunamadı.");}
  stopIfStale(signal);
  if(buffer.byteLength!==file.size)throw Error("Yerel dosyanın boyutu okuma sırasında değişti.");
  return buffer;
}

// The Gateway projects one actor and room, in the same lexical key order.
// Python's parser preserves "1.0" as a float, JS does not. Only height
// permits an exact whole number; the other two dimensions are in (0,1).
// Scan JSON tokens, not raw substrings (labels may contain escaped quotes).
function decimalHeights(bytes:ArrayBuffer):readonly boolean[] {
  const tokens=new TextDecoder().decode(bytes).match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/gu)??[];
  const result:boolean[]=[];
  for(const [index,token] of tokens.entries()) {
    if(token.startsWith('"')&&tokens[index+1]===":"&&JSON.parse(token)==="height") {
      result.push(/[.eE]/u.test(tokens[index+2]));
    }
  }
  return result;
}
function sortedJson(value:unknown,decimalHeight:boolean):string {
  if(Array.isArray(value))return "["+value.map(item=>sortedJson(item,decimalHeight)).join(",")+"]";
  if(value!==null&&typeof value==="object") {
    const row=value as Row;
    return "{"+Object.keys(row).sort().map(key=>{
      const text=key==="height"&&decimalHeight&&Number.isInteger(row[key])
        ?String(row[key])+".0":sortedJson(row[key],decimalHeight);
      return JSON.stringify(key)+":"+text;
    }).join(",")+"}";
  }
  return JSON.stringify(value);
}


// Project from the untouched source bytes: display normalization never changes
// what the native Gateway hashes or what the review package gives the CLI.
export function readRosterStory(source:ArrayBuffer) {
  const validatedStory=readStoryCast(source);
  const storyRow=exact(decodeBoundedLocalStoryObject(source,STORY_LIMIT),["title","premise","characters","locations"]);
  const actors=storyRow.characters as Row[], rooms=storyRow.locations as Row[];
  const heights=decimalHeights(source);
  const byActor=new Map(validatedStory.characters.map(actor=>[actor.id,actor]));

  async function project(actor:string,room:string) {
    const actorIndex=actors.findIndex(a=>a.id===actor);
    const rawActor=actors[actorIndex], rawRoom=rooms.find(r=>r.id===room);
    if(!rawActor||!rawRoom||rawActor.location!==room)throw Error("İşin öykü görünümü hesaplanamadı.");
    const single={...storyRow,characters:[rawActor],locations:[rawRoom]};
    return digestBytes(wire.encode(sortedJson(single,heights[actorIndex])).buffer);
  }
  return {story:validatedStory,byActor,project};
}

export async function inspectRoster(
  document:File, approval:string, story:File, signal:AbortSignal,
):Promise<Readonly<{roster:ReviewedRoster; prepare:(role:string,portrait:File,signal:AbortSignal)=>Promise<PortraitProductionSelection>}>> {
  const pin=digest(approval);
  const marker=await localBytes(document,MANIFEST_LIMIT,signal,ROSTER_NAME);
  const observed=await digestBytes(marker);
  stopIfStale(signal);
  if(observed!==pin)throw Error("İş sırası dosyası beklenen izle eşleşmedi.");
  const row=exact(decodeBoundedLocalStoryObject(marker,MANIFEST_LIMIT),manifestFields);
  if(row.surum!==1||row.profil!==ROSTER_PROFILE||(row.asama!=="taslak"&&row.asama!=="kalan")) {
    throw Error("Yerel iş sırası türü veya sürümü desteklenmiyor.");
  }
  const storyDigest=digest(row.oyku_sha256);
  digest(row.portreler_sha256);digest(row.secim_sha256);
  const kind=row.asama;
  const original=kind==="kalan"?digest(row.kaynak_taslak_sha256):null;
  const selectedReceipts=kind==="kalan"?digest(row.teslim_secimi_sha256):null;
  if((kind==="taslak"&&(row.kaynak_taslak_sha256!==null||row.teslim_secimi_sha256!==null))||original===pin) {
    throw Error("Başlangıç ve kalan iş sırası kaynakları birbirine karışmış.");
  }
  if(!Array.isArray(row.isler)||row.isler.length<1||row.isler.length>ROSTER_ROLE_LIMIT)throw Error("Bu pakette 1–25 özgün iş olmalı.");

  const source=await localBytes(story,STORY_LIMIT,signal,ROSTER_STORY_NAME);
  if(await digestBytes(source)!==storyDigest)throw Error("Öykü dosyası bu iş sırasının tam iziyle eşleşmedi.");
  stopIfStale(signal);
  const {story:validatedStory,byActor,project}=readRosterStory(source);
  const usedJobs=new Set<string>(), usedActors=new Set<string>();
  const roles=await Promise.all(row.isler.map(async raw=>{
    const item=exact(raw,roleFields);
    const actor=cleanId(item.karakter), room=cleanId(item.mekan), job=cleanId(item.cikti_adi);
    if(usedActors.has(actor)||usedJobs.has(job))throw Error("Karakter ve çıktı adı bir iş sırasında yinelenemez.");
    usedActors.add(actor);usedJobs.add(job);
    const person=byActor.get(actor);
    if(!person||person.location!==room)throw Error("Karakter veya bağlı mekân tam öyküyle eşleşmedi.");
    const filename="portre-"+actor+".json";
    if(item.portre_dosyasi!==filename)throw Error("Bu iş yalnız karakterin özgün portre dosyasını içerebilir.");
    const portrait=digest(item.portre_sha256), projection=digest(item.izdusus_sha256);
    const options=exactRosterChoice(item.secenekler);
    if(await project(actor,room)!==projection) {
      throw Error("Tek karakter ve mekânın öykü görünümü iş sırasıyla eşleşmedi.");
    }
    return Object.freeze({actor,name:person.name,room,job,filename,portrait,projection,options});
  }));
  stopIfStale(signal);
  const roster=Object.freeze({digest:pin,storyDigest,title:validatedStory.title,kind,original,
    selectedReceipts,roles:Object.freeze(roles)});

  async function prepare(actor:string,portrait:File,selectionSignal:AbortSignal) {
    const fixed=roles.find(role=>role.actor===actor);
    if(!fixed)throw Error("Yalnız bu iş sırasında görünen bir karakteri seç.");
    stopIfStale(signal);
    const selected=await localBytes(portrait,PORTRAIT_LIMIT,selectionSignal,fixed.filename);
    const selection=await makePortraitProductionSelection(source,selected,storyDigest,fixed.portrait,fixed.actor,fixed.job,fixed.options);
    stopIfStale(signal);stopIfStale(selectionSignal);
    // The local work packet contains the exact single-actor projection, not
    // an alternate manifest or a full cast plan that merely includes the actor.
    if(selection.portraitSha!==fixed.portrait||selection.room!==fixed.room) {
      throw Error("Bu dosya iş sırasındaki tek karakter portresi değil.");
    }
    return Object.freeze({...selection,expectedPreview:fixed.projection});
  }
  return Object.freeze({roster,prepare});
}

export async function inspectRosterReport(
  file:File,approval:string,roster:ReviewedRoster,signal:AbortSignal,
):Promise<RosterReport> {
  const pin=digest(approval);
  const bytes=await localBytes(file,STATUS_LIMIT,signal);
  if(await digestBytes(bytes)!==pin)throw Error("Teslim raporu beklenen izle eşleşmedi.");
  stopIfStale(signal);
  const row=exact(decodeBoundedLocalStoryObject(bytes,STATUS_LIMIT),reportFields);
  const receiptSelection=digest(row.teslim_secimi_sha256);
  if(row.surum!==1||row.profil!=="yerel-portre-isleri-durum-1"||row.taslak_sha256!==roster.digest||
    row.kapsam!=="yerel_makbuz_ve_dosyalar_onay_durumu_degildir"||!Array.isArray(row.isler)||row.isler.length!==roster.roles.length) {
    throw Error("Bu rapor açık iş sırasına veya yerel dosya denetimine ait değil.");
  }
  const roles=roster.roles.map((wanted,index)=>{
    const entry=row.isler as unknown[];
    const candidate=entry[index] as Row|null;
    const completion=candidate?.durum==="dosyalar_eslesti";
    const item=exact(candidate,completion?[...statusFields,...completedFields]:statusFields);
    const options=exactRosterChoice(item.secenekler);
    if(item.karakter!==wanted.actor||item.cikti_adi!==wanted.job||options.length!==wanted.options.length||
      !options.every((value,ix)=>value===wanted.options[ix]))throw Error("Teslim raporunda farklı karakter, çıktı veya ayrıntı var.");
    if(item.durum==="teslim_secilmedi")return Object.freeze({actor:wanted.actor,state:"teslim_secilmedi" as const});
    if(!completion||item.dosya_adedi!==5)throw Error("Bu yerel teslimin dosya sayısı veya durumu beklenenden farklı.");
    return Object.freeze({actor:wanted.actor,state:"dosyalar_eslesti" as const,receipt:digest(item.makbuz_sha256),
      manifest:digest(item.bildirim_sha256),files:item.dosya_adedi});
  });
  return Object.freeze({digest:pin,receiptSelection,roles:Object.freeze(roles)});
}

export type RosterReceiptPin=Readonly<{actor:string; receipt:string; manifest:string}>;
export const ROSTER_DELIVERIES_NAME="portre-teslim-secimi.json";

export function pinRosterDelivery(
  roster:ReviewedRoster,selection:PortraitProductionSelection,proof:PortraitProductionProof,
):RosterReceiptPin {
  const role=roster.roles.find(job=>job.actor===selection.actor);
  if(!role||selection.storySha!==roster.storyDigest||selection.portraitSha!==role.portrait||
    selection.room!==role.room||selection.job!==role.job||selection.expectedPreview!==role.projection||
    proof.preview!==role.projection||!proof.options||proof.options.length!==role.options.length||
    !proof.options.every((value,index)=>value===role.options[index])) {
    throw Error("Yerel makbuz bu tam iş sırasındaki karakter ve ayrıntılarla eşleşmiyor.");
  }
  return Object.freeze({actor:role.actor,receipt:digest(proof.receiptDigest),manifest:digest(proof.manifest)});
}

export async function makeRosterDeliveryLedger(
  roster:ReviewedRoster,received:readonly RosterReceiptPin[],selected:ReadonlySet<string>,signal:AbortSignal,
):Promise<Readonly<{bytes:Uint8Array<ArrayBuffer>; digest:string}>> {
  stopIfStale(signal);
  if(!selected.size||selected.size>roster.roles.length)throw Error("En az bir doğrulanan yerel makbuzu işaretle.");
  const allowed=new Set(roster.roles.map(item=>item.actor));
  const checked=new Map<string,RosterReceiptPin>();
  for(const entry of received){
    if(!allowed.has(entry.actor)||checked.has(entry.actor))throw Error("Makbuzlar bu iş sırasındaki ayrı karakterlere ait olmalı.");
    checked.set(entry.actor,entry);
  }
  for(const actor of selected)if(!checked.has(actor))throw Error("Yalnız bu oturumda doğrulanmış makbuzlar seçilebilir.");
  const rows=roster.roles.flatMap(({actor})=>{
    if(!selected.has(actor))return [];
    return [{karakter:actor,makbuz_sha256:digest(checked.get(actor)?.receipt)}];
  });
  const bytes=wire.encode(JSON.stringify({surum:1,taslak_sha256:roster.digest,teslimler:rows})+"\n");
  const sum=await digestBytes(bytes.buffer);
  stopIfStale(signal);
  return Object.freeze({bytes,digest:sum});
}
