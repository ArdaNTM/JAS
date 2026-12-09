import { useEffect, useId, useRef, useState } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import {
  LEDGER_ANGLE, LEDGER_DECOR_FILE, LEDGER_FINISHES, LEDGER_MAX_SLOTS, LEDGER_ROUTE_BYTES,
  exportLedgerDecor, inspectLedgerRoute, validLedgerRouteStamp, type LedgerBasis, type LedgerChoice,
  type LedgerFinish, type LedgerReceipt,
} from "../spatial/storyProjectLedgerDecor";

function LedgerSketch({choice}:{choice:LedgerChoice}) {
  const value=Number(choice.angle);
  const angle=value>=LEDGER_ANGLE.min&&value<=LEDGER_ANGLE.max?value:35;
  const radians=angle*Math.PI/180;
  const offsetX=102*Math.cos(radians), offsetY=42*Math.sin(radians);
  const surface=LEDGER_FINISHES[choice.finish];
  return <figure className="story-passage-sketch">
    <svg viewBox="0 0 206 95" role="img" aria-label={`Kapak çizimi: ${surface.label}, ${angle} derece`}>
      <path d="M37 68 150 68 183 51 72 51Z" fill="Canvas" stroke="currentColor" />
      <path d="M37 68v5l113 1 33-17v-6" fill="none" stroke="currentColor" />
      <path d={`M37 68 72 51 ${72+offsetX} ${51-offsetY} ${37+offsetX} ${68-offsetY}Z`}
        fill={surface.ink} fillOpacity=".6" stroke="currentColor"/>
      <path d="M37 68 72 51" stroke="currentColor" strokeWidth="2"/>
    </svg>
    <figcaption>Taslak çizimi; Blender malzemesini veya Godot yerleşimini doğrulamaz.</figcaption>
  </figure>;
}

export default function LocalStoryLedgerDecor({proof,workspaceSha}:Readonly<{proof:CheckedStoryProject;workspaceSha:string}>) {
  const revision=useRef(0), reviewed=useRef<HTMLElement>(null), field=useId();
  const [file,setFile]=useState<File|null>(null), [known,setKnown]=useState("");
  const [basis,setBasis]=useState<LedgerBasis|null>(null);
  const [choices,setChoices]=useState<LedgerChoice[]>([]);
  const [permit,setPermit]=useState(false), [busy,setBusy]=useState(false);
  const [error,setError]=useState(""), [result,setResult]=useState<LedgerReceipt|null>(null);
  useEffect(()=>()=>{revision.current++;},[]);
  useEffect(()=>{
    // This component is keyed by the exact workspace. On review, focus does
    // not inherit from a previously open route or silently accept anything.
    if(result) reviewed.current?.focus({preventScroll:true});
  },[result]);
  function invalidate(clearBasis=false) {
    revision.current++;
    setBusy(false);setError("");setPermit(false);setResult(null);
    if(clearBasis){setBasis(null);setChoices([]);}
  }
  async function checkRoute() {
    if(!file||file.size<1||file.size>LEDGER_ROUTE_BYTES) {
      setError("Sınır içinde bir yerel rota dosyası seç.");return;
    }
    const current=++revision.current;
    setBasis(null);setChoices([]);setResult(null);setPermit(false);setBusy(true);setError("");
    try {
      const bytes=await file.arrayBuffer();
      if(bytes.byteLength!==file.size)throw Error("Rota okunurken dosya boyutu değişti.");
      const ready=await inspectLedgerRoute(bytes,proof,workspaceSha,known);
      if(current===revision.current)setBasis(ready);
    } catch (reason) {
      if(current===revision.current)setError(reason instanceof Error?reason.message:"Yerel rota okunamadı.");
    } finally {if(current===revision.current)setBusy(false);}
  }
  function toggle(key:string,checked:boolean) {
    invalidate();
    setChoices(old=>checked ? (old.length<LEDGER_MAX_SLOTS?[...old,{key,angle:"55",finish:"ceviz"}]:old)
      : old.filter(item=>item.key!==key));
  }
  function revise(key:string,change:Partial<Pick<LedgerChoice,"angle"|"finish">>) {
    invalidate();
    setChoices(old=>old.map(item=>item.key===key?{...item,...change}:item));
  }
  async function reviewDecor() {
    if(!basis||!permit||!choices.length)return;
    const current=++revision.current;
    setResult(null);setBusy(true);setError("");
    try {
      const ready=await exportLedgerDecor(basis,choices);
      if(current===revision.current)setResult(ready);
    } catch (reason) {
      if(current===revision.current)setError(reason instanceof Error?reason.message:"Defter dosyası hazırlanamadı.");
    } finally {if(current===revision.current)setBusy(false);}
  }
  function download() {
    if(!result||!permit)return;
    const target=URL.createObjectURL(new Blob([result.bytes],{type:"application/json"}));
    const link=document.createElement("a");
    link.href=target;link.download=LEDGER_DECOR_FILE;link.click();
    setTimeout(()=>URL.revokeObjectURL(target),1000);
  }
  return <section className="story-passage-editor" aria-label="Yerel defter dekoru">
    <h6>Açılır defter dekoru</h6>
    <p>Bu teslim için daha önce incelediğin gözlem rotasını seç. Yalnız rotadaki hazır defterleri düzenleyebilirsin; yeni gözlem veya oyun izni eklenmez.</p>
    <label className="aura-stage-field">Yerel onaylı gözlem rotası
      <input type="file" accept=".json,application/json" onChange={event=>{
        invalidate(true);setFile(event.currentTarget.files?.[0]??null);
      }} />
    </label>
    <label className="aura-stage-field">Saklanan rota dosyası izi
      <input value={known} type="text" maxLength={70} autoComplete="off" spellCheck={false} aria-describedby={field}
        onChange={event=>{invalidate(true);setKnown(event.currentTarget.value);}} />
      <small id={field}>Rota incelemesindeki 64 karakterlik SHA-256 izini yapıştır.</small>
    </label>
    <button className="astral-pill" type="button" disabled={busy||!file||!validLedgerRouteStamp(known)}
      onClick={()=>void checkRoute()}>Rota dosyasını doğrula</button>
    {basis&&<section aria-label="Doğrulanan defter gözlemleri">
      <p role="status">{basis.slots.length?`Rota izi eşleşti. ${basis.slots.length} mevcut defter bulunuyor.`
        :"Rota izi eşleşti; seçilebilecek defter yok."}</p>
      {basis.slots.map(slot=>{
        const choice=choices.find(row=>row.key===slot.key);
        const title=`${slot.paket}. paket · ${slot.place} · ${slot.gozlem}. gözlem · ${slot.name}`;
        return <fieldset key={slot.key} className="story-passage-end">
          <legend>{title}</legend>
          <label><input type="checkbox" checked={Boolean(choice)} disabled={!choice&&choices.length>=LEDGER_MAX_SLOTS}
            onChange={event=>toggle(slot.key,event.currentTarget.checked)} /> Bu defteri seç</label>
          <p>Onaylı yerleşim: {slot.x} cm yatay, {slot.depth} cm derinlik. Yerleşim değiştirilmez.</p>
          {choice&&<>
            <label className="aura-stage-field">Kapak açısı (derece)
              <input type="number" min={LEDGER_ANGLE.min} max={LEDGER_ANGLE.max} step={1} value={choice.angle}
                onChange={event=>revise(slot.key,{angle:event.currentTarget.value})} />
            </label>
            <label className="aura-stage-field">Kaplama
              <select value={choice.finish} onChange={event=>{
                const next=event.currentTarget.value;
                if(Object.hasOwn(LEDGER_FINISHES,next))revise(slot.key,{finish:next as LedgerFinish});
              }}>{Object.entries(LEDGER_FINISHES).map(([key,option])=><option key={key} value={key}>{option.label}</option>)}</select>
            </label>
            <LedgerSketch choice={choice}/>
          </>}
        </fieldset>;
      })}
      <p>{choices.length} / {LEDGER_MAX_SLOTS} seçili. Dosyadaki sıra seçim sırandır.</p>
      {choices.length>0&&<label className="story-passage-permit">
        <input type="checkbox" checked={permit} onChange={event=>{invalidate();setPermit(event.currentTarget.checked);}} />
        Seçili defterleri bu kesin rota için ayrı dekor taslağına ekle
      </label>}
      <button className="astral-pill" type="button" disabled={!choices.length||!permit||busy}
        onClick={()=>void reviewDecor()}>Defterleri incele</button>
    </section>}
    {error&&<p role="alert">{error}</p>}
    {result&&<section ref={reviewed} tabIndex={-1} aria-label="İncelenen defter dekoru" className="story-passage-receipt">
      <p>Bu dosya Blender veya Godot çalıştırmaz. Üretmek için yerel araçta rota onayı ve dekor izi ayrı girilir.</p>
      <ol>{result.rows.map(({slot,angle,finish})=><li key={slot.key}>
        {slot.paket}. paket · {slot.name} · {angle}° · {LEDGER_FINISHES[finish].label}</li>)}</ol>
      <dl className="aura-stage-receipt">
        <dt>Değişmeyen Godot teslim izi</dt><dd><code>{basis?.workspace}</code></dd>
        <dt>Değişmeyen rota izi</dt><dd><code>{basis?.sha}</code></dd>
        <dt>Yerel dekor inceleme izi</dt><dd><code data-ledger-decor-digest>{result.sha}</code></dd>
      </dl>
      <p><code>--defter-dekoru {LEDGER_DECOR_FILE}</code> kullan. Yeni yerel kopya için ayrıca <code>--dekor-onayi {result.sha}</code> gerekir.</p>
      <button className="astral-pill" type="button" onClick={download}>Defter taslağını indir</button>
    </section>}
  </section>;
}
