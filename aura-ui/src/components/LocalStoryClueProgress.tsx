import { useEffect, useRef, useState } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import type { ObservationGroups, ProjectRouteDraft } from "../spatial/storyProjectPassage";
import type { ClueCorrection } from "../spatial/storyRoleClueCorrection";
import { CLUE_PROGRESS_BYTES, CLUE_PROGRESS_FILE,readClueProgress,writeClueProgress } from "../spatial/storyRoleClueProgress";

export default function LocalStoryClueProgress({reference,proof,draft,groups,revoke,restore,epoch}:{
  reference:ClueCorrection;proof:CheckedStoryProject;draft:ProjectRouteDraft;groups:ObservationGroups;
  revoke:()=>void;restore:(opened:ReturnType<typeof readClueProgress>)=>void;epoch:()=>number;
}) {
  const [message,setMessage]=useState("");
  const [failed,setFailed]=useState(false);
  const ticket=useRef(0);
  const objectUrl=useRef("");
  useEffect(()=>()=>{ticket.current++;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);},[]);
  const report=(text:string,bad:boolean)=>{setMessage(text);setFailed(bad);};

  function save() {
    try {
      const bytes=writeClueProgress(draft,groups,reference,proof);
      if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
      objectUrl.current=URL.createObjectURL(new Blob([bytes],{type:"application/json"}));
      const link=document.createElement("a");
      link.href=objectUrl.current;link.download=CLUE_PROGRESS_FILE;link.click();
      report("Yarım rota dosyası hazır; hiçbir izin kaydedilmedi.",false);
    } catch(reason) {
      report(reason instanceof Error?reason.message:"Yarım rota kaydedilemedi.",true);
    }
  }

  async function load(file:File|undefined) {
    if(!file)return;
    const run=++ticket.current;
    revoke();
    const status=epoch();
    const stillCurrent=()=>run===ticket.current&&status===epoch();
    report("Yarım rota okunuyor…",false);
    try {
      if(file.size<1||file.size>CLUE_PROGRESS_BYTES)throw Error("Yarım rota boş veya 24 KiB sınırının dışında.");
      const bytes=await file.arrayBuffer();
      if(!stillCurrent()) {
        if(run===ticket.current)report("Okuma sırasında yeni düzenleme yapıldı; açık taslak korundu.",false);
        return;
      }
      if(bytes.byteLength!==file.size)throw Error("Yarım rota okunurken dosyanın boyutu değişti.");
      restore(readClueProgress(bytes,reference,proof));
      report("Yarım rota açıldı; yeni geçit, taşıma ve ipucu izinleri boş.",false);
    } catch(reason) {
      if(stillCurrent())report(reason instanceof Error?reason.message:"Yarım rota okunamadı.",true);
    }
  }

  return <section aria-label="Yarım ipuçlu rotayı sakla veya aç" className="story-passage-editor">
    <h6>Yarım ipuçlu rotayı sakla veya aç</h6>
    <p>Yalnız bu notun ve aynı yeni teslimin yarım rotası açılabilir. İzin, oynanmış bölüm
      ya da önceki Godot kaydı bu dosyaya alınmaz.</p>
    <button className="astral-pill" type="button" onClick={save}>Yarım ipuçlu rotayı indir</button>
    <label className="aura-stage-field">Yerel yarım ipuçlu rota dosyası
      <input type="file" accept=".json,application/json" onChange={event=>{
        const file=event.currentTarget.files?.[0];event.currentTarget.value="";void load(file);
      }} />
    </label>
    {message&&<p role={failed?"alert":"status"}>{message}</p>}
  </section>;
}
