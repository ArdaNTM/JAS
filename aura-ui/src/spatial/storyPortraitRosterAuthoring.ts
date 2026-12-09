import {readCostumeStory,STORY_LIMIT} from "./storyCostumeDraft";
import {decodePortraitPlan,PORTRAIT_LIMIT} from "./storyPortraitDraft";
import {
  digestBytes,exactRosterChoice,inspectRoster,localBytes,readRosterStory,
  ROSTER_NAME,ROSTER_PROFILE,ROSTER_ROLE_LIMIT,ROSTER_STORY_NAME,stopIfStale,
} from "./storyPortraitRoster";
import {PORTRAIT_PRODUCTION_OPTION_LABELS,validPortraitOutputName,type PortraitProductionChoice} from "./storyPortraitProduction";
import {writeRosterArchive,type RosterArchiveEntry} from "./storyPortraitRosterArchive";

export const ROSTER_INDEX_NAME="portre-isleri.html";
export const ROSTER_ARCHIVE_NAME="aura-portre-isleri.zip";
export const ROSTER_JOB_SELECTION_NAME="portre-is-secimi.json";
const PORTABLE_ID=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/u;
const wire=new TextEncoder();
const encode=(value:unknown)=>wire.encode(JSON.stringify(value)+"\n");

export type WorkChoice=Readonly<{actor:string;job:string;options:PortraitProductionChoice}>;
export type WorkCatalogActor=Readonly<{id:string; name:string; room:string; roomName:string; role:string; ready:boolean}>;
export type WorkCatalog=Readonly<{
  title:string; storyDigest:string; portraitDigest:string; actors:readonly WorkCatalogActor[];
}>;
type PlanRow=Readonly<{karakter:string;cikti_adi:string;secenekler:PortraitProductionChoice;
  mekan:string;portre_dosyasi:string;portre_sha256:string;izdusus_sha256:string}>;
type FirstManifest=Readonly<{
  surum:1;profil:typeof ROSTER_PROFILE;secim_sha256:string;oyku_sha256:string;portreler_sha256:string;
  asama:"taslak";kaynak_taslak_sha256:null;teslim_secimi_sha256:null;isler:readonly PlanRow[];
}>;
type Verified=Awaited<ReturnType<typeof inspectRoster>>;
export type AuthoredRoster=Readonly<{
  manifestDigest:string;selectionDigest:string; manifest:FirstManifest;
  open:(signal:AbortSignal)=>Promise<Readonly<{verified:Verified; portrait:(actor:string)=>File}>>;
  selectionFile:()=>Blob; archiveFile:()=>Blob;
}>;

function suggestedJob(actor:string){
  return actor+"-portre";
}
export function defaultRosterChoice(actor:WorkCatalogActor):WorkChoice {
  if(!actor.ready)throw Error("Önce bu karakterin sürüm 2 portre taslağını hazırla.");
  return Object.freeze({actor:actor.id,job:suggestedJob(actor.id),options:Object.freeze([])});
}

function conditionRows(catalog:WorkCatalog, choices:readonly WorkChoice[]) {
  if(!Array.isArray(choices)||choices.length<1||choices.length>ROSTER_ROLE_LIMIT) {
    throw Error("1–25 ayrı portre işi seç.");
  }
  const catalogActors=new Map(catalog.actors.map(x=>[x.id,x]));
  const known=new Set<string>(), outputs=new Set<string>();
  return Object.freeze(choices.map(entry=>{
    if(!entry||Object.keys(entry).length!==3||
      !Object.hasOwn(entry,"actor")||!Object.hasOwn(entry,"job")||!Object.hasOwn(entry,"options")) {
      throw Error("Bir yerel iş yalnız karakter, çıktı kısa adı ve ayrıntılar içerebilir.");
    }
    const actor=catalogActors.get(entry.actor);
    if(!actor?.ready)throw Error("İş sırasında yalnız seçili öyküde sürüm 2 portresi bulunan karakteri kullan.");
    if(typeof entry.job!=="string"||!validPortraitOutputName(entry.job)){
      throw Error(actor.name+" için geçerli bir çıktı kısa adı yaz.");
    }
    if(known.has(actor.id)||outputs.has(entry.job))throw Error("Karakter ve çıktı kısa adı yinelenemez.");
    known.add(actor.id);outputs.add(entry.job);
    return Object.freeze({karakter:actor.id,cikti_adi:entry.job,secenekler:exactRosterChoice(entry.options)});
  }));
}

export function rosterChoiceWarnings(catalog:WorkCatalog,choices:readonly WorkChoice[]):ReadonlyMap<string,string>{
  const messages=new Map<string,string>(), names=new Map<string,string>();
  for(const item of choices) {
    const actor=catalog.actors.find(x=>x.id===item.actor);
    if(!actor?.ready)messages.set(item.actor,"Bu portre işe eklenemez.");
    else if(!validPortraitOutputName(item.job))messages.set(item.actor,"Yalnız küçük Latin harfleri, rakam ve kısa çizgiden oluşan farklı bir kısa ad yaz.");
    else{
      const used=names.get(item.job);
      if(used){
        messages.set(used,"Bu çıktı adı iki ayrı işte kullanılıyor.");
        messages.set(item.actor,"Bu çıktı adı iki ayrı işte kullanılıyor.");
      }
      names.set(item.job,item.actor);
    }
  }
  return messages;
}

// This version's HTML bytes are part of the native CLI format. Identifiers
// below passed strict ASCII checks, and options are fixed translated labels.
// Story titles, names, hooks, file paths and freeform text are not in HTML.
function canonicalIndex(plan:FirstManifest):Uint8Array<ArrayBuffer> {
  const rows=plan.isler.map((item,index)=>{
    const options=item.secenekler.map(option=>PORTRAIT_PRODUCTION_OPTION_LABELS[option]).join(", ")||"Temel portre, ek ayrıntı yok";
    return `<section><h2>${index+1}. ${item.karakter} · ${item.mekan}</h2><p>Çıktı kısa adı: <code>${item.cikti_adi}</code>.</p>`+
      `<p>Onayda aynen seçilecek ayrıntılar: ${options}.</p><p>Tek karakter portre dosyası: <code>${item.portre_dosyasi}</code></p>`+
      `<p>Portre izi: <code>${item.portre_sha256}</code></p></section>`;
  }).join("");
  return wire.encode(`<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>AURA yerel portre iş sırası</title>
<style>body{max-width:65rem;margin:auto;padding:1rem;background:#111720;color:#eef4fb;font:1rem system-ui;line-height:1.55}
section{padding:.75rem;border:1px solid #71859c;border-radius:.5rem;margin:.75rem 0}code{overflow-wrap:anywhere}
h2{font-size:1.15rem;margin:0}p{margin:.45rem 0}</style><h1>Yerel portre iş sırası</h1><p>Tam öykü dosyası: <code>${ROSTER_STORY_NAME}</code>. İzi: <code>${plan.oyku_sha256}</code>.</p>
<p>Her iş ayrı ayrı öykü ve tek portre dosyası seçimi, aynı çıktı kısa adı ve ayrı yetkili onayı gerektirir.
Bu dosyalar yalnız bir taslaktır; onay vermez, üretimi başlatmaz ve mevcut dosyaya dokunmaz.
Daha geniş bir proje ayrı öykü paketleriyle devam edebilir. Boş ek ayrıntı listesi eski tam tarif değildir.</p>
<main>${rows}</main></html>\n`);
}

function refuseBom(bytes:ArrayBuffer) {
  const beginning=new Uint8Array(bytes,0,Math.min(3,bytes.byteLength));
  if(beginning[0]===239&&beginning[1]===187&&beginning[2]===191){
    throw Error("Özgün JSON dosyasını UTF-8 işareti olmadan kaydet; yerel üretici kaynak izini olduğu gibi doğrular.");
  }
}

function requireIntegerPortraitTokens(bytes:ArrayBuffer) {
  // Native reads integer version and hair volume literally; JS would
  // otherwise hide changes like 2.0 or 105e0 when JSON.parse runs.
  const tokens=new TextDecoder().decode(bytes).match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/gu)??[];
  for(const [index,token] of tokens.entries()){
    if(!token.startsWith('"')||tokens[index+1]!==":")continue;
    const key=JSON.parse(token);
    if((key==="surum"||key==="sac_hacmi")&&!/^[0-9]+$/u.test(tokens[index+2]??"")) {
      throw Error("Portre sürümünü ve saç hacmini tam sayı olarak yaz.");
    }
  }
}

export async function inspectRosterAuthoring(
  storyFile:File,portraitFile:File,signal:AbortSignal,
):Promise<Readonly<{catalog:WorkCatalog;compile:(choices:readonly WorkChoice[],signal:AbortSignal)=>Promise<AuthoredRoster>}>> {
  if(storyFile===portraitFile)throw Error("Öykü ve portre taslağı için iki ayrı dosya seç.");
  const story=await localBytes(storyFile,STORY_LIMIT,signal);
  refuseBom(story);
  const profile=readRosterStory(story);
  // Validate story before opening the second file; no chooser auto-reads.
  const source=await localBytes(portraitFile,PORTRAIT_LIMIT,signal);
  refuseBom(source);
  const portraits=decodePortraitPlan(source,readCostumeStory(story));
  requireIntegerPortraitTokens(source);
  if(portraits.surum!==2)throw Error("İş sırası için sürüm 2 portre taslağı seç.");
  const planned=new Map(portraits.portreler.map(row=>[row.karakter,row]));
  const rooms=new Map(profile.story.locations.map(item=>[item.id,item.label]));
  const byId=new Map<string,WorkCatalogActor>();
  const actors=Object.freeze(profile.story.characters.map(item=>{
    const actor=Object.freeze({id:item.id,name:item.name,room:item.location,
      roomName:rooms.get(item.location)??item.location,role:item.role,
      ready:planned.has(item.id)&&PORTABLE_ID.test(item.id)&&PORTABLE_ID.test(item.location)&&
        validPortraitOutputName(item.id)&&validPortraitOutputName(item.location)});
    byId.set(actor.id,actor);
    return actor;
  }));
  const [storyDigest,portraitDigest]=await Promise.all([digestBytes(story),digestBytes(source)]);
  stopIfStale(signal);
  const catalog=Object.freeze({title:profile.story.title,storyDigest,portraitDigest,actors});

  async function compile(requested:readonly WorkChoice[],jobSignal:AbortSignal):Promise<AuthoredRoster>{
    stopIfStale(signal);stopIfStale(jobSignal);
    // Copy and validate all choices before the first await so later form
    // edits cannot alter a staged/downloaded work order.
    const chosen=conditionRows(catalog,requested);
    const selection=encode({surum:1,oyku_sha256:storyDigest,portreler_sha256:portraitDigest,isler:chosen});
    const portraitFiles=new Map<string,RosterArchiveEntry>();
    const rows=await Promise.all(chosen.map(async item=>{
      const actor=byId.get(item.karakter)!;
      const name="portre-"+actor.id+".json";
      const bytes=encode({surum:2,portreler:[planned.get(actor.id)]});
      portraitFiles.set(actor.id,{name,bytes});
      const [portraitDigest,projection]=await Promise.all([digestBytes(bytes.buffer),profile.project(actor.id,actor.room)]);
      return Object.freeze({...item,mekan:actor.room,portre_dosyasi:name,portre_sha256:portraitDigest,izdusus_sha256:projection});
    }));
    const selectionDigest=await digestBytes(selection.buffer);
    const manifest:FirstManifest=Object.freeze({surum:1,profil:ROSTER_PROFILE,secim_sha256:selectionDigest,
      oyku_sha256:storyDigest,portreler_sha256:portraitDigest,asama:"taslak",kaynak_taslak_sha256:null,
      teslim_secimi_sha256:null,isler:Object.freeze(rows)});
    const manifestBytes=encode(manifest);
    const manifestDigest=await digestBytes(manifestBytes.buffer);
    const stored=[
      {name:ROSTER_NAME,bytes:manifestBytes},{name:ROSTER_STORY_NAME,bytes:new Uint8Array(story)},
      {name:ROSTER_INDEX_NAME,bytes:canonicalIndex(manifest)},
      ...rows.map(item=>portraitFiles.get(item.karakter)!),
    ];
    const archive=writeRosterArchive(stored);
    stopIfStale(signal);stopIfStale(jobSignal);
    const manifestFile=new File([manifestBytes],ROSTER_NAME,{type:"application/json"});
    const originalStory=new File([story],ROSTER_STORY_NAME,{type:"application/json"});
    function live(){
      stopIfStale(signal);stopIfStale(jobSignal);
    }
    return Object.freeze({manifest,manifestDigest,selectionDigest,
      selectionFile:()=>{live();return new Blob([selection],{type:"application/json"});},
      archiveFile:()=>{live();return new Blob([archive],{type:"application/zip"});},
      async open(openSignal:AbortSignal){
        live();
        const verified=await inspectRoster(manifestFile,manifestDigest,originalStory,openSignal);
        live();stopIfStale(openSignal);
        return Object.freeze({verified,portrait:(actor:string)=>{
          live();stopIfStale(openSignal);
          const shot=portraitFiles.get(actor);
          if(!shot)throw Error("Yalnız iş sırasında seçilmiş tek karakterin portresi hazır.");
          return new File([shot.bytes],shot.name,{type:"application/json"});
        }});
      },
    });
  }
  return Object.freeze({catalog,compile});
}
