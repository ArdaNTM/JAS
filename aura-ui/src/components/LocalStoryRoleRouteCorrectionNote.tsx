import { useEffect, useRef, useState } from "react";
import type { RoleRouteAudit } from "../spatial/storyRoleRouteAudit";
import { makeRoleRouteCorrection, ROLE_ROUTE_CORRECTION_FILE } from "../spatial/storyRoleRouteCorrection";

export default function LocalStoryRoleRouteCorrectionNote({audit,revisedSource}:{audit:RoleRouteAudit;revisedSource:string}) {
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
      const sealed=await makeRoleRouteCorrection(audit,revisedSource);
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
    anchor.download=ROLE_ROUTE_CORRECTION_FILE;
    anchor.click();
  }
  return <section aria-label="Yeni geçit için düzeltme notu" className="story-passage-editor">
    <h6>Yeni geçit için düzeltme notu</h6>
    <p>Bu not önceki eşikleri karşılaştırmak ve yalnız yeni doğrulanmış teslimde geçit tasarlamak içindir.
      Notun konumları çalıştırılmaz; yeni eşik adları, koordinatları ve izinler boş başlar.</p>
    {audit.version===1?
      <button type="button" className="astral-pill" disabled={working} onClick={()=>void prepare()}>
        {working?"Düzeltme notu hazırlanıyor…":"Yeni geçit için düzeltme notu hazırla"}
      </button>:
      <p>Bu not yalnız tek geçitli önceki rotalar içindir. Çok adımlı veya dallanan rotaları
        yeni teslimin kendi rota editöründe yeniden kur; adımlar otomatik aktarılmaz.</p>}
    {error&&<p role="alert">{error}</p>}
    {copy&&<div>
      <h6 tabIndex={-1} ref={heading}>Düzeltme notu hazır, üretim onayı değil</h6>
      <p>Yeni Godot tesliminin doğrulama ekranında <strong>Önceki geçit düzeltmesini aç</strong> bölümüne bu dosyayı
        ve aşağıdaki izi ver. Ardından iki dilimi ve konumu kendin seç.</p>
      <dl className="aura-stage-receipt">
        <dt>Düzeltme notu izi (SHA-256)</dt><dd><code data-story-correction-digest>{copy.digest}</code></dd>
      </dl>
      <button type="button" className="astral-pill" onClick={download}>Geçit düzeltme notunu indir</button>
    </div>}
  </section>;
}
