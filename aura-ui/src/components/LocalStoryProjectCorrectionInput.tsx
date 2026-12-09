import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import {
  inspectRoleRouteCorrection, ROLE_ROUTE_CORRECTION_BYTES, type RoleRouteCorrection,
} from "../spatial/storyRoleRouteCorrection";

export default function LocalStoryProjectCorrectionInput({proof,workspaceSha,children}:{
  proof:CheckedStoryProject;workspaceSha:string;children:(correction:RoleRouteCorrection)=>ReactNode;
}) {
  const [file,setFile]=useState<File|null>(null);
  const [hint,setHint]=useState("");
  const [working,setWorking]=useState(false);
  const [reason,setReason]=useState("");
  const [result,setResult]=useState<RoleRouteCorrection|null>(null);
  const revision=useRef(0);
  const heading=useRef<HTMLHeadingElement>(null);
  const reviewed=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();return ()=>{revision.current++;};},[]);
  useEffect(()=>{if(result)reviewed.current?.focus();},[result]);

  function invalidate() {
    revision.current++;
    setResult(null);
    setWorking(false);
    setReason("");
  }
  async function choose() {
    if(!file||hint.trim().length!==64||working)return;
    invalidate();
    const ticket=revision.current;
    try {
      if(file.size<1||file.size>ROLE_ROUTE_CORRECTION_BYTES)throw Error("Düzeltme notu boş veya 8 KiB sınırının dışında.");
      setWorking(true);
      const bytes=await file.arrayBuffer();
      if(ticket!==revision.current)return;
      if(bytes.byteLength!==file.size)throw Error("Düzeltme notunun boyutu okuma sırasında değişti.");
      const opened=await inspectRoleRouteCorrection(bytes,hint.trim(),proof,workspaceSha);
      if(ticket===revision.current)setResult(opened);
    } catch (error) {
      if(ticket===revision.current)setReason(error instanceof Error?error.message:"Önceki düzeltme notu okunamadı.");
    } finally { if(ticket===revision.current)setWorking(false); }
  }

  return <section aria-label="Önceki geçidin yeni teslimde düzeltilmesi" className="story-passage-editor">
    <h6 ref={heading} tabIndex={-1}>Önceki geçidin yeni teslimde düzeltilmesi</h6>
    <p>Önceki rota etki ekranından indirilen düzeltme notunu ve izini seç. Açmak bir eşik veya oyuncu
      seçmez, eski izinleri geri yüklemez. Başka not seçmek tamamlanmamış taslağı kaldırır.</p>
    <label className="aura-stage-field">Yerel geçit düzeltme notu
      <input aria-label="Yerel geçit düzeltme notu" type="file" accept=".json,application/json" onChange={event=>{
        invalidate();
        setFile(event.currentTarget.files?.[0]??null);
        event.currentTarget.value="";
      }} />
    </label>
    <label className="aura-stage-field">Önceden kaydedilen düzeltme notu izi
      <input aria-label="Önceden kaydedilen düzeltme notu izi" type="text" maxLength={70} value={hint}
        onChange={event=>{invalidate();setHint(event.currentTarget.value);}} />
    </label>
    <button className="astral-pill" type="button" disabled={!file||hint.trim().length!==64||working}
      onClick={()=>void choose()}>{working?"Düzeltme notu okunuyor…":"Notu yeni teslimde aç"}</button>
    {reason&&<p role="alert">{reason}</p>}
    {result&&<>
      <h6 ref={reviewed} tabIndex={-1}>Düzeltme notu açık; yeni geçit taslağı boş</h6>
      {children(result)}
    </>}
  </section>;
}
