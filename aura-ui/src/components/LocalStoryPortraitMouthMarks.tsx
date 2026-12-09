import { useLayoutEffect, useRef, useState } from "react";
import {
  acceptsMouthMarkPosition, canAddMouthMark, encodeMouthMarks, isMouthMarkTopic,
  MOUTH_MARKS_FILENAME, MOUTH_MARKS_MAX, MOUTH_MARK_TOPICS,
  type MouthMark, type MouthMarkTopic,
} from "../spatial/storyPortraitMouthMarks";
import type { MouthPixelEvidence, RgbPose, RgbProof, RgbRegions } from "../spatial/storyPortraitMouthRgb";

export function MouthMarkControl({evidence,pose,regions,marks,onAdd}:{
  evidence:MouthPixelEvidence;pose:RgbPose["id"];regions:RgbRegions;marks:readonly MouthMark[];
  onAdd:(mark:MouthMark)=>void;
}) {
  const [topic,setTopic]=useState<MouthMarkTopic>("genel");
  const pixel=evidence.focusPixel;
  const point=pixel&&acceptsMouthMarkPosition(regions.focus,pixel)?{pose,pixel}:null;
  const add=point?canAddMouthMark(marks,point):"outside";
  return <section aria-label="Seçili pikseli işaretle" className="story-mouth-rgb-fields story-mouth-rgb-mark-control">
    <div className="story-mouth-rgb-actions">
      <label className="aura-stage-field">İnceleme konusu
        <select value={topic} onChange={event=>{
          const value=event.currentTarget.value;
          if(isMouthMarkTopic(value))setTopic(value);
        }}>{MOUTH_MARK_TOPICS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
      </label>
      <button className="astral-pill" type="button" aria-disabled={add!=="ok"||undefined}
        onClick={()=>{if(point&&add==="ok")onAdd({...point,topic});}}>Bu pikseli işaretle</button>
    </div>
    {add==="outside"&&<p>İşaretin 9 × 9 piksel çevresi ağız odağının içinde kalmalı.</p>}
    {add==="duplicate"&&<p>Bu biçimde aynı konum zaten işaretli.</p>}
    {add==="limit"&&<p>Altı işarete ulaştın. Yeni bir konum için önce bir işareti kaldır.</p>}
  </section>;
}

export default function LocalStoryPortraitMouthMarks({proof,marks,onRemove,onClear}:{
  proof:RgbProof;marks:readonly MouthMark[];onRemove:(index:number)=>void;onClear:()=>void;
}) {
  const [download,setDownload]=useState<{sha256:string;count:number}|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const focus=useRef<HTMLHeadingElement>(null);
  const revision=useRef(0);
  const clicking=useRef(false);
  const links=useRef(new Set<string>());
  useLayoutEffect(()=>{
    revision.current++;
    clicking.current=false;
    setBusy(false);
    setDownload(null);
    setError("");
    return ()=>{
      revision.current++;
      clicking.current=false;
      for(const url of links.current) URL.revokeObjectURL(url);
      links.current.clear();
    };
  },[proof,marks]);
  async function save(){
    if(!marks.length||clicking.current)return;
    const run=revision.current;
    clicking.current=true;
    setBusy(true);
    setError("");
    setDownload(null);
    try {
      const bytes=encodeMouthMarks(proof,marks);
      const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(bytes));
      if(revision.current!==run)return;
      const sha256=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,"0")).join("");
      const href=URL.createObjectURL(new Blob([bytes],{type:"application/json"}));
      links.current.add(href);
      try {
        const link=document.createElement("a");
        link.href=href;
        link.download=MOUTH_MARKS_FILENAME;
        link.click();
      } finally {
        setTimeout(()=>{if(links.current.delete(href))URL.revokeObjectURL(href);},0);
      }
      setDownload({sha256,count:marks.length});
    } catch {
      if(revision.current===run)setError("Yerel işaret seçimi indirilemedi.");
    } finally {
      if(revision.current===run){clicking.current=false;setBusy(false);}
    }
  }
  return <section aria-label="Yerel ağız inceleme işaretleri" className="story-mouth-rgb-fields">
    <h4 ref={focus} tabIndex={-1}>Ağız inceleme işaretleri</h4>
    <p role="status">{marks.length} / {MOUTH_MARKS_MAX} işaret seçildi. İşaretler bir biçimden diğerine geçince kalır; raporu kapatınca silinir.</p>
    {marks.length>0&&<>
      <ol className="story-mouth-rgb-marks">
        {marks.map((mark,index)=><li key={mark.pose+":"+mark.pixel.join(":")}>
          <div><strong>{proof.poses.find(({id})=>id===mark.pose)?.label}</strong> · {MOUTH_MARK_TOPICS.find(([id])=>id===mark.topic)?.[1]}
            <span>Odak konumu: ({mark.pixel[0]}, {mark.pixel[1]}).</span></div>
          <button type="button" className="astral-pill" aria-label={`İşaret ${index+1} kaldır`}
            onClick={()=>{onRemove(index);focus.current?.focus();}}>Kaldır</button>
        </li>)}
      </ol>
      <div className="story-mouth-rgb-actions">
        <button className="astral-pill" type="button" aria-disabled={busy||undefined}
          onClick={()=>void save()}>İşaret seçim JSON’unu indir</button>
        <button className="astral-pill" type="button" onClick={()=>{onClear();focus.current?.focus();}}>Bütün işaretleri kaldır</button>
      </div>
      <p>Dosyada yalnız seçili konumlar, etiketler, karakter ve onaylı görüntü raporunun izi bulunur. Kareler indirilmez; hiçbir yere gönderilmez ve yerel üretim başlatılmaz.</p>
    </>}
    {busy&&<p role="status">İşaret seçim dosyasının izi hesaplanıyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {download&&<p role="status">İndirilmek üzere hazırlanan seçimde {download.count} işaret var. Dosya izi: <code>{download.sha256}</code></p>}
  </section>;
}
