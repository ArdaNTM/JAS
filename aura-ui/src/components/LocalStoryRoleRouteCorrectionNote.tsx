import { useEffect, useRef, useState } from "react";
import type { RoleRouteAudit } from "../spatial/storyRoleRouteAudit";
import { makeRoleRouteCorrection, ROLE_ROUTE_CORRECTION_FILE } from "../spatial/storyRoleRouteCorrection";

import { DIAMOND_CORRECTION_FILE,makeDiamondCorrection } from "../spatial/storyRoleDiamondCorrection";
import { CLUE_CORRECTION_FILE, makeClueCorrection } from "../spatial/storyRoleClueCorrection";

export default function LocalStoryRoleRouteCorrectionNote({audit,revisedSource}:{audit:RoleRouteAudit;revisedSource:string}) {
  const clue=audit.version===3;
  const diamond=audit.version===7;
  const sectionName=diamond?"Yeni ayrım rotası için düzeltme notu":clue?"Yeni ipuçlu rota için düzeltme notu":"Yeni geçit için düzeltme notu";
  const [copy,setCopy]=useState<Awaited<ReturnType<typeof makeRoleRouteCorrection>>|null>(null);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState("");
  const epoch=useRef(0);
  const temporary=useRef("");
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>()=>{epoch.current++;if(temporary.current)URL.revokeObjectURL(temporary.current);},[]);
  useEffect(()=>{if(copy)heading.current?.focus();},[copy]);

  async function prepare() {
    const ticket=++epoch.current;
    setCopy(null);
    setError("");
    setWorking(true);
    try {
      const sealed=diamond?await makeDiamondCorrection(audit,revisedSource):clue?await makeClueCorrection(audit,revisedSource):await makeRoleRouteCorrection(audit,revisedSource);
      if(ticket===epoch.current)setCopy(sealed);
    } catch (reason) {
      if(ticket===epoch.current)setError(reason instanceof Error?reason.message:"Yeni düzeltme notu hazırlanamadı.");
    } finally { if(ticket===epoch.current)setWorking(false); }
  }
  function download() {
    if(!copy)return;
    if(temporary.current)URL.revokeObjectURL(temporary.current);
    const anchor=document.createElement("a");
    temporary.current=URL.createObjectURL(new Blob([copy.bytes],{type:"application/json"}));
    anchor.href=temporary.current;
    anchor.download=diamond?DIAMOND_CORRECTION_FILE:clue?CLUE_CORRECTION_FILE:ROLE_ROUTE_CORRECTION_FILE;
    anchor.click();
  }
  return <section aria-label={sectionName} className="story-passage-editor">
    <h6>{sectionName}</h6>
    <p>{diamond?"Bu not iki eski dalı, ortak birleşimi ve önceki karar seçeneklerini salt okunur karşılaştırır.":clue?"Bu not önceki sıralı eşikleri ve her dilimin ipucunu yalnız karşılaştırma için taşır."
      :"Bu not önceki eşikleri karşılaştırmak ve yalnız yeni doğrulanmış teslimde geçit tasarlamak içindir."}
      {" "}Yeni ad, koordinat ve izinler boş başlar; not yerel üretim komutuna verilmez.</p>
    {audit.version===1||clue||diamond?
      <button type="button" className="astral-pill" disabled={working} onClick={()=>void prepare()}>
        {working?"Düzeltme notu hazırlanıyor…":sectionName+" hazırla"}
      </button>:
      <p>Bu not tek geçit, Sürüm 3 ipuçları veya Sürüm 7 ayrımı içindir. Diğer rota türlerini
        yeni teslimin kendi rota editöründe yeniden kur; adımlar otomatik aktarılmaz.</p>}
    {error&&<p role="alert">{error}</p>}
    {copy&&<div>
      <h6 tabIndex={-1} ref={heading}>Düzeltme notu hazır, üretim onayı değil</h6>
      <p>Yeni Godot tesliminin doğrulama ekranında <strong>{diamond?"Ayrım düzeltmesini aç":clue?"İpuçlu rota düzeltmesini aç":"Önceki geçit düzeltmesini aç"}</strong> bölümüne bu dosyayı
        ve aşağıdaki izi ver. Ardından yeni dilimleri, konumları ve varsa ipuçlarını kendin seç.</p>
      <dl className="aura-stage-receipt">
        <dt>Düzeltme notu izi (SHA-256)</dt><dd><code data-story-correction-digest>{copy.digest}</code></dd>
      </dl>
      <button type="button" className="astral-pill" onClick={download}>{diamond?"Ayrım düzeltme notunu indir":clue?"İpuçlu rota düzeltme notunu indir":"Geçit düzeltme notunu indir"}</button>
    </div>}
  </section>;
}
