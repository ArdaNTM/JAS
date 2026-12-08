import { useContext, useEffect, useRef, useState } from "react";
import LocalStoryLevelGate from "./LocalStoryLevelGate";
import LocalStoryLevelCeiling from "./LocalStoryLevelCeiling";
import LocalStoryLevelWindows from "./LocalStoryLevelWindows";
import LocalStoryLevelDressing from "./LocalStoryLevelDressing";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import {
  ELEVATIONS, FLOORS, LEVEL_MAX, RAMP_MAX_WIDTH, STORY_MAX, WALLS, at, blankLevel, doorKey, elevationOf, interactionOrder, levelReceipt, nextTo,
  readLevelDraft, readLevelStory, riseBetween, routes,
  type Elevation, type Floor, type LevelStory, type Level, type Room, type WindowDraft, type CeilingDraft, type SwingDraft, type InterlockDraft,
} from "../spatial/storyLevelDraft";
import "./localStoryLevelAuthoring.css";

const coords=Array.from({length:9},(_,i)=>i-4);
const initial=()=>({draft:blankLevel(),undo:[] as Level[],redo:[] as Level[]});
type Receipt=Awaited<ReturnType<typeof levelReceipt>>;

export default function LocalStoryLevelAuthoring({blocked=false}:{blocked?:boolean}){
  const visible=useContext(DrawerImageVisibility)&&!blocked;
  const [open,setOpen]=useState(false);
  useEffect(()=>{if(!visible)setOpen(false);},[visible]);
  return <section className="astral-card" aria-label="Yürünebilir öykü mekânı">
    <h3>Yürünebilir öykü mekânı</h3>
    <p>Oda yerleşimini ve gerçek kapı açıklıklarını planla. Blender ve Godot üretimi için ayrı incele.</p>
    <button className="astral-pill" type="button" disabled={!visible} aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"Mekân atölyesini kapat":"Mekân atölyesini aç"}
    </button>
    {visible&&open&&<Planner/>}
  </section>;
}

function Planner(){
  const [story,setStory]=useState<LevelStory|null>(null);
  const [history,setHistory]=useState(initial);
  const [selection,setSelection]=useState("");
  const [cell,setCell]=useState<[number,number]>([0,0]);
  const [keyboardCell,setKeyboardCell]=useState<[number,number]>([0,0]);
  const board=useRef<HTMLDivElement>(null);
  const [site,setSite]=useState("");
  const [floor,setFloor]=useState<Floor>("tas");
  const [newElevation,setNewElevation]=useState<Elevation>(0);
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const [receipt,setReceipt]=useState<Receipt|null>(null);
  const raw=useRef<ArrayBuffer|null>(null), epoch=useRef(0), url=useRef<string|null>(null);
  const {draft}=history;
  const picked=draft.odalar.find(r=>r.id===selection);
  const {route,reachable}=routes(draft);
  function cleanup(){if(url.current)URL.revokeObjectURL(url.current);url.current=null;}
  function invalidate(){epoch.current++;cleanup();setReceipt(null);setBusy(false);setStatus("");}
  useEffect(()=>()=>{epoch.current++;cleanup();},[]);
  const describe=(r:Room)=>`${r.id} · ${story?.sites.find(site=>site.id===r.mekan)?.label||r.mekan}${draft.surum>=2?" · "+elevationOf(r)+" cm kot":""}`;

  function commit(value:Level){
    invalidate();
    setHistory(old=>({draft:value,undo:[...old.undo.slice(-19),old.draft],redo:[]}));
  }
  function recall(reverse:boolean){
    invalidate();
    setHistory(old=>{
      const from=reverse?old.undo:old.redo;
      if(!from.length)return old;
      const value=from[from.length-1];
      return reverse?{draft:value,undo:from.slice(0,-1),redo:[...old.redo.slice(-19),old.draft]}:
        {draft:value,undo:[...old.undo.slice(-19),old.draft],redo:from.slice(0,-1)};
    });
  }
  async function localFile(file:File,max:number){
    if(!file.size||file.size>max)throw Error("Dosya boş veya boyut sınırını aşıyor.");
    return file.arrayBuffer();
  }
  async function loadStory(file:File){
    invalidate();const started=epoch.current;
    raw.current=null;setStory(null);setHistory(initial());setSelection("");setCell([0,0]);setKeyboardCell([0,0]);setNewElevation(0);setBusy(true);
    try{
      const data=await localFile(file,STORY_MAX), parsed=readLevelStory(data);
      if(started!==epoch.current)return;
      raw.current=data;setStory(parsed);setSite(parsed.sites[0].id);
      setStatus(parsed.sites.length+" öykü mekânı bulundu.");
    }catch(error){if(started===epoch.current)setStatus(error instanceof Error?error.message:"Öykü açılamadı.");}
    finally{if(started===epoch.current)setBusy(false);}
  }
  async function loadLevel(file:File){
    if(!story)return;
    invalidate();const started=epoch.current;
    setBusy(true);
    try{
      const parsed=readLevelDraft(await localFile(file,LEVEL_MAX),story);
      if(started!==epoch.current)return;
      commit(parsed);setSelection(parsed.baslangic);
      const start=parsed.odalar.find(r=>r.id===parsed.baslangic);
      if(start){setCell([start.x,start.y]);setKeyboardCell([start.x,start.y]);}
      setStatus("İncelenebilir mekân taslağı açıldı. Üretim yapılmadı.");
    }catch(error){if(started===epoch.current)setStatus(error instanceof Error?error.message:"Taslak açılamadı.");}
    finally{if(started===epoch.current)setBusy(false);}
  }
  function add(){
    if(!story||draft.odalar.length>=16||at(draft.odalar,...cell)||!story.sites.some(r=>r.id===site))return;
    if(draft.pencereler?.some(window=>{
      const room=draft.odalar.find(r=>r.id===window.oda);
      const [dx,dy]=WALLS[window.cephe];
      return room?.x===cell[0]-dx&&room?.y===cell[1]-dy;
    })){setStatus("Bu hücre dış pencereyi kapatır. Önce pencereyi kaldır.");return;}
    let n=1;
    while(draft.odalar.some(r=>r.id==="oda-"+n))n++;
    const room:Room={id:"oda-"+n,mekan:site,x:cell[0],y:cell[1],zemin:floor};
    const raised=draft.surum>=2||newElevation!==0;
    const all=[...draft.odalar,room];
    commit({...draft,surum:draft.surum>=3?draft.surum:raised?2:1,odalar:raised?all.map(r=>({...r,kot_cm:r===room?newElevation:elevationOf(r)})):all,
      baslangic:draft.baslangic||room.id});
    setSelection(room.id);
  }
  function roomEdit(value:Partial<Pick<Room,"mekan"|"zemin">>){
    if(picked)commit({...draft,odalar:draft.odalar.map(r=>r.id===picked.id?{...r,...value}:r)});
  }
  function setElevation(value:Elevation){
    if(!picked){setNewElevation(value);return;}
    if(elevationOf(picked)===value)return;
    commit({...draft,surum:draft.surum>=3?draft.surum:2,odalar:draft.odalar.map(r=>({...r,kot_cm:r.id===picked.id?value:elevationOf(r)}))});
  }
  function updateWindows(windows:readonly WindowDraft[]){
    commit({...draft,surum:draft.surum>=4?draft.surum:3,odalar:draft.odalar.map(r=>({...r,kot_cm:elevationOf(r)})),pencereler:windows});
  }
  function updateCeilings(ceilings:readonly CeilingDraft[]){
    commit({...draft,surum:draft.surum>=5?draft.surum:4,odalar:draft.odalar.map(r=>({...r,kot_cm:elevationOf(r)})),
      pencereler:draft.pencereler??[],tavanlar:ceilings});
  }
  function updateGates(gates:readonly SwingDraft[]){
    const keys=new Set(gates.map(gate=>doorKey(gate.a,gate.b)));
    commit({...draft,surum:draft.surum===6?6:5,odalar:draft.odalar.map(r=>({...r,kot_cm:elevationOf(r)})),
      pencereler:draft.pencereler??[],tavanlar:draft.tavanlar??[],kanatlar:gates,
      ...(draft.surum===6?{kilitler:draft.kilitler?.filter(item=>keys.has(doorKey(item.a,item.b)))??[]}: {})});
  }
  function updateLocks(locks:readonly InterlockDraft[]){
    commit({...draft,surum:6,odalar:draft.odalar.map(r=>({...r,kot_cm:elevationOf(r)})),
      pencereler:draft.pencereler??[],tavanlar:draft.tavanlar??[],kanatlar:draft.kanatlar??[],kilitler:locks});
  }
  function remove(){
    if(!picked)return;
    commit({...draft,odalar:draft.odalar.filter(r=>r.id!==picked.id),
      gecitler:draft.gecitler.filter(d=>d.a!==picked.id&&d.b!==picked.id),
      ...(draft.surum>=3?{pencereler:draft.pencereler?.filter(w=>w.oda!==picked.id)??[]}:{}),
      ...(draft.surum>=4?{tavanlar:draft.tavanlar?.filter(t=>t.oda!==picked.id)??[]}:{}),
      ...(draft.surum>=5?{kanatlar:draft.kanatlar?.filter(k=>k.a!==picked.id&&k.b!==picked.id)??[]}:{}),
      ...(draft.surum===6?{kilitler:draft.kilitler?.filter(k=>k.a!==picked.id&&k.b!==picked.id&&k.kumanda_oda!==picked.id)??[]}:{}),
      baslangic:draft.baslangic===picked.id?"":draft.baslangic,varis:draft.varis===picked.id?"":draft.varis});
    setCell([picked.x,picked.y]);setSelection("");
  }
  function door(other:Room,width:number|null){
    if(!picked||!nextTo(picked,other))return;
    const target=doorKey(picked.id,other.id);
    const keep=draft.gecitler.filter(d=>doorKey(d.a,d.b)!==target);
    if(width===null){
      commit({...draft,gecitler:keep,...(draft.surum>=5?{kanatlar:draft.kanatlar?.filter(k=>doorKey(k.a,k.b)!==target)??[]}: {}),
        ...(draft.surum===6?{kilitler:draft.kilitler?.filter(k=>doorKey(k.a,k.b)!==target)??[]}: {})});
      return;
    }
    const limit=riseBetween(picked,other)?RAMP_MAX_WIDTH:180;
    if(!Number.isInteger(width)||width<95||width>limit||keep.length>=24)return;
    commit({...draft,gecitler:[...keep,{a:picked.id,b:other.id,genislik_cm:width}]});
  }
  async function inspect(){
    if(!story||!raw.current)return;
    invalidate();const started=epoch.current;
    setBusy(true);
    try{
      const checked=await levelReceipt(draft,story,raw.current);
      if(started!==epoch.current)return;
      setReceipt(checked);setStatus("İki dosya izi hazır. İndirme üretim onayı değildir.");
    }catch(error){if(started===epoch.current)setStatus(error instanceof Error?error.message:"Mekân incelenemedi.");}
    finally{if(started===epoch.current)setBusy(false);}
  }
  function save(){
    if(!receipt)return;
    cleanup();url.current=URL.createObjectURL(new Blob([receipt.bytes],{type:"application/json"}));
    const a=document.createElement("a");
    a.href=url.current;a.download="oyku-mekani.json";a.click();
  }
  return <div className="aura-level">
    <p>Öykü JSON’unu seç, odaları hücrelere yerleştir ve komşu odalar arasına geçit aç. Her hücre 4 × 4 m.</p>
    <div className="aura-level-actions"><Choose title="Öykü mekânları dosyası seç" action={loadStory} disabled={busy}/>
      <Choose title="Mekân taslağı aç" action={loadLevel} disabled={!story||busy}/></div>
    {!story?<p role="status">{status||"Henüz öykü seçilmedi."}</p>:<>
      <h4>{story.title}</h4>
      <p>{draft.odalar.length}/16 oda · {draft.gecitler.length}/24 geçit · Erişilebilir oda: {reachable}</p>
      <div className="aura-level-work">
        <div className="aura-level-board">
          <div ref={board} className="aura-level-cells" role="group" aria-label="Oda yerleşimi">
            {coords.slice().reverse().flatMap(y=>coords.map(x=>{
              const room=at(draft.odalar,x,y);
              const active=room?room.id===picked?.id:!picked&&x===cell[0]&&y===cell[1];
              return <button type="button" key={x+":"+y} data-floor={room?.zemin} aria-pressed={active}
                data-level-cell={x+":"+y} tabIndex={x===keyboardCell[0]&&y===keyboardCell[1]?0:-1}
                aria-label={room?describe(room):`Sütun ${x}, satır ${y}, boş`}
                onFocus={()=>setKeyboardCell([x,y])}
                onKeyDown={event=>{
                  let [nextX,nextY]=[x,y];
                  if(event.key==="ArrowLeft")nextX--;
                  else if(event.key==="ArrowRight")nextX++;
                  else if(event.key==="ArrowUp")nextY++;
                  else if(event.key==="ArrowDown")nextY--;
                  else if(event.key==="Home")nextX=-4;
                  else if(event.key==="End")nextX=4;
                  else return;
                  event.preventDefault();
                  nextX=Math.max(-4,Math.min(4,nextX));nextY=Math.max(-4,Math.min(4,nextY));
                  board.current?.querySelector<HTMLButtonElement>(`[data-level-cell="${nextX}:${nextY}"]`)?.focus();
                }}
                onClick={()=>{setSelection(room?.id||"");setCell([x,y]);setKeyboardCell([x,y]);}}>
                {room?(room.id===draft.baslangic?"B":room.id===draft.varis?"V":"●"):"·"}
              </button>;
            }))}
          </div>
          <p>Başlangıç: B · Varış: V · Seçili hücre: ({cell[0]}, {cell[1]})</p>
        </div>
        <section className="aura-level-controls" aria-label="Oda ve geçit ayarları">
          <h5>{picked?describe(picked):"Yeni oda"}</h5>
          <label>Öykü mekânı <select aria-label="Öykü mekânı" value={picked?.mekan||site}
            onChange={event=>picked?roomEdit({mekan:event.target.value}):setSite(event.target.value)}>
            {story.sites.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
          </select></label>
          <label>Zemin <select aria-label="Zemin" value={picked?.zemin||floor}
            onChange={event=>picked?roomEdit({zemin:event.target.value as Floor}):setFloor(event.target.value as Floor)}>
            {Object.entries(FLOORS).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Oda kotu <select aria-label="Oda kotu" value={picked?elevationOf(picked):newElevation}
            onChange={event=>setElevation(Number(event.target.value) as Elevation)}>
            {ELEVATIONS.map(elevation=><option key={elevation} value={elevation}>{elevation} cm</option>)}
          </select></label>
          {!picked?<button type="button" className="astral-pill" onClick={add} disabled={draft.odalar.length>=16||!!at(draft.odalar,...cell)}>Bu hücreye oda ekle</button>:
          <>
            <div className="aura-level-actions">
              <button type="button" className="astral-pill" onClick={()=>commit({...draft,baslangic:picked.id})}>Başlangıç yap</button>
              <button type="button" className="astral-pill" onClick={()=>commit({...draft,varis:picked.id})}>Varış yap</button>
              <button type="button" className="astral-pill" onClick={remove}>Odayı kaldır</button>
            </div>
            <LocalStoryLevelWindows key={picked.id} room={picked} level={draft} update={updateWindows} status={setStatus} invalidate={invalidate}/>
            <LocalStoryLevelCeiling key={"tavan:"+picked.id} room={picked} level={draft} update={updateCeilings}/>
            <h5>Ortak duvarlar</h5>
            {draft.odalar.filter(r=>nextTo(picked,r)).map(other=>{
              const d=draft.gecitler.find(link=>doorKey(link.a,link.b)===doorKey(picked.id,other.id));
              const rise=riseBetween(picked,other);
              const maxWidth=rise?RAMP_MAX_WIDTH:180;
              const label=describe(other)+(rise===24?" · Rampa":rise?" · Geçersiz kot farkı":"");
              return <div key={other.id} className="aura-level-edge"><span>{label}</span>
                {d?<><label>Genişlik (cm)<input type="number" key={other.id+":"+d.genislik_cm} defaultValue={d.genislik_cm}
                  aria-label={other.id+" geçit genişliği"} min={95} max={maxWidth}
                  onInput={invalidate}
                  onBlur={event=>{
                    const next=event.currentTarget.valueAsNumber;
                    if(next===d.genislik_cm)return;
                    if(!Number.isInteger(next)||next<95||next>maxWidth){event.currentTarget.value=String(d.genislik_cm);setStatus("Genişliği 95–"+maxWidth+" cm arasında yaz.");return;}
                    door(other,next);
                  }}/></label>
                  <button type="button" className="astral-pill" aria-label={other.id+" geçidini kapat"} onClick={()=>door(other,null)}>Kapat</button>
                  <LocalStoryLevelGate level={draft} door={d} a={picked} b={other} update={updateGates} updateLocks={updateLocks}/></>:
                  <button type="button" className="astral-pill" disabled={draft.gecitler.length>=24} aria-label={other.id+" geçidini aç"} onClick={()=>door(other,115)}>Geçit aç</button>}
              </div>;
            })}
            {draft.surum>=2&&<p>Komşu odalar arasındaki 24 cm fark için 95–120 cm geçit aç. Alt odadan tek rampa yükselebilir.</p>}
            {!draft.odalar.some(r=>nextTo(picked,r))&&<p>Geçit açmak için bitişik hücrede bir oda olmalı.</p>}
          </>}
        </section>
      </div>
      <p>Örnek rota: {route.length>1?route.map(id=>{
        const room=draft.odalar.find(r=>r.id===id);
        return room&&draft.surum>=2?id+" ("+elevationOf(room)+" cm)":id;
      }).join(" → "):"Bağlı rota henüz yok."}</p>
      {(draft.kilitler?.length??0)>0&&<p>Kumanda sırası: {interactionOrder(draft)?.map(item=>item.kumanda_oda).join(" → ")??"Kapalı kilit zinciri"}</p>}
      <div className="aura-level-actions">
        <button type="button" className="astral-pill" disabled={!history.undo.length} onClick={()=>recall(true)}>Geri al</button>
        <button type="button" className="astral-pill" disabled={!history.redo.length} onClick={()=>recall(false)}>Yinele</button>
        <button type="button" className="astral-pill" disabled={busy} onClick={()=>void inspect()}>Mekân planını incele</button>
        <button type="button" className="astral-pill" disabled={!receipt} onClick={save}>İncelenen mekânı indir</button>
      </div>
      <p role="status">{busy?"Yerel dosya inceleniyor…":status}</p>
      {receipt&&<dl className="aura-level-digests"><dt>Öykü izi (SHA-256)</dt><dd data-level="story">{receipt.storySha}</dd>
        <dt>Mekân izi (SHA-256)</dt><dd data-level="plan">{receipt.levelSha}</dd></dl>}
      {receipt&&<LocalStoryLevelDressing key={receipt.levelSha} level={draft} levelSha={receipt.levelSha}/> }
      <p>Bu bir yerleşim çizimi. 3B model, çarpışma ve yürüyüş ayrı yerel üretim adımında doğrulanır.</p>
    </>}
  </div>;
}

function Choose({title,action,disabled}:{title:string;action:(file:File)=>void|Promise<void>;disabled:boolean}){
  const input=useRef<HTMLInputElement>(null);
  return <>
    <button type="button" className="astral-pill" disabled={disabled} onClick={()=>input.current?.click()}>{title}</button>
    <input type="file" accept=".json,application/json" hidden ref={input} aria-label={title} onChange={event=>{
      const first=event.currentTarget.files?.[0];event.currentTarget.value="";if(first)void action(first);
    }}/>
  </>;
}
