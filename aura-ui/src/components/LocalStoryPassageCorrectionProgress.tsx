import { useEffect, useRef, useState } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import type { ProjectPassageDraft } from "../spatial/storyProjectPassage";
import type { RoleRouteCorrection } from "../spatial/storyRoleRouteCorrection";
import {
  readRoleCorrectionProgress, ROLE_CORRECTION_PROGRESS_BYTES, ROLE_CORRECTION_PROGRESS_FILE, writeRoleCorrectionProgress,
} from "../spatial/storyRoleRouteCorrectionProgress";

export default function LocalStoryPassageCorrectionProgress({draft,reference,proof,begin,stillEditing,replace}:{
  draft:ProjectPassageDraft;reference:RoleRouteCorrection;proof:CheckedStoryProject;
  begin:()=>number;stillEditing:(ticket:number)=>boolean;replace:(draft:ProjectPassageDraft)=>void;
}) {
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const pending=useRef(0);
  const objectUrl=useRef("");
  useEffect(()=>()=>{pending.current++;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);},[]);

  function save() {
    setError("");
    setNotice("");
    try {
      const bytes=writeRoleCorrectionProgress(draft,reference,proof);
      if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
      objectUrl.current=URL.createObjectURL(new Blob([bytes],{type:"application/json"}));
      const link=document.createElement("a");
      link.href=objectUrl.current;
      link.download=ROLE_CORRECTION_PROGRESS_FILE;
      link.click();
      setNotice("Yarım taslak indirildi. Bu dosya rota veya taşıma onayı değildir.");
    } catch (reason) {
      setError(reason instanceof Error?reason.message:"Yeni geçit taslağı yazılamadı.");
    }
  }

  async function reopen(file:File|undefined) {
    if(!file)return;
    const generation=++pending.current;
    const parent=begin();
    setNotice("");
    setError("");
    try {
      if(file.size<1||file.size>ROLE_CORRECTION_PROGRESS_BYTES)throw Error("Yarım taslak boş veya 8 KiB sınırının dışında.");
      const raw=await file.arrayBuffer();
      if(generation!==pending.current||!stillEditing(parent))return;
      if(raw.byteLength!==file.size)throw Error("Yarım taslak okunurken boyutu değişti.");
      replace(readRoleCorrectionProgress(raw,reference,proof));
      setNotice("Yarım taslak açıldı. Yeni taşıma iznini ve incelemeyi yeniden ver.");
    } catch (reason) {
      if(generation===pending.current&&stillEditing(parent))setError(reason instanceof Error?reason.message:"Yeni geçit taslağı okunamadı.");
    }
  }

  return <section aria-label="Yarım kalan yeni geçit taslağı">
    <h6>Yarım kalan yeni geçit taslağı</h6>
    <p>Bu ayrı dosya yalnız burada yazdığın yeni alanları taşır. Yeniden açmak için aynı düzeltme
      notu ve yeni teslim gerekli; geçit üretim onayı taşınmaz.</p>
    <button className="astral-pill" type="button" onClick={save}>Yarım geçit taslağını kaydet</button>
    <label className="aura-stage-field">Yarım kalan yeni geçit dosyası
      <input aria-label="Yarım kalan yeni geçit dosyası" type="file" accept=".json,application/json"
        onChange={event=>{
          const file=event.currentTarget.files?.[0];event.currentTarget.value="";void reopen(file);
        }} />
    </label>
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
