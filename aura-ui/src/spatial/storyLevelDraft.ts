export const FLOORS = {tas:"Taş",ahsap:"Ahşap",seramik:"Seramik",beton:"Beton"} as const;
export type Floor = keyof typeof FLOORS;
export const ELEVATIONS=[0,24,48,72,96] as const;
export type Elevation=typeof ELEVATIONS[number];
export const RAMP_MAX_WIDTH=120;
export const ELEVATION_CONSTRAINT="Kot geçidi için fark 24 cm, genişlik 95–120 cm olmalı; alt odada tek yükselen geçit olabilir.";
export type Room = Readonly<{id:string;mekan:string;x:number;y:number;zemin:Floor;kot_cm?:Elevation}>;
export type Door = Readonly<{a:string;b:string;genislik_cm:number}>;
export type Level = Readonly<{surum:1|2;odalar:readonly Room[];gecitler:readonly Door[];baslangic:string;varis:string}>;
export type LevelStory = Readonly<{title:string;sites: readonly {id:string;label:string}[]}>;
type Row=Record<string,unknown>;

export const STORY_MAX=32768, LEVEL_MAX=16384;
const pattern=/^[a-z][a-z0-9-]{0,31}(?![\s\S])/;
const validId=(x:unknown):x is string=>typeof x==="string"&&pattern.test(x);
const text=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(x);
const number=(x:unknown,lo:number,hi:number):x is number=>typeof x==="number"&&Number.isInteger(x)&&lo<=x&&x<=hi;
const same=(obj:Row,wanted:string[])=>Object.keys(obj).length===wanted.length&&wanted.every(key=>Object.hasOwn(obj,key));
const invalid=()=>Error("Dosya yerel öykü veya mekân planı biçimine uymuyor.");

function row(data:unknown):Row {
  if(!data||typeof data!=="object"||Array.isArray(data))throw invalid();
  return data as Row;
}

export function readExactLevelJson(bytes:ArrayBuffer,max:number) {
  if(!bytes.byteLength||bytes.byteLength>max)throw Error("Dosya boş veya boyut sınırını aşıyor.");
  let data:unknown, source:string;
  try {source=new TextDecoder("utf-8",{fatal:true}).decode(bytes);data=JSON.parse(source);} catch {throw Error("Dosya geçerli UTF-8 JSON biçiminde olmalı.");}
  const tokens=source.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/gu)||[];
  const scopes:(Set<string>|null)[]=[];
  for(const [index,token] of tokens.entries()){
    if(token==="{")scopes.push(new Set());
    else if(token==="[")scopes.push(null);
    else if(token==="}"||token==="]")scopes.pop();
    else if(token.startsWith('"')&&tokens[index+1]===":"){
      const field:string=JSON.parse(token), keys=scopes.at(-1);
      if(!keys||keys.has(field))throw Error("Dosyada yinelenen bir alan var.");
      keys.add(field);
    }
  }
  return row(data);
}
export function readLevelStory(bytes:ArrayBuffer):LevelStory{
  const story=readExactLevelJson(bytes,STORY_MAX);
  if(!text(story.title,100)||!Array.isArray(story.locations)||!story.locations.length||story.locations.length>3)throw invalid();
  const ids=new Set<string>();
  const sites=story.locations.map(value=>{
    const loc=row(value);
    if(!validId(loc.id)||ids.has(loc.id)||!text(loc.label,120)) throw invalid();
    ids.add(loc.id);
    return {id:loc.id,label:loc.label};
  });
  return {title:story.title,sites};
}
export function blankLevel():Level{return {surum:1,odalar:[],gecitler:[],baslangic:"",varis:""};}
export const doorKey=(a:string,b:string)=>a<b?a+":"+b:b+":"+a;
export const elevationOf=(room:Room)=>room.kot_cm??0;
export const riseBetween=(a:Room,b:Room)=>Math.abs(elevationOf(a)-elevationOf(b));
export const nextTo=(a:Room,b:Room)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)===1;
export const at=(rooms:readonly Room[],x:number,y:number)=>rooms.find(r=>r.x===x&&r.y===y);

export function routes(level:Level) {
  const edges=new Map(level.odalar.map(r=>[r.id,new Set<string>()]));
  for(const d of level.gecitler){edges.get(d.a)?.add(d.b);edges.get(d.b)?.add(d.a);}
  const parents=new Map<string,string|null>();
  if(edges.has(level.baslangic)){
    const queue=[level.baslangic];
    parents.set(level.baslangic,null);
    for(let i=0;i<queue.length;i++) {
      const current=queue[i];
      for(const to of [...(edges.get(current)||[])].sort()) if(!parents.has(to)) {
        parents.set(to,current);queue.push(to);
      }
    }
  }
  const route:string[]=[];
  if(parents.has(level.varis)){
    let current:string|null=level.varis;
    while(current!==null){route.push(current);current=parents.get(current)??null;}
  }
  return {reachable:parents.size,route:route.reverse()};
}
export function validateLevel(data:unknown,story:LevelStory):Level{
  const plan=row(data);
  if((plan.surum!==1&&plan.surum!==2)||!same(plan,["surum","odalar","gecitler","baslangic","varis"]))throw invalid();
  if(!Array.isArray(plan.odalar)||plan.odalar.length<2||plan.odalar.length>16)throw Error("2–16 özgün oda tanımla.");
  const raised=plan.surum===2;
  const roomFields=["id","mekan","x","y","zemin",...(raised?["kot_cm"]:[])];
  const byId=new Map<string,Room>(), coordinates=new Set<string>();
  for(const value of plan.odalar){
    const r=row(value);
    if(!same(r,roomFields)||!validId(r.id)||byId.has(r.id))throw Error("Oda kimliği geçersiz veya yineleniyor.");
    if(!validId(r.mekan)||!story.sites.some(site=>site.id===r.mekan))throw Error("Oda mevcut bir öykü mekânına bağlı olmalı.");
    if(!number(r.x,-4,4)||!number(r.y,-4,4)||coordinates.has(r.x+":"+r.y))
      throw Error("Oda konumu ayrılmış ve −4 ile 4 arasında tam sayı hücresi olmalı.");
    if(typeof r.zemin!=="string"||!Object.hasOwn(FLOORS,r.zemin))throw Error("Zemin malzemesi desteklenmiyor.");
    if(raised&&!ELEVATIONS.includes(r.kot_cm as Elevation))throw Error("Oda kotu 0, 24, 48, 72 veya 96 cm olmalı.");
    coordinates.add(r.x+":"+r.y);
    byId.set(r.id,{id:r.id,mekan:r.mekan,x:r.x,y:r.y,zemin:r.zemin as Floor,...(raised?{kot_cm:r.kot_cm as Elevation}:{})});
  }
  const beginning=plan.baslangic, finish=plan.varis;
  if(!validId(beginning)||!validId(finish)||!byId.has(beginning)||!byId.has(finish)||beginning===finish)
    throw Error("Başlangıç ve varış farklı, tanımlı odalar olmalı.");
  if(!Array.isArray(plan.gecitler)||!plan.gecitler.length||plan.gecitler.length>24)throw Error("1–24 oda geçidi tanımla.");
  const keys=new Set<string>(), uphill=new Set<string>();
  const doors=plan.gecitler.map((value:unknown):Door=>{
    const d=row(value);
    if(!same(d,["a","b","genislik_cm"])||!validId(d.a)||!validId(d.b)||d.a===d.b)throw Error("Geçit iki farklı oda arasında olmalı.");
    const a=byId.get(d.a), b=byId.get(d.b);
    if(!a||!b||!nextTo(a,b))throw Error("Sadece aynı duvarı paylaşan odalar arasında geçit açılır.");
    if(!number(d.genislik_cm,95,180))throw Error("Geçit genişliği 95–180 cm arasında tam sayı olmalı.");
    const rise=riseBetween(a,b);
    if(rise){
      const low=elevationOf(a)<elevationOf(b)?a.id:b.id;
      if(rise!==24||d.genislik_cm>RAMP_MAX_WIDTH||uphill.has(low))throw Error(ELEVATION_CONSTRAINT);
      uphill.add(low);
    }
    const key=doorKey(d.a,d.b);
    if(keys.has(key))throw Error("Aynı ortak duvarda yinelenen geçit var.");
    keys.add(key);
    return {a:d.a<d.b?d.a:d.b,b:d.a<d.b?d.b:d.a,genislik_cm:d.genislik_cm};
  });
  const result:Level={surum:plan.surum,odalar:[...byId.values()].sort((a,b)=>a.id<b.id?-1:1),
    gecitler:doors.sort((a,b)=>doorKey(a.a,a.b)<doorKey(b.a,b.b)?-1:1),baslangic:beginning,varis:finish};
  if(routes(result).reachable!==result.odalar.length)throw Error("Başlangıçtan bütün odalara yürünebilir bir geçit zinciri olmalı.");
  return result;
}
export function readLevelDraft(bytes:ArrayBuffer,story:LevelStory){return validateLevel(readExactLevelJson(bytes,LEVEL_MAX),story);}

export async function levelReceipt(draft:Level,story:LevelStory,origin:ArrayBuffer){
  if(!globalThis.crypto?.subtle)throw Error("Mekân izini güvenli bir AURA oturumunda hesapla.");
  const checked=validateLevel(draft,story);
  const bytes=new TextEncoder().encode(JSON.stringify(checked,null,2)+"\n");
  if(bytes.length>LEVEL_MAX)throw invalid();
  const sha=async(raw:BufferSource)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),
    n=>n.toString(16).padStart(2,"0")).join("");
  const [storySha,levelSha]=await Promise.all([sha(origin),sha(bytes)]);
  return {bytes,storySha,levelSha,route:routes(checked).route};
}
