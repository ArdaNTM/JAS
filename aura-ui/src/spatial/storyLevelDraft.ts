export const FLOORS = {tas:"Taş",ahsap:"Ahşap",seramik:"Seramik",beton:"Beton"} as const;
export type Floor = keyof typeof FLOORS;
export const ELEVATIONS=[0,24,48,72,96] as const;
export type Elevation=typeof ELEVATIONS[number];
export const RAMP_MAX_WIDTH=120;
export const ELEVATION_CONSTRAINT="Kot geçidi için fark 24 cm, genişlik 95–120 cm olmalı; alt odada tek yükselen geçit olabilir.";
export type Room = Readonly<{id:string;mekan:string;x:number;y:number;zemin:Floor;kot_cm?:Elevation}>;
export type Door = Readonly<{a:string;b:string;genislik_cm:number}>;
export const WALLS={dogu:[1,0,"Doğu"],bati:[-1,0,"Batı"],kuzey:[0,1,"Kuzey"],guney:[0,-1,"Güney"]} as const;
export type Wall=keyof typeof WALLS;
export type Glazing="acik"|"saydam";
export type WindowDraft=Readonly<{oda:string;cephe:Wall;genislik_cm:number;denizlik_cm:90|110|130;yukseklik_cm:60|90;cam:Glazing}>;
export const EXTERIOR_CONSTRAINT="Pencere yalnız boş dış duvara açılır; duvar başına tek pencere.";
export type CeilingDraft=Readonly<{oda:string;aciklik_cm:number;yuzey:"siva"|"ahsap"}>;
export const CEILING_OPENINGS=[0,60,70,80,90,100,110,120,130,140,150,160] as const;
export type SwingDraft=Readonly<{a:string;b:string;acilis:string;yuzey:"ahsap"|"boyalimetal"}>;
export const SWING_WIDTH_MAX=130;
export type InterlockDraft=Readonly<{a:string;b:string;kumanda_oda:string;cephe:Wall}>;
export type Level = Readonly<{surum:1|2|3|4|5|6;kilitler?:readonly InterlockDraft[];kanatlar?:readonly SwingDraft[];pencereler?:readonly WindowDraft[];tavanlar?:readonly CeilingDraft[];odalar:readonly Room[];gecitler:readonly Door[];baslangic:string;varis:string}>;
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

export function wallIsExterior(level:Level,room:Room,wall:Wall) {
  const [dx,dy]=WALLS[wall];
  return !at(level.odalar,room.x+dx,room.y+dy);
}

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
  if(plan.surum!==1&&plan.surum!==2&&plan.surum!==3&&plan.surum!==4&&plan.surum!==5&&plan.surum!==6)throw invalid();
  const version=plan.surum;
  const fields=["surum","odalar","gecitler","baslangic","varis",...(version>=3?["pencereler"]:[]),...(version>=4?["tavanlar"]:[]),...(version>=5?["kanatlar"]:[]),...(version===6?["kilitler"]:[])];
  if(!same(plan,fields))throw invalid();
  if(!Array.isArray(plan.odalar)||plan.odalar.length<2||plan.odalar.length>16)throw Error("2–16 özgün oda tanımla.");
  const raised=version>=2;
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
  const result:Level={surum:version,odalar:[...byId.values()].sort((a,b)=>a.id<b.id?-1:1),
    gecitler:doors.sort((a,b)=>doorKey(a.a,a.b)<doorKey(b.a,b.b)?-1:1),baslangic:beginning,varis:finish};
  if(routes(result).reachable!==result.odalar.length)throw Error("Başlangıçtan bütün odalara yürünebilir bir geçit zinciri olmalı.");
  if(version<3)return result;
  if(!Array.isArray(plan.pencereler)||plan.pencereler.length>32)throw Error("En fazla 32 dış duvar penceresi seç.");
  const walls=new Set<string>();
  const windows=plan.pencereler.map((value:unknown):WindowDraft=>{
    const window=row(value);
    if(!same(window,["oda","cephe","genislik_cm","denizlik_cm","yukseklik_cm","cam"]))
      throw Error("Pencere yalnız desteklenen altı alanı alır.");
    const {oda,cephe,genislik_cm,denizlik_cm,yukseklik_cm,cam}=window;
    if(!validId(oda)||typeof cephe!=="string"||!Object.hasOwn(WALLS,cephe))
      throw Error("Pencere için bilinen dış oda duvarını seç.");
    if(!number(genislik_cm,70,160)||(denizlik_cm!==90&&denizlik_cm!==110&&denizlik_cm!==130)||
      (yukseklik_cm!==60&&yukseklik_cm!==90)||(cam!=="acik"&&cam!=="saydam"))
      throw Error("Pencere genişliği 70–160 cm; denizlik 90/110/130 cm, yükseklik 60/90 cm, cam açık veya saydam olmalı.");
    const room=byId.get(oda), wall=cephe as Wall, key=oda+":"+wall;
    if(!room||!wallIsExterior(result,room,wall)||walls.has(key))throw Error(EXTERIOR_CONSTRAINT);
    walls.add(key);
    return {oda,cephe:wall,genislik_cm,denizlik_cm,yukseklik_cm,cam};
  });
  const withWindows={...result,pencereler:windows.sort((a,b)=>(a.oda+":"+a.cephe)<(b.oda+":"+b.cephe)?-1:1)};
  if(version<4)return withWindows;
  if(!Array.isArray(plan.tavanlar)||plan.tavanlar.length>16)throw Error("En fazla 16 oda tavanı tanımla.");
  const roofRooms=new Set<string>();
  const ceilings=plan.tavanlar.map((value:unknown):CeilingDraft=>{
    const roof=row(value);
    if(!same(roof,["oda","aciklik_cm","yuzey"]))throw Error("Tavan yalnız oda, tepe açıklığı ve yüzey alır.");
    const {oda,aciklik_cm,yuzey}=roof;
    if(!validId(oda)||!byId.has(oda)||roofRooms.has(oda))throw Error("Her bilinen odanın en fazla bir tavanı olabilir.");
    if(!CEILING_OPENINGS.includes(aciklik_cm as typeof CEILING_OPENINGS[number])||(yuzey!=="siva"&&yuzey!=="ahsap"))
      throw Error("Tepe açıklığı kapalı veya 60–160 cm (10 cm adımlı); yüzey sıva ya da ahşap olmalı.");
    roofRooms.add(oda);
    return {oda,aciklik_cm:aciklik_cm as number,yuzey};
  });
  const withRoofs={...withWindows,tavanlar:ceilings.sort((a,b)=>a.oda<b.oda?-1:1)};
  if(version<5)return withRoofs;
  if(!Array.isArray(plan.kanatlar)||plan.kanatlar.length>12)throw Error("En fazla 12 hareketli kapı kanadı seç.");
  const linked=new Map(doors.map(d=>[doorKey(d.a,d.b),d]));
  const usedDoors=new Set<string>(), landing=new Set<string>(), gateNames=new Set<string>();
  const gates=plan.kanatlar.map((value:unknown):SwingDraft=>{
    const gate=row(value);
    if(!same(gate,["a","b","acilis","yuzey"]))throw Error("Kapı kanadı iki oda, açılış yönü ve yüzey alır.");
    const {a,b,acilis,yuzey}=gate;
    if(!validId(a)||!validId(b)||!validId(acilis)||(yuzey!=="ahsap"&&yuzey!=="boyalimetal"))
      throw Error("Kapı odaları, açılış yönü ve yüzeyi geçersiz.");
    const key=doorKey(a,b), door=linked.get(key);
    if(!door||(acilis!==a&&acilis!==b)||usedDoors.has(key))throw Error("Kanat yalnız mevcut, yinelenmemiş geçide eklenir.");
    if((byId.get(a)?.kot_cm!==byId.get(b)?.kot_cm)||door.genislik_cm>SWING_WIDTH_MAX)
      throw Error("Hareketli kapı yalnız aynı kottaki 95–130 cm geçide sığar.");
    if(uphill.has(acilis)||landing.has(acilis))throw Error("Kanadın açıldığı odada yükselen rampa veya ikinci hareketli kanat olamaz.");
    const stable=door.a+"-"+door.b;
    if(gateNames.has(stable))throw Error("Kapı kimlikleri birleşince çakışıyor; oda kimliğini değiştir.");
    gateNames.add(stable);
    usedDoors.add(key);landing.add(acilis);
    return {a:door.a,b:door.b,acilis,yuzey};
  });
  const withGates={...withRoofs,kanatlar:gates.sort((a,b)=>doorKey(a.a,a.b)<doorKey(b.a,b.b)?-1:1)};
  if(version!==6)return withGates;
  if(!Array.isArray(plan.kilitler)||plan.kilitler.length>8)throw Error("En fazla sekiz kapı kilidi ve kumanda seç.");
  const locked=new Set<string>(), panels=new Set<string>();
  const locks=plan.kilitler.map((value:unknown):InterlockDraft=>{
    const lock=row(value);
    if(!same(lock,["a","b","kumanda_oda","cephe"]))throw Error("Kilit iki kapı odası, kumanda odası ve duvar alır.");
    const {a,b,kumanda_oda,cephe}=lock;
    if(!validId(a)||!validId(b)||!validId(kumanda_oda)||typeof cephe!=="string"||!Object.hasOwn(WALLS,cephe))
      throw Error("Kilit kumandası için bilinen oda ve duvarı seç.");
    const key=doorKey(a,b), side=cephe as Wall, station=byId.get(kumanda_oda);
    if(!usedDoors.has(key)||locked.has(key))throw Error("Kilit yalnız mevcut, yinelenmemiş hareketli kapıya bağlanır.");
    const panelKey=kumanda_oda+":"+side;
    if(!station||!panelWallFree(withGates,station,side)||panels.has(panelKey))
      throw Error("Kumanda yalnız geçitsiz, penceresiz boş duvara yerleşir.");
    locked.add(key);panels.add(panelKey);
    return {a:a<b?a:b,b:a<b?b:a,kumanda_oda,cephe:side};
  }).sort((a,b)=>doorKey(a.a,a.b)<doorKey(b.a,b.b)?-1:1);
  const completed={...withGates,kilitler:locks};
  if(interactionOrder(completed)===null)throw Error("Kumandaların hepsine sırayla ulaşılamıyor; kapalı kilit zincirini değiştir.");
  return completed;
}
export function panelWallFree(level:Level,room:Room,wall:Wall) {
  const [dx,dy]=WALLS[wall];
  const mate=at(level.odalar,room.x+dx,room.y+dy);
  return !level.pencereler?.some(window=>window.oda===room.id&&window.cephe===wall)&&
    (!mate||!level.gecitler.some(door=>doorKey(door.a,door.b)===doorKey(room.id,mate.id)));
}
export function interactionOrder(level:Level):InterlockDraft[]|null {
  const blocked=new Map((level.kilitler??[]).map(row=>[doorKey(row.a,row.b),row]));
  const steps:InterlockDraft[]=[];
  let current=level.baslangic;
  while(blocked.size){
    const reached=new Set([current]),queue=[current];
    for(let i=0;i<queue.length;i++)for(const passage of level.gecitler){
      if(blocked.has(doorKey(passage.a,passage.b)))continue;
      const next=passage.a===queue[i]?passage.b:passage.b===queue[i]?passage.a:"";
      if(next&&!reached.has(next)){reached.add(next);queue.push(next);}
    }
    const match=[...blocked.entries()].sort(([a],[b])=>a<b?-1:1).find(([,row])=>reached.has(row.kumanda_oda));
    if(!match)return null;
    const [key,step]=match;
    steps.push(step);blocked.delete(key);current=step.kumanda_oda;
  }
  return steps;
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
