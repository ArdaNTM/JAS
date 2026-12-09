import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import { CLUE_CORRECTION_BYTES, readClueCorrection, type ClueCorrection } from "../spatial/storyRoleClueCorrection";
import type { PassageEndpoint, PassageSide } from "../spatial/storyProjectPassage";

export default function LocalStoryClueCorrection({proof,workspaceSha,children}:{
  proof:CheckedStoryProject;workspaceSha:string;children:(note:ClueCorrection)=>ReactNode;
}) {
  const [file,setFile]=useState<File|null>(null);
  const [expected,setExpected]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState<ClueCorrection|null>(null);
  const revision=useRef(0);
  const heading=useRef<HTMLHeadingElement>(null);
  const result=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();return ()=>{revision.current++;};},[]);
  useEffect(()=>{if(note)result.current?.focus();},[note]);

  function discard() {
    revision.current++;
    setBusy(false);
    setMessage("");
    setNote(null);
  }
  async function load() {
    if(!file||busy)return;
    discard();
    const ticket=revision.current;
    setBusy(true);
    try {
      if(file.size<1||file.size>CLUE_CORRECTION_BYTES)throw Error("İpuçlu not en çok 16 KiB olmalı.");
      const bytes=await file.arrayBuffer();
      if(ticket!==revision.current)return;
      if(bytes.byteLength!==file.size)throw Error("İpuçlu notun okunan boyutu değişti.");
      const opened=await readClueCorrection(bytes,expected.trim(),proof,workspaceSha);
      if(ticket===revision.current)setNote(opened);
    } catch(reason) {
      if(ticket===revision.current)setMessage(reason instanceof Error?reason.message:"İpuçlu rota notu açılamadı.");
    } finally { if(ticket===revision.current)setBusy(false); }
  }
  return <section className="story-passage-editor" aria-label="İpuçlu rota düzeltmesi">
    <h6 ref={heading} tabIndex={-1}>Önceki ipuçlu rotayı yeni teslimde düzelt</h6>
    <p>Önceki rotanın etki ekranından indirilen Sürüm 3 notunu ve kesin izini seç.
      Başka bir not veya iz girmek açık düzenlemeyi bırakır.</p>
    <label className="aura-stage-field">Yerel ipuçlu rota notu
      <input type="file" accept=".json,application/json" onChange={event=>{
        discard();setFile(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
      }} />
    </label>
    <label className="aura-stage-field">Saklanan ipuçlu rota notu izi
      <input type="text" maxLength={70} value={expected} onChange={event=>{discard();setExpected(event.currentTarget.value);}} />
    </label>
    <button className="astral-pill" type="button" disabled={!file||expected.trim().length!==64||busy}
      onClick={()=>void load()}>{busy?"İpuçlu not okunuyor…":"İpuçlu notu aç"}</button>
    {message&&<p role="alert">{message}</p>}
    {note&&<>
      <h6 ref={result} tabIndex={-1}>İpuçlu not açık; yeni tüm seçimler boş</h6>
      <p>Önceki oyuncu: {note.actor.name}. Bu kişinin yeni teslimdeki kesin dilimi:
        {" "}paket {note.actor.place.paket} · {note.actor.place.label} (<code>{note.actor.place.mekan}</code>).
        Oyuncuyu ve başlangıcı ekranda kendin seç. Eski ipuçları ve eşikler yalnız karşılaştırma içindir.</p>
      {children(note)}
    </>}
  </section>;
}

export function PriorCluePoint({old,site}:{old:PassageEndpoint;site:PassageSide}) {
  const hasRoom=Boolean(site.room&&site.package);
  const identity=old.mekan===site.room&&old.paket===Number(site.package);
  return <p>Önceki: paket {old.paket} · <code>{old.mekan}</code> · {old.ad} ({old.x_cm}, {old.derinlik_cm} cm).
    {" "}{!hasRoom?"Yeni dilim seçilmedi.":identity?"Dilim kimliği aynı, teslim farklı."
      :old.mekan===site.room?"Aynı mekânın farklı paket dilimi.":"Başka bir mekân dilimi seçildi."}</p>;
}
