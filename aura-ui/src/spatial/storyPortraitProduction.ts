import { decodeBoundedLocalStoryObject, readPortraitStory, STORY_LIMIT } from "./storyCostumeDraft";
import { readPortraitStoryCast } from "./storyCastDraft";
import { decodePortraitPlan, PORTRAIT_LIMIT } from "./storyPortraitDraft";

const BASE = "/api/creative/local-portrait";
const RECIPE = "portre-atolyesi-ten-mimik-v2";
const MAX_RESPONSE = 12_288;
const ID = /^[a-z0-9][a-z0-9-]{0,47}(?![\s\S])/u;
const HASH = /^[a-f0-9]{64}(?![\s\S])/u;
const APPROVAL = /^[a-zA-Z0-9-]{1,64}(?![\s\S])/u;
const reserved = /^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])$/u;
const asciiBytes = new TextEncoder();
type Row = Record<string, unknown>;
export type ExactPortraitApprovalStatus =
  "bekliyor"|"onayli"|"reddedildi"|"suresi_doldu"|"kullanildi"|"geri_alindi";

export const PORTRAIT_PRODUCTION_OPTIONS=Object.freeze(["iris","bakis","kas","goz-acikligi","yuz"] as const);
export type PortraitProductionOption=typeof PORTRAIT_PRODUCTION_OPTIONS[number];
export type PortraitProductionChoice=readonly PortraitProductionOption[];

export const PORTRAIT_PRODUCTION_OPTION_LABELS:Readonly<Record<PortraitProductionOption,string>>=Object.freeze({
  iris:"Ayrıntılı iris",bakis:"Yatay bakış",kas:"Kaş mimikleri","goz-acikligi":"Göz açıklığı",yuz:"Yüz işçiliği",
});

export type AuthoringPortraitOptions=Readonly<{
  irisActors:readonly string[];gazeActors:readonly string[];browActors:readonly string[];
  lidActors:readonly string[];faceActors:readonly string[];
}>;

const AUTHORING_ROSTER:Readonly<Record<PortraitProductionOption,keyof AuthoringPortraitOptions>>={
  iris:"irisActors",bakis:"gazeActors",kas:"browActors","goz-acikligi":"lidActors",yuz:"faceActors",
};

export function authoringPortraitOptions(actor:string,options:AuthoringPortraitOptions):PortraitProductionChoice {
  return Object.freeze(PORTRAIT_PRODUCTION_OPTIONS.filter(option=>options[AUTHORING_ROSTER[option]].includes(actor)));
}

/** Wire receipts are canonical, never silently normalized. UI order is canonical before calling this boundary. */
function exactOptions(value:unknown):PortraitProductionChoice {
  if (!Array.isArray(value)||value.length>PORTRAIT_PRODUCTION_OPTIONS.length) {
    throw Error("Üretim ayrıntıları sabit bir seçenek listesi olmalı.");
  }
  let previous=-1;
  for (const option of value) {
    const index=PORTRAIT_PRODUCTION_OPTIONS.findIndex(supported=>supported===option);
    if (index<=previous) throw Error("Üretim ayrıntıları geçerli ve tekil seçeneklerden beklenen sırayla oluşmalı.");
    previous=index;
  }
  return Object.freeze([...value] as PortraitProductionOption[]);
}

function optionsMatch(value:unknown,expected:PortraitProductionChoice) {
  return Array.isArray(value)&&value.length===expected.length&&expected.every((option,index)=>value[index]===option);
}

export type PortraitProductionSelection = Readonly<{
  storySha: string; portraitSha: string; actor: string; room: string; job: string;
  options?:PortraitProductionChoice; expectedPreview?:string;
  body: Readonly<{oyku:string;oyku_izi:string;portre:string;portre_izi:string;karakter:string;cikti_adi:string;
    secenekler?:PortraitProductionChoice}>;
}>;
export type PortraitProductionProof = Readonly<{
  manifest: string; preview: string; files: ReadonlyMap<string,string>; options?:PortraitProductionChoice; receiptDigest?:string;
}>;
export type PortraitProductionReview = Readonly<{ approval: string; selection: PortraitProductionSelection }>;

function record(value: unknown, fields: readonly string[], label: string): Row {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== fields.length
    || !fields.every(field => Object.hasOwn(value,field))) throw Error(label);
  return value as Row;
}

function safeId(value: string) { return ID.test(value) && !reserved.test(value); }
export function validPortraitOutputName(value:string) { return safeId(value); }
export function validPortraitApprovalId(value:string) {
  return APPROVAL.test(value) && /[A-Za-z0-9]/u.test(value);
}
export function attachPortraitReview(selection:PortraitProductionSelection,approval:string):PortraitProductionReview {
  if (!validPortraitApprovalId(approval)) throw Error("Yerel inceleme kimliği beklenen biçimde değil.");
  return Object.freeze({selection,approval});
}


async function hash(bytes:ArrayBuffer):Promise<string> {
  if (!globalThis.crypto?.subtle) throw Error("İnceleme izini güvenli yerel AURA oturumunda hesapla.");
  const output = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes));
  return [...output].map(value=>value.toString(16).padStart(2,"0")).join("");
}

function base64(bytes:ArrayBuffer):string {
  // The maximum complete reviewed story is 32 KiB. No encoding of other
  // files, paths, credentials, or ambient data.
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export async function makePortraitProductionSelection(
  storyBytes:ArrayBuffer, reviewedPortrait:ArrayBuffer, expectedStory:string, expectedPlan:string, actor:string, job:string,
  productionOptions?:PortraitProductionChoice,
):Promise<PortraitProductionSelection> {
  if (!safeId(actor) || !validPortraitOutputName(job)) {
    throw Error("Çıktı adı küçük Latin harfleriyle, rakam ve kısa çizgiyle yazılmalı.");
  }
  if (!storyBytes.byteLength || storyBytes.byteLength>STORY_LIMIT
    || !reviewedPortrait.byteLength || reviewedPortrait.byteLength>PORTRAIT_LIMIT
    || !HASH.test(expectedStory) || !HASH.test(expectedPlan)) {
    throw Error("Tam incelenmiş küçük öykü ve portre dosyaları gerekli.");
  }
  const options=productionOptions===undefined?undefined:exactOptions(productionOptions);
  const storyCopy=storyBytes.slice(0), portraits=reviewedPortrait.slice(0);
  const localStory=readPortraitStory(storyCopy);
  const plan=decodePortraitPlan(portraits,localStory);
  const person=readPortraitStoryCast(storyCopy).characters.find(item=>item.id===actor);
  const portrait=plan.portreler.find(item=>item.karakter===actor);
  if (!person || !safeId(person.location) || !portrait || plan.surum!==2) {
    throw Error("Yalnız bağlı bir mekânı olan, sürüm 2 planındaki seçili portre üretilebilir.");
  }
  const single=asciiBytes.encode(JSON.stringify({surum:2,portreler:[portrait]})+"\n").buffer;
  const [storySha,planSha,portraitSha]=await Promise.all([hash(storyCopy),hash(portraits),hash(single)]);
  if (storySha!==expectedStory || planSha!==expectedPlan) throw Error("Hazırlık sırasında incelenmiş kaynak değişti.");
  return Object.freeze({storySha,portraitSha,actor,job,room:person.location,...(options!==undefined?{options}:{}),body:Object.freeze({
    oyku:base64(storyCopy),oyku_izi:storySha,portre:base64(single),portre_izi:portraitSha,karakter:actor,cikti_adi:job,
    ...(options!==undefined?{secenekler:options}:{}),
  })});
}

async function guardedPost(path:"incele"|"durum"|"uret"|"makbuz",body:object,signal:AbortSignal) {
  let response:Response;
  try {
    response=await fetch(BASE+"/"+path,{method:"POST",headers:{ "Content-Type":"application/json","Accept":"application/json" },
      credentials:"same-origin",mode:"same-origin",redirect:"error",cache:"no-store",body:JSON.stringify(body),signal});
  } catch {
    throw Error(signal.aborted?"Bu ekrandaki yerel istek bırakıldı.":"Yerel AURA üreticisine bağlantı kurulamadı.");
  }
  if (response.status===401 || response.status===403) throw Error(path==="incele"
    ? "Bu yerel oturum inceleme isteği açmaya yetkili değil."
    : "Ayrı onay bekliyor, kullanılmış veya bu seçime ait değil. Üretim doğrulanmadı.");
  if (path==="makbuz" && (response.status===404 || response.status===409))
    throw Error("Bu kesin seçim için doğrulanmış bir yerel makbuz yok. Yeni bir üretim başlatılmadı.");
  if (response.status===404 && path==="durum") throw Error("Bu kesin yerel seçim için inceleme bulunamadı.");
  if (response.status===404 || response.status===503) throw Error("Yerel üretici kullanılamıyor ya da üretim tamamlanmadı.");
  if (response.status!==(path==="incele"?202:200)
    || response.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase()!=="application/json"
    || !response.body) throw Error("Yerel üretim yanıtı doğrulanamadı.");
  const reader=response.body.getReader(), chunks:Uint8Array[]=[];
  let size=0;
  try {
    for (;;) {
      const current=await reader.read();
      if (current.done) break;
      size+=current.value.byteLength;
      if (size>MAX_RESPONSE) throw Error("Yerel yanıt boyut sınırını aştı.");
      chunks.push(current.value);
    }
  } catch (reason) {
    await reader.cancel().catch(()=>undefined);
    throw reason;
  } finally { reader.releaseLock(); }
  const bytes=new Uint8Array(size);
  let offset=0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.byteLength; }
  try { return decodeBoundedLocalStoryObject(bytes.buffer, MAX_RESPONSE); }
  catch { throw Error("Yerel üretim yanıtı okunamadı."); }
}

export async function requestPortraitProductionReview(selection:PortraitProductionSelection,signal:AbortSignal):Promise<PortraitProductionReview> {
  const received=record(await guardedPost("incele",selection.body,signal),
    ["durum","mesaj","onay_kimligi","inceleme"],"Yerel inceleme yanıtı beklenen biçimde değil.");
  const checked=record(received.inceleme,["karakter","cikti_adi","oyku_izi","portre_izi",
    ...(selection.options!==undefined?["secenekler"]:[])],"İnceleme tam seçimi içermiyor.");
  const token=received.onay_kimligi;
  if (received.durum!=="onay_bekliyor" || typeof token!=="string" || !validPortraitApprovalId(token)
    || checked.karakter!==selection.actor || checked.cikti_adi!==selection.job
    || checked.oyku_izi!==selection.storySha || checked.portre_izi!==selection.portraitSha
    || (selection.options!==undefined&&!optionsMatch(checked.secenekler,selection.options))) {
    throw Error("Yetkili inceleme kimliği bu seçimin tam izleriyle eşleşmiyor.");
  }
  return attachPortraitReview(selection,token);
}

export async function readPortraitProductionReview(review:PortraitProductionReview,signal:AbortSignal):Promise<ExactPortraitApprovalStatus> {
  const {selection,approval}=review;
  const row=record(await guardedPost("durum",{...selection.body,onay_kimligi:approval},signal),
    ["durum"],"Bu incelemenin durumu doğrulanamadı.");
  switch(row.durum){
    case "bekliyor":case "onayli":case "reddedildi":case "suresi_doldu":case "kullanildi":case "geri_alindi":
      return row.durum;
    default:throw Error("Bu incelemenin durumu doğrulanamadı.");
  }
}

export function runApprovedPortraitProduction(review:PortraitProductionReview,signal:AbortSignal):Promise<PortraitProductionProof> {
  return checkedProof("uret",review,signal);
}

export function readCompletedPortraitProduction(review:PortraitProductionReview,signal:AbortSignal):Promise<PortraitProductionProof> {
  return checkedProof("makbuz",review,signal);
}

// This runs only after every field has been checked against the exact
// authorized response. Native stores the same compact sorted JSON without a
// final newline. The format is ASCII-only IDs, checksum text, and option IDs.
function nativeReceiptJson(value:unknown):string {
  if(Array.isArray(value))return "["+value.map(nativeReceiptJson).join(",")+"]";
  if(value!==null&&typeof value==="object"){
    const object=value as Row;
    return "{"+Object.keys(object).sort().map(key=>JSON.stringify(key)+":"+nativeReceiptJson(object[key])).join(",")+"}";
  }
  return JSON.stringify(value);
}

async function checkedProof(path:"uret"|"makbuz",review:PortraitProductionReview,signal:AbortSignal):Promise<PortraitProductionProof> {
  const {selection,approval}=review;
  const received=record(await guardedPost(path,{...selection.body,onay_kimligi:approval},signal),
    ["durum","mesaj","makbuz"],"Yerel üretim makbuzu alınamadı.");
  const proof=record(received.makbuz,["recipe","actor","job","destination","story_sha256","portrait_sha256",
    "preview_sha256","manifest_sha256","files","portrait_files",
    ...(selection.options!==undefined?["options"]:[])],"Yerel üretim makbuzu beklenen biçimde değil.");
  const assets=[`karakter-${selection.actor}.blend`,`karakter-${selection.actor}.glb`];
  const owned=[...assets,`mekan-${selection.room}.blend`,`mekan-${selection.room}.glb`,"manifest.json"];
  const files=record(proof.files,owned,"Makbuz beklenen tek yüz ve mekân dosyalarını içermiyor.");
  if (received.durum!=="hazir" || proof.recipe!==RECIPE || proof.actor!==selection.actor || proof.job!==selection.job
    || proof.story_sha256!==selection.storySha || proof.portrait_sha256!==selection.portraitSha
    || typeof proof.preview_sha256!=="string" || !HASH.test(proof.preview_sha256)
    || (selection.expectedPreview!==undefined&&selection.expectedPreview!==proof.preview_sha256)
    || typeof proof.destination!=="string" || !HASH.test(proof.destination)
    || typeof proof.manifest_sha256!=="string" || proof.manifest_sha256!==files["manifest.json"]
    || !Array.isArray(proof.portrait_files) || proof.portrait_files.length!==assets.length
    || !assets.every((name,index)=>proof.portrait_files[index]===name)
    || !owned.every(key=>typeof files[key]==="string" && HASH.test(files[key]))
    || (selection.options!==undefined&&!optionsMatch(proof.options,selection.options))) {
    throw Error("Üretim makbuzu bu karakter, bağlı mekân veya onaylı seçimle eşleşmiyor.");
  }
  const receiptDigest=selection.expectedPreview===undefined?undefined:await hash(asciiBytes.encode(nativeReceiptJson(proof)).buffer);
  return {manifest:proof.manifest_sha256,preview:proof.preview_sha256,files:new Map(owned.map(key=>[key,files[key] as string])),
    ...(selection.options!==undefined?{options:selection.options}:{}),...(receiptDigest?{receiptDigest}:{})};
}

export type PortraitCopyResult=Readonly<{name:string;state:"aynı"|"farklı"|"seçilmedi"}>;
export type PortraitCopySnapshot=Readonly<{proof:PortraitProductionProof;rows:readonly PortraitCopyResult[]}>;
/**
 * A complete observation is different from accumulated last-seen rows. Only
 * one successful explicit selection can establish that all copies matched
 * together. Do not retain File objects, observed bytes, or local paths.
 */
export function completePortraitCopyObservation(
  proof:PortraitProductionProof, observed:readonly PortraitCopyResult[],
):boolean {
  if(!proof.files.size||observed.length!==proof.files.size)return false;
  const seen=new Set<string>();
  for(const row of observed){
    if(row.state!=="aynı"||!proof.files.has(row.name)||seen.has(row.name))return false;
    seen.add(row.name);
  }
  return true;
}
export function mergePortraitCopySnapshot(
  proof:PortraitProductionProof, prior:PortraitCopySnapshot|null, latest:readonly PortraitCopyResult[],
):PortraitCopySnapshot {
  // A new check reports "seçilmedi" for files outside its explicit local
  // selection. Only a file actually checked this time replaces its last result.
  const current=new Map(latest.map(row=>[row.name,row.state]));
  const last=new Map(prior?.proof===proof?prior.rows.map(row=>[row.name,row.state]):[]);
  return {proof,rows:[...proof.files.keys()].map(name=>{
    const checked=current.get(name);
    return {name,state:checked&&checked!=="seçilmedi"?checked:(last.get(name)??"seçilmedi")};
  })};
}

const COPY_ASSET_MAX=48_000_000;
const COPY_MANIFEST_MAX=64_000;
const COPY_TOTAL_MAX=120_000_000;

export async function compareSelectedPortraitCopies(
  proof:PortraitProductionProof, copies:readonly File[], signal:AbortSignal,
):Promise<readonly PortraitCopyResult[]> {
  // Validate the entire selection before opening even the first file.
  if (!copies.length || copies.length>proof.files.size) throw Error("Makbuzdaki dosyalardan birini veya birkaçını seç.");
  const byName=new Map<string,File>();
  let total=0;
  for (const copy of copies) {
    if (!proof.files.has(copy.name) || byName.has(copy.name)) throw Error("Yalnız makbuzdaki özgün dosya adlarını birer kez seç.");
    const limit=copy.name==="manifest.json"?COPY_MANIFEST_MAX:COPY_ASSET_MAX;
    if (!Number.isSafeInteger(copy.size) || copy.size<1 || copy.size>limit) {
      throw Error("Seçilen dosyalardan biri boş veya yerel karşılaştırma sınırını aşıyor.");
    }
    total+=copy.size;
    if (total>COPY_TOTAL_MAX) throw Error("Seçili dosyalar birlikte boyut sınırını aşıyor.");
    byName.set(copy.name,copy);
  }
  function ensureCurrent() {
    if (signal.aborted) throw Error("Bu dosya seçimi bırakıldı.");
  }
  ensureCurrent();
  const result:PortraitCopyResult[]=[];
  // Hash separately and sequentially: the browser need not hold a whole
  // production package in memory and never sends bytes off this page.
  for (const [name,expected] of proof.files) {
    const file=byName.get(name);
    if (!file) {
      result.push({name,state:"seçilmedi"});
      continue;
    }
    let bytes:ArrayBuffer;
    try { bytes=await file.arrayBuffer(); }
    catch { throw Error("Seçilen yerel dosya okunamadı."); }
    ensureCurrent();
    if (bytes.byteLength!==file.size) throw Error("Seçilen yerel dosya okuma sırasında değişti.");
    const observed=await hash(bytes);
    ensureCurrent();
    result.push({name,state:observed===expected?"aynı":"farklı"});
  }
  return result;
}
