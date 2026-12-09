import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import { DIAMOND_CORRECTION_BYTES,readDiamondCorrection,type DiamondCorrection } from "../spatial/storyRoleDiamondCorrection";
import { OBSERVATION_STYLES,type BranchDraft,type ObservationRoom,type ProjectRouteDraft } from "../spatial/storyProjectPassage";
import { PriorCluePoint } from "./LocalStoryClueCorrection";

export default function LocalStoryDiamondCorrection({proof,workspaceSha,children}:{
  proof:CheckedStoryProject;workspaceSha:string;children:(note:DiamondCorrection)=>ReactNode;
}) {
  const [file,setFile]=useState<File|null>(null);
  const [hint,setHint]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [note,setNote]=useState<DiamondCorrection|null>(null);
  const version=useRef(0);
  const header=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{header.current?.focus();return ()=>{version.current++;};},[]);

  function invalidate() {
    version.current++;setNote(null);setBusy(false);setMessage("");
  }
  async function load() {
    if(!file||busy)return;
    invalidate();
    const ticket=version.current;
    setBusy(true);
    try {
      if(file.size<1||file.size>DIAMOND_CORRECTION_BYTES)throw Error("Ayrım notu boş veya 32 KiB sınırının dışında.");
      const bytes=await file.arrayBuffer();
      if(ticket!==version.current)return;
      if(file.size!==bytes.byteLength)throw Error("Dosya boyutu açılırken değişti.");
      const result=await readDiamondCorrection(bytes,hint.trim(),proof,workspaceSha);
      if(ticket===version.current)setNote(result);
    } catch (reason) {
      if(ticket===version.current)setMessage(reason instanceof Error?reason.message:"Ayrım düzeltme notu okunamadı.");
    } finally { if(ticket===version.current)setBusy(false); }
  }
  return <section className="story-passage-editor" aria-label="Önceki ayrımı yeni teslimde düzelt">
    <h6 tabIndex={-1} ref={header}>Önceki ayrımı yeni teslimde düzelt</h6>
    <p>Bu Sürüm 7 notu önceki iki dalı ve birleşimi karşılaştırır. Yeni geçitleri ve seçimleri sen kurarsın.
      Eski rota makbuzu veya oynanmış bir konum bu ekrandan aktarılamaz.</p>
    <label className="aura-stage-field">Yerel ayrım düzeltme notu
      <input type="file" accept=".json,application/json" onChange={event=>{
        invalidate();setFile(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
      }} />
    </label>
    <label className="aura-stage-field">Saklanan ayrım notu izi
      <input type="text" maxLength={70} value={hint} onChange={event=>{invalidate();setHint(event.currentTarget.value);}} />
    </label>
    <button className="astral-pill" type="button" disabled={!file||hint.trim().length!==64||busy}
      onClick={()=>void load()}>{busy?"Ayrım notu doğrulanıyor…":"Ayrım düzeltme notunu aç"}</button>
    {message&&<p role="alert">{message}</p>}
    {note&&<>
      <p role="status">Ayrım notu açık. Yeni tüm seçimler boş; önceki oyuncunun yeni kesin yeri:
        {" "}paket {note.actor.place.paket} · {note.actor.place.label} (<code>{note.actor.place.mekan}</code>).</p>
      {children(note)}
    </>}
  </section>;
}

export const DIAMOND_STOP_NAMES=["Ortak ayrım","Birinci dal","İkinci dal","Ortak birleşim"] as const;

export function PriorDiamondStop({old,site,index}:{old:DiamondCorrection["stops"][number];site:ObservationRoom;index:number}) {
  const first=old.gozlemler[0];
  return <details className="story-passage-editor" aria-label={`Önceki ${DIAMOND_STOP_NAMES[index]} ayrıntıları`}>
    <summary>{DIAMOND_STOP_NAMES[index]}: önceki gözlemler ve karar</summary>
    <PriorCluePoint old={{paket:old.paket,mekan:old.mekan,...first}} site={site.side} />
    <ol>{old.gozlemler.map((obs,i)=><li key={i}>
      {OBSERVATION_STYLES[obs.tur]} · {obs.ad} ({obs.x_cm}, {obs.derinlik_cm} cm).
      {" "}{obs.metin} {obs.karakter&&<code>{obs.karakter}</code>}
    </li>)}</ol>
    <p>{old.karar.soru}</p>
    <ol>{old.karar.secenekler.map((label,i)=><li key={i}>{label} → {old.karar.sonuclar[i]}</li>)}</ol>
    {old.karar.hatirla&&<>
      <p>Önceki ortak kayıt: paket {old.karar.hatirla.paket} · <code>{old.karar.hatirla.mekan}</code>.</p>
      <ol>{old.karar.hatirla.yanitlar.map((line,i)=><li key={i}>{line}</li>)}</ol>
    </>}
  </details>;
}

export function DiamondAlignment({note,draft,rooms,choices,confirmed,change}:{
  note:DiamondCorrection;draft:ProjectRouteDraft;rooms:readonly ObservationRoom[];
  choices:BranchDraft|undefined;confirmed:boolean;change:(next:boolean)=>void;
}) {
  const choiceLabels=[choices?.first.trim(),choices?.second.trim()];
  function label(edge:ProjectRouteDraft["edges"][number]) {
    const target=edge.arrival;
    return target.package&&target.room ? `paket ${target.package} · ${target.room}`:"Yeniden seçilmedi";
  }
  return <section className="story-passage-editor" aria-label="İki karar dalını karşılaştır">
    <h6>İki karar dalını karşılaştır</h6>
    <p>Her iki yeni dal da ilk ortak gözlemden ve yeni seçimden sonra açılır.
      Aynı sıra yeni rotada aynı yolu ima etmez; varışlar ayrıca seçilir.</p>
    <ol>{[0,1].map(index=><li key={index}>
      <strong>{DIAMOND_STOP_NAMES[index+1]}</strong>
      <p>Önceki seçenek: {note.stops[0].karar.secenekler[index]}. Önceki varış:
        {" "}paket {note.edges[index].varis.paket} · <code>{note.edges[index].varis.mekan}</code>.</p>
      <p>Yeni seçenek: {choiceLabels[index]||"Henüz yazılmadı"}. Yeni varış: {label(draft.edges[index])}.
        {" "}Yeni birleşim: {label(draft.edges[index+2])}.</p>
    </li>)}</ol>
    <label className="story-passage-permit">
      <input type="checkbox" checked={confirmed} disabled={rooms.length!==4||choiceLabels.some(value=>!value)}
        onChange={event=>change(event.currentTarget.checked)} /> Birinci ve ikinci yeni seçimin hangi dala ve birleşime gittiğini karşılaştırdım
    </label>
  </section>;
}
