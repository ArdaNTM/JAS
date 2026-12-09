import { useEffect, useRef, useState } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import type { BranchGroups, ObservationGroups, ProjectRouteDraft } from "../spatial/storyProjectPassage";
import type { ClueCorrection } from "../spatial/storyRoleClueCorrection";
import type { DiamondCorrection } from "../spatial/storyRoleDiamondCorrection";
import { DIAMOND_PROGRESS_BYTES,DIAMOND_PROGRESS_FILE,readDiamondProgress,writeDiamondProgress } from "../spatial/storyRoleDiamondProgress";
import { CLUE_PROGRESS_BYTES, CLUE_PROGRESS_FILE,readClueProgress,writeClueProgress } from "../spatial/storyRoleClueProgress";

export default function LocalStoryClueProgress({reference,proof,draft,groups,branches,revoke,restore,epoch}:{
  reference:ClueCorrection|DiamondCorrection;proof:CheckedStoryProject;draft:ProjectRouteDraft;groups:ObservationGroups;
  branches?:BranchGroups;revoke:()=>void;
  restore:(opened:ReturnType<typeof readClueProgress>|ReturnType<typeof readDiamondProgress>)=>void;epoch:()=>number;
}) {
  const diamond="stops" in reference;
  const title=diamond?"Yarım ayrımı sakla veya aç":"Yarım ipuçlu rotayı sakla veya aç";
  const [message,setMessage]=useState("");
  const [failed,setFailed]=useState(false);
  const ticket=useRef(0);
  const objectUrl=useRef("");
  useEffect(()=>()=>{ticket.current++;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);},[]);
  const report=(text:string,bad:boolean)=>{setMessage(text);setFailed(bad);};

  function save() {
    try {
      const bytes=diamond?writeDiamondProgress(draft,groups,branches??{},reference,proof):writeClueProgress(draft,groups,reference,proof);
      if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);
      objectUrl.current=URL.createObjectURL(new Blob([bytes],{type:"application/json"}));
      const link=document.createElement("a");
      link.href=objectUrl.current;link.download=diamond?DIAMOND_PROGRESS_FILE:CLUE_PROGRESS_FILE;link.click();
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
      const limit=diamond?DIAMOND_PROGRESS_BYTES:CLUE_PROGRESS_BYTES;
      if(file.size<1||file.size>limit)throw Error(`Yarım rota boş veya ${limit/1024} KiB sınırının dışında.`);
      const bytes=await file.arrayBuffer();
      if(!stillCurrent()) {
        if(run===ticket.current)report("Okuma sırasında yeni düzenleme yapıldı; açık taslak korundu.",false);
        return;
      }
      if(bytes.byteLength!==file.size)throw Error("Yarım rota okunurken dosyanın boyutu değişti.");
      restore(diamond?readDiamondProgress(bytes,reference,proof):readClueProgress(bytes,reference,proof));
      report("Yarım rota açıldı; yeni geçit, taşıma ve ipucu izinleri boş.",false);
    } catch(reason) {
      if(stillCurrent())report(reason instanceof Error?reason.message:"Yarım rota okunamadı.",true);
    }
  }

  return <section aria-label={title} className="story-passage-editor">
    <h6>{title}</h6>
    <p>Yalnız bu notun ve aynı yeni teslimin yarım rotası açılabilir. İzin, oynanmış bölüm
      ya da önceki Godot kaydı bu dosyaya alınmaz.</p>
    <button className="astral-pill" type="button" onClick={save}>{diamond?"Yarım ayrımı indir":"Yarım ipuçlu rotayı indir"}</button>
    <label className="aura-stage-field">{diamond?"Yerel yarım ayrım dosyası":"Yerel yarım ipuçlu rota dosyası"}
      <input type="file" accept=".json,application/json" onChange={event=>{
        const file=event.currentTarget.files?.[0];event.currentTarget.value="";void load(file);
      }} />
    </label>
    {message&&<p role={failed?"alert":"status"}>{message}</p>}
  </section>;
}
