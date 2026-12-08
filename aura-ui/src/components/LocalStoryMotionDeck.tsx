import { useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { inspectMotionDeck, verifyMotionFrame, type MotionDeck } from "../spatial/localStoryMotionDeck";

const clock = new Intl.NumberFormat("tr",{minimumFractionDigits:2,maximumFractionDigits:2});
const time = (tick: number) => clock.format((tick-1)/24)+" sn";

export default function LocalStoryMotionDeck({blocked=false}: {blocked?: boolean}) {
  const visible = useContext(DrawerImageVisibility);
  const [open,setOpen]=useState(false);
  const usable=visible&&!blocked;
  useEffect(()=>{ if(!usable) setOpen(false); },[usable]);
  return <section className="astral-card" aria-label="Hareketin 3B kareleri">
    <h3>Hareketin 3B kareleri</h3>
    <p>Blender'da üretilen gerçek GLB pozlarını aynı kamera açısından karşılaştır. Bu alan modeli açmaz veya Blender'ı çalıştırmaz.</p>
    <button className="astral-pill" type="button" disabled={!usable} aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"Kare incelemesini kapat":"Kare incelemesini aç"}
    </button>
    {usable&&open&&<Deck />}
  </section>;
}

function Deck() {
  const [bundle,setBundle]=useState<File|null>(null);
  const [index,setIndex]=useState<File|null>(null);
  const [deck,setDeck]=useState<MotionDeck|null>(null);
  const [urls,setUrls]=useState<string[]>([]);
  const [position,setPosition]=useState(0);
  const [comparison,setComparison]=useState(false);
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const sequence=useRef(0), resources=useRef<string[]>([]);
  function release() { for(const src of resources.current) URL.revokeObjectURL(src); resources.current=[]; }
  function clearImages() {
    ++sequence.current;
    release(); setUrls([]); setPosition(0); setComparison(false); setBusy(false);
  }
  useEffect(()=>()=>{ ++sequence.current; release(); },[]);
  useEffect(()=>{
    if(!bundle||!index) return;
    if(bundle.size>64000||index.size>8192) {setStatus("Bildirimin boyut sınırı aşıldı."); return;}
    const task=++sequence.current;
    setBusy(true);
    void Promise.all([index.arrayBuffer(),bundle.arrayBuffer()]).then(async([deckBytes,bundleBytes])=>{
      const verified=await inspectMotionDeck(deckBytes,bundleBytes);
      if(task===sequence.current) {setDeck(verified); setStatus("İnceleme kaydı öyküyle eşleşti. PNG karelerini seç.");}
    }).catch((reason: unknown)=>{
      if(task===sequence.current) setStatus(reason instanceof Error?reason.message:"Kare kaydı okunamadı.");
    }).finally(()=>{ if(task===sequence.current) setBusy(false); });
    return ()=>{ ++sequence.current; };
  },[bundle,index]);

  async function images(selection: File[]) {
    if(!deck) return;
    clearImages(); setStatus("");
    const task=sequence.current;
    setBusy(true);
    try {
      if(selection.length!==deck.frames.length || new Set(selection.map(file=>file.name)).size!==selection.length)
        throw Error("İnceleme kaydındaki bütün PNG karelerini bir kez seç.");
      const byName=new Map(selection.map(file=>[file.name,file]));
      const verified=[];
      for(const frame of deck.frames) {
        const file=byName.get(frame.file);
        if(!file||file.size!==frame.bytes) throw Error("Eksik veya yanlış boyutta bir PNG karesi var.");
        const data=await file.arrayBuffer();
        await verifyMotionFrame(frame,data);
        if(task!==sequence.current) return;
        verified.push(data);
      }
      resources.current=verified.map(data=>URL.createObjectURL(new Blob([data],{type:"image/png"})));
      setUrls(resources.current); setStatus(verified.length+" kare dosya iziyle doğrulandı.");
    } catch (reason) {
      if(task===sequence.current) setStatus(reason instanceof Error?reason.message:"Kare dosyaları okunamadı.");
    } finally { if(task===sequence.current) setBusy(false); }
  }
  const picked=deck?.frames[position];
  return <div>
    <p>Önce ürettiğin öykünün <code>manifest.json</code> ve <code>hareket-kareleri.json</code> dosyalarını, ardından aynı inceleme klasöründeki PNG karelerini seç.</p>
    <p>Dosyalar ve açılan kareler yalnız bu panelde kalır. Dosya izleri tutarlılığı gösterir; kaydın imzası değildir.</p>
    <LocalFiles name="Öykü paketi bildirimi seç" hint={bundle?.name} accept=".json,application/json" onPick={files=>{
      clearImages(); setDeck(null); setStatus(""); setBundle(files[0]??null);
    }} />
    <LocalFiles name="Hareket kareleri bildirimi seç" hint={index?.name} accept=".json,application/json" onPick={files=>{
      clearImages(); setDeck(null); setStatus(""); setIndex(files[0]??null);
    }} />
    {deck&&<LocalFiles name="PNG karelerini seç" accept=".png,image/png" multiple onPick={files=>void images(files)} />}
    <p role="status">{busy?"Dosyalar yerelde doğrulanıyor…":status}</p>
    {deck&&picked&&urls.length===deck.frames.length&&<>
      <h4>{deck.name} · {deck.clip}</h4>
      <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
        <button className="astral-pill" type="button" disabled={position===0} onClick={()=>setPosition(position-1)}>Önceki kare</button>
        <button className="astral-pill" type="button" disabled={position===urls.length-1} onClick={()=>setPosition(position+1)}>Sonraki kare</button>
        <button className="astral-pill" type="button" aria-pressed={comparison} onClick={()=>setComparison(!comparison)}>İlk kareyle karşılaştır</button>
      </div>
      <p><label>Ana kare <input type="range" min={0} max={urls.length-1} value={position}
        aria-valuetext={picked.tick+". kare, "+time(picked.tick)} onChange={event=>setPosition(Number(event.currentTarget.value))} /></label></p>
      <div style={{display:"grid",gridTemplateColumns:comparison?"repeat(2,minmax(0,1fr))":"minmax(0,1fr)",gap:8}}>
        {comparison&&<figure style={{margin:0}}><img src={urls[0]} alt={deck.name+" · İlk poz"} width={400} height={460}
          style={{width:"100%",height:"auto",borderRadius:8}} /><figcaption>İlk kare · {time(1)}</figcaption></figure>}
        <figure style={{margin:0}}><img src={urls[position]} alt={deck.name+" · "+picked.tick+". ana kare"} width={400} height={460}
          style={{width:"100%",height:"auto",borderRadius:8,maxWidth:400}} /><figcaption>{picked.tick}. kare · {time(picked.tick)}</figcaption></figure>
      </div>
      <small>Yalnız ana kareler gösterilir; aradaki animasyon Godot'ta oynatılabilir.</small>
    </>}
  </div>;
}


function LocalFiles({name, hint, accept, onPick, multiple=false}: {
  name: string; hint?: string; accept: string; onPick: (files: File[]) => void; multiple?: boolean;
}) {
  const input=useRef<HTMLInputElement>(null);
  return <p>
    <button className="astral-pill" type="button" onClick={()=>input.current?.click()}>{name}</button>
    <input ref={input} type="file" aria-label={name} hidden accept={accept} multiple={multiple} onChange={event=>{
      const selected=Array.from(event.currentTarget.files??[]); event.currentTarget.value="";
      if(selected.length) onPick(selected);
    }} /> {hint&&<small>{hint}</small>}
  </p>;
}
