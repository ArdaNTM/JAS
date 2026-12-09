import { useEffect, useRef, useState } from "react";
import { inspectHandoff, localCommand, ROLE_HANDOFF_NAMES, type RoleHandoff } from "../spatial/storyRoleHandoff";

type Receipt=Awaited<ReturnType<typeof inspectHandoff>>;

export default function LocalStoryRoleHandoff({plan,download}:{
  plan:RoleHandoff; download:(bytes:ArrayBuffer,name:string)=>void;
}) {
  const [receipt,setReceipt]=useState<Receipt|null>(null);
  const [accepted,setAccepted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const heading=useRef<HTMLHeadingElement>(null);
  const active=useRef(0);
  useEffect(()=>()=>{active.current++;},[]);
  const adopt=plan.islem==="kadro-taslagi";
  const config=ROLE_HANDOFF_NAMES[plan.islem];
  async function review() {
    const current=++active.current;
    setReceipt(null);
    setAccepted(false);
    setError("");
    setBusy(true);
    try {
      const result=await inspectHandoff(plan);
      if (current!==active.current) return;
      setReceipt(result);
      requestAnimationFrame(()=>heading.current?.focus());
    } catch (reason) {
      if (current===active.current) setError(reason instanceof Error?reason.message:"İşlem dosyası yerelde hazırlanamadı.");
    } finally { if(current===active.current) setBusy(false); }
  }
  return <section aria-label={adopt?"Yerel kadro hazırlama isteği":"Yerel rol önerisi isteği"}>
    <p>{adopt?"Yalnız incelenen roller için tek bir kadro isteği oluştur.":"Öykü kaynağı ve kadro sayısı tercihini tek bir yerel istekte birleştir."}
      {" "}Bu belge komut çalıştırmaz. Yerelde kurulu modeli sen seçersin.</p>
    <button className="astral-pill" type="button" disabled={busy} onClick={()=>void review()}>
      {busy?"İşlem izi hesaplanıyor…":adopt?"Kadro hazırlama isteğini incele":"Rol önerisi isteğini incele"}</button>
    {error&&<p role="alert">{error}</p>}
    {receipt&&<>
      <h5 ref={heading} tabIndex={-1}>{adopt?"Yerel kadro hazırlama belgesi":"Yerel rol önerisi belgesi"}</h5>
      <dl className="aura-stage-receipt" style={{overflowWrap:"anywhere"}}>
        <dt>Öykü dosyasının kesin izi</dt><dd><code>{receipt.plan.kaynak_sha256}</code></dd>
        <dt>İstenen rol sayısı</dt>
        <dd>{receipt.plan.rol_sayisi??"Sabit sayı yok; yerel model gerekçesiyle önerir."}</dd>
        {receipt.plan.rol_sha256&&<><dt>İncelenen rol dosyasının kesin izi</dt><dd><code>{receipt.plan.rol_sha256}</code></dd></>}
        <dt>İşlem belgesinin onay izi (SHA-256)</dt><dd><code data-story-role-handoff-sha>{receipt.sha}</code></dd>
      </dl>
      <p>Yalnız izleri kaydedilmiş ilgili dosyaları kullan. Bu adım sahne veya Blender üretimine izin vermez.</p>
      <label><input type="checkbox" checked={accepted} onChange={event=>setAccepted(event.currentTarget.checked)}/>
        {adopt?"Kadro hazırlama belgesini inceledim.":"Rol önerisi belgesini inceledim."}</label>
      <button className="astral-pill" type="button" disabled={!accepted}
        onClick={()=>download(receipt.bytes,config.job)}>{adopt?"Kadro hazırlama belgesini indir":"Rol önerisi belgesini indir"}</button>
      {accepted&&<details><summary>Yerel çalışma komutunu göster</summary>
        <p><code>KURULU_MODEL:ETIKET</code> yerine bu bilgisayarda kurulu, uzakta çalışmayan modeli yaz.
          Dosyaları kullandığın çalışma klasörüne koy. Tarayıcı bu komutu çalıştırmaz.</p>
        <code style={{overflowWrap:"anywhere"}}>{localCommand(receipt)}</code>
      </details>}
    </>}
  </section>;
}
