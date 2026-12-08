import { useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import {
  FINISHES, FIGURES, STITCHES, PLAN_LIMIT, STORY_LIMIT, contrast, decodeCostumePlan, makeCostumeReceipt,
  readCostumeStory, seed, type Costume, type CostumeActor, type CostumeStory,
} from "../spatial/storyCostumeDraft";
import "./localStoryCostumeAuthoring.css";

const coatPath="M51 34 31 44 14 92l19 11 14-29-4 62h68l-3-62 14 29 19-11-17-48-20-10-10 13H63z";
const apronPath="M65 36h22l7 10 5 41 16 54H37l16-54 5-41z";
const capePath="M59 34q15 9 32 0c16 10 34 27 47 62l-27 19-13-15-5 41H62l-7-41-13 15L15 96c14-35 33-52 44-62z";
const paths={"saha-ceketi":coatPath,"atolye-onlugu":apronPath,"gozlem-pelerini":capePath} as const;
const fileError=(reason: unknown)=>reason instanceof Error?reason.message:"Dosya açılamadı.";

export default function LocalStoryCostumeAuthoring({blocked=false}:{blocked?:boolean}) {
  const drawer=useContext(DrawerImageVisibility), feasible=drawer&&!blocked;
  const [opened,setOpen]=useState(false);
  useEffect(()=>{ if(!feasible) setOpen(false); },[feasible]);
  return <section className="astral-card" aria-label="Öykü kıyafet atölyesi">
    <h3>Öykü kıyafet atölyesi</h3>
    <p>Her karaktere farklı kıyafet kesimi, kumaş, renk ve dikiş ver. İncelenen plan Blender'da ayrı onayla üretilir.</p>
    <button className="astral-pill" type="button" onClick={()=>setOpen(!opened)} disabled={!feasible} aria-expanded={opened}>
      {opened?"Kıyafet atölyesini kapat":"Kıyafet atölyesini aç"}
    </button>
    {feasible&&opened&&<CostumeStudio />}
  </section>;
}

type Editing = {items: readonly Costume[]; back: readonly (readonly Costume[])[]; forward: readonly (readonly Costume[])[]};
const fresh=():Editing=>({items:[],back:[],forward:[]});
function CostumeStudio() {
  const [story,setStory]=useState<CostumeStory|null>(null);
  const bytes=useRef<ArrayBuffer|null>(null), request=useRef(0), revision=useRef(0), objectURL=useRef<string|null>(null);
  const [editing,setEditing]=useState<Editing>(fresh);
  const [chosen,setChosen]=useState("");
  const [guess,setGuess]=useState("");
  const [busy,setBusy]=useState<""|"source"|"import"|"review">("");
  const [receipt,setReceipt]=useState<Awaited<ReturnType<typeof makeCostumeReceipt>>|null>(null);
  const [sourceName,setSourceName]=useState("");
  const [resetAsk,setResetAsk]=useState(false);
  const person=story?.cast.find(row=>row.id===chosen);
  const selected=editing.items.find(row=>row.karakter===chosen);
  const map=new Map(editing.items.map(row=>[row.karakter,row]));
  function revokeObject() { if(objectURL.current) URL.revokeObjectURL(objectURL.current); objectURL.current=null; }
  function invalidate() {
    revision.current++;
    revokeObject();setReceipt(null);setBusy("");setGuess("");
  }
  useEffect(()=>()=>{request.current++;revision.current++;revokeObject();},[]);
  function commit(items:readonly Costume[]) {
    invalidate();
    setEditing(prev=>({items,back:[...prev.back.slice(-19),prev.items],forward:[]}));
  }
  function step(direction:"back"|"forward") {
    if(!editing[direction].length) return;
    invalidate();
    setEditing(prev=>{
      const keys=prev[direction];
      if(!keys.length) return prev;
      const items=keys[keys.length-1];
      return direction==="back"?
        {items,back:keys.slice(0,-1),forward:[...prev.forward.slice(-19),prev.items]}:
        {items,forward:keys.slice(0,-1),back:[...prev.back.slice(-19),prev.items]};
    });
  }
  function modify(update:Partial<Costume>) {
    if(!selected) return;
    commit(editing.items.map(value=>value.karakter===selected.karakter?{...value,...update}:value));
  }
  async function openStory(file:File) {
    invalidate();
    const id=++request.current;
    setBusy("source");bytes.current=null;setStory(null);setEditing(fresh);setChosen("");setSourceName("");setResetAsk(false);
    try {
      if(!file.size||file.size>STORY_LIMIT) throw Error("Öykü dosyası boş veya 32 KiB sınırını aşıyor.");
      const data=await file.arrayBuffer(), summary=readCostumeStory(data);
      if(id===request.current) {
        bytes.current=data;setStory(summary);setChosen(summary.cast[0].id);setSourceName(file.name);
        setGuess(summary.cast.length+" karakter düzenlemeye hazır.");
      }
    } catch (reason) { if(id===request.current) setGuess(fileError(reason)); }
    finally { if(id===request.current) setBusy(""); }
  }
  async function importPlan(file:File) {
    if(!story) return;
    invalidate();const mark=revision.current,id=++request.current;
    setBusy("import");
    try {
      if(!file.size||file.size>PLAN_LIMIT) throw Error("Kıyafet planı boş veya 12 KiB sınırını aşıyor.");
      const items=decodeCostumePlan(await file.arrayBuffer(),story);
      if(id===request.current&&mark===revision.current) {
        commit(items);setGuess("Kıyafet taslağı açıldı. İndirmeden önce tekrar incele.");
      }
    } catch(reason) { if(id===request.current&&mark===revision.current) setGuess(fileError(reason)); }
    finally { if(id===request.current&&mark===revision.current) setBusy(""); }
  }
  async function inspect() {
    if(!story||!bytes.current) return;
    invalidate();const mark=revision.current,id=++request.current;
    setBusy("review");
    try {
      const result=await makeCostumeReceipt(editing.items,story,bytes.current);
      if(id===request.current&&mark===revision.current) {
        setReceipt(result);
        setGuess("İki dosya izi hazır. İndirme, Blender üretimi için onay değildir.");
      }
    } catch(reason) { if(id===request.current&&mark===revision.current) setGuess(fileError(reason)); }
    finally { if(id===request.current&&mark===revision.current) setBusy(""); }
  }
  function save() {
    if(!receipt) return;
    revokeObject();objectURL.current=URL.createObjectURL(new Blob([receipt.bytes],{type:"application/json"}));
    const a=document.createElement("a");a.href=objectURL.current;a.download="oyku-kiyafetleri.json";a.click();
  }
  const contrastLow=selected&&selected.desen!=="yalin"&&contrast(selected.ana_renk,selected.ayrinti_rengi)<72;
  return <div className="aura-costume">
    <p>Önce üreteceğin öykünün JSON dosyasını aç. Değiştirmediğin karakterler eski biçiminde kalır.</p>
    <div className="aura-costume-actions">
      <Pick caption="Öykü dosyası seç" action={openStory} disabled={busy==="source"} />
      <Pick caption="Kıyafet taslağı aç" action={importPlan} disabled={!story||!!busy} />
      {sourceName&&<small>{sourceName}</small>}
    </div>
    {!story&&<p role="status">{busy==="source"?"Öykü okunuyor…":guess||"Henüz öykü seçilmedi."}</p>}
    {story&&<>
      <h4>{story.title}</h4>
      <p>{editing.items.length}/{story.cast.length} karakter düzenlendi · Dosyalar cihazında kalır.</p>
      <div className="aura-costume-workarea">
        <nav className="aura-costume-cast" aria-label="Öykü karakterleri">
          {story.cast.map(actor=><button type="button" key={actor.id} className="aura-costume-person" aria-pressed={actor.id===chosen}
            onClick={()=>setChosen(actor.id)}>
            <span className="aura-costume-chip" style={{backgroundColor:map.get(actor.id)?.ana_renk||actor.outer}} aria-hidden="true" />
            <span>{actor.name}<small>{map.has(actor.id)?"Düzenlendi":actor.location}</small></span>
          </button>)}
        </nav>
        {person&&<section aria-label="Seçilen karakterin kıyafeti" className="aura-costume-detail">
          <h5>{person.name}</h5><p>{person.role} · {person.location}</p>
          <div className="aura-costume-visual"><Figure spec={selected||seed(person)} original={!selected} /></div>
          {!selected?<button type="button" className="astral-pill" onClick={()=>commit([...editing.items,seed(person)])}>Bu kıyafeti düzenle</button>:
            <>
              <div className="aura-costume-fields">
                <label>Kıyafet kesimi <select aria-label="Kıyafet kesimi" value={selected.kiyafet} onChange={event=>modify({kiyafet:event.target.value as Costume["kiyafet"]})}>
                  {Object.entries(FIGURES).map(([id,item])=><option key={id} value={id}>{item.title}</option>)}
                </select></label>
                <label>Kumaş <select aria-label="Kumaş" value={selected.kumas} onChange={event=>modify({kumas:event.target.value as Costume["kumas"]})}>
                  {Object.entries(FINISHES).map(([id,name])=><option key={id} value={id}>{name}</option>)}
                </select></label>
                <label>Dikiş <select aria-label="Dikiş" value={selected.desen} onChange={event=>modify({desen:event.target.value as Costume["desen"]})}>
                  {Object.entries(STITCHES).map(([id,name])=><option key={id} value={id}>{name}</option>)}
                </select></label>
                <Colors value={selected} set={modify} />
              </div>
              {contrastLow&&<p role="note">Bu iki renk dikişi ayırt etmek için birbirine çok yakın.</p>}
              <button type="button" className="astral-pill" onClick={()=>commit(editing.items.filter(row=>row.karakter!==person.id))}>
                Bu karakteri varsayılana döndür
              </button>
            </>}
        </section>}
      </div>
      <div className="aura-costume-review">
        <h5>Üretim dosyasını incele</h5>
        {!!editing.items.length&&<ul>
          {story.cast.flatMap(actor=>map.has(actor.id)?[<Brief key={actor.id} actor={actor} value={map.get(actor.id)!}/>]:[])}
        </ul>}
        <div className="aura-costume-actions">
          <button type="button" className="astral-pill" disabled={!editing.back.length} onClick={()=>step("back")}>Geri al</button>
          <button type="button" className="astral-pill" disabled={!editing.forward.length} onClick={()=>step("forward")}>Yinele</button>
          <button type="button" className="astral-pill" disabled={!editing.items.length||!!busy} onClick={()=>void inspect()}>Kıyafet planını incele</button>
          <button type="button" className="astral-pill" disabled={!receipt} onClick={save}>İncelenen kıyafet planını indir</button>
          {!!editing.items.length&&<button type="button" className="astral-pill" onClick={()=>setResetAsk(!resetAsk)}>Düzenlemeleri temizle</button>}
        </div>
        {resetAsk&&<p role="group" aria-label="Taslağı temizleme onayı">Bütün kıyafet değişiklikleri taslaktan kaldırılacak.{" "}
          <button className="astral-pill" type="button" onClick={()=>{commit([]);setResetAsk(false);}}>Taslağı temizle</button>{" "}
          <button className="astral-pill" type="button" onClick={()=>setResetAsk(false)}>Vazgeç</button>
        </p>}
        <p role="status">{busy?"Yerel dosya inceleniyor…":guess}</p>
        {receipt&&<dl className="aura-costume-digests">
          <dt>Öykü izi (SHA-256)</dt><dd data-aura-receipt="story">{receipt.storySha}</dd>
          <dt>Kıyafet izi (SHA-256)</dt><dd data-aura-receipt="costume">{receipt.planSha}</dd>
        </dl>}
      </div>
    </>}
  </div>;
}

function Pick({caption,action,disabled}:{caption:string;action:(file:File)=>void|Promise<void>;disabled:boolean}) {
  const input=useRef<HTMLInputElement>(null);
  return <>
    <button type="button" className="astral-pill" disabled={disabled} onClick={()=>input.current?.click()}>{caption}</button>
    <input type="file" accept=".json,application/json" hidden ref={input} aria-label={caption} onChange={event=>{
      const file=event.target.files?.[0];event.target.value="";if(file) void action(file);
    }} />
  </>;
}

function Colors({value,set}:{value:Costume;set:(patch:Partial<Costume>)=>void}) {
  return <div className="aura-costume-colors">
    <label>Ana renk <input type="color" aria-label="Ana renk" value={value.ana_renk} onChange={event=>set({ana_renk:event.target.value.toUpperCase()})}/>
      <code>{value.ana_renk}</code></label>
    <label>Ayrıntı rengi <input type="color" aria-label="Ayrıntı rengi" value={value.ayrinti_rengi} onChange={event=>set({ayrinti_rengi:event.target.value.toUpperCase()})}/>
      <code>{value.ayrinti_rengi}</code></label>
  </div>;
}

function Figure({spec,original}:{spec:Costume;original:boolean}) {
  return <figure>
    <svg viewBox="0 0 154 164" role="img" aria-label={FIGURES[spec.kiyafet].title+" kesim ve renk şeması"}>
      <path d="M66 21q0-12 11-12t11 12v13l14 7 11 30H41l11-30 14-7z" fill="#809397" opacity=".50" />
      <path d={paths[spec.kiyafet]} fill={spec.ana_renk} stroke={spec.ayrinti_rengi} strokeWidth="2" />
      {spec.kiyafet==="saha-ceketi"&&<path d="M77 46v84M48 91h16m26 0h16" fill="none" stroke={spec.ayrinti_rengi} strokeWidth="3" />}
      {spec.kiyafet==="atolye-onlugu"&&<path d="M62 47v18m32-18v18M52 96h50v18H52z" fill="none" stroke={spec.ayrinti_rengi} strokeWidth="3" />}
      {spec.kiyafet==="gozlem-pelerini"&&<path d="M71 52h12m-39 49 12-10m54 10-12-10" fill="none" stroke={spec.ayrinti_rengi} strokeWidth="3" />}
      {spec.desen==="baklava"&&<path d="m77 73 12 9-12 9-12-9z" fill="none" stroke={spec.ayrinti_rengi} strokeWidth="3" />}
      {spec.desen==="cift-dikis"&&<path d="M65 76h24m-24 8h24" stroke={spec.ayrinti_rengi} strokeWidth="3" />}
      <path d="M48 146h20v7H43zm38 0h20l5 7H86z" fill={spec.ayrinti_rengi} opacity=".83" />
    </svg>
    <figcaption>{FIGURES[spec.kiyafet].title} · {FIGURES[spec.kiyafet].shoes}
      <small>{original?"Varsayılan kesim şeması":"Renk ve dikiş şeması; 3B çıktı değil."}</small>
    </figcaption>
  </figure>;
}

function Brief({actor,value}:{actor:CostumeActor;value:Costume}) {
  return <li><strong>{actor.name}</strong> · {FIGURES[value.kiyafet].title} · {FINISHES[value.kumas]} · {STITCHES[value.desen]} ·
    <code> {value.ana_renk} / {value.ayrinti_rengi}</code></li>;
}
