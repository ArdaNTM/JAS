import {useEffect,useRef,useState} from "react";
import {DERIN_SKIN_MODE_NAMES,type DerinSkinMode} from "../spatial/derinSkinMaterialStudy";
import type {DerinSkinControls} from "../spatial/startInspectedDerinPreview";

const variants=["onceki","renk","puruz","birlikte"] as const;

export default function LocalDerinSkinMaterialStudy({study}:{study:DerinSkinControls}){
  const [picked,setPicked]=useState<File|null>(null);
  const [phase,setPhase]=useState<"empty"|"pending"|"ready">("empty");
  const [mode,setMode]=useState<DerinSkinMode>("birlikte");
  const [error,setError]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const selected=useRef<{controller:AbortController}|null>(null);
  useEffect(()=>()=>{selected.current?.controller.abort();selected.current=null;},[study]);
  function reset(file:File|null){
    selected.current?.controller.abort();selected.current=null;
    study.clear();
    setPicked(file);setPhase("empty");setMode("birlikte");setError("");
  }
  async function load(){
    if(!picked||selected.current)return;
    const work={controller:new AbortController()};
    selected.current=work;
    setPhase("pending");setError("");
    try{
      await study.install(picked,work.controller.signal);
      if(selected.current===work&&!work.controller.signal.aborted){
        setMode("birlikte");setPhase("ready");
      }
    }catch(error){
      if(selected.current===work&&!work.controller.signal.aborted){
        setPhase("empty");setError(error instanceof Error?error.message:"Önceki cilt açılamadı.");
      }
    }finally{if(selected.current===work)selected.current=null;}
  }
  return <section className="local-derin-skin-study" aria-label="Derin’in cilt malzemesi denemesi">
    <p>Renk ve pürüzü aynı model, poz, kamera ve ışık altında ayrı ayrı dene. Bu karşılaştırma
      dosyaları değiştirmez ve gerçekçilik onayı değildir.</p>
    <label>Önceki çizimi düzeltilmiş Derin’in GLB’si
      <input ref={input} type="file" accept=".glb,model/gltf-binary" onChange={event=>{
        const file=event.currentTarget.files?.[0]??null;
        event.currentTarget.value="";
        reset(file);
      }}/>
    </label>
    {picked&&<>
      {phase!=="ready"&&<button type="button" className="astral-pill" disabled={phase==="pending"}
        onClick={()=>void load()}>Önceki cildin iki dokusunu doğrula</button>}
      <button type="button" className="astral-pill" onClick={()=>{reset(null);input.current?.focus();}}>
        Önceki cildi kaldır
      </button>
    </>}
    {phase==="pending"&&<p role="status">İki gömülü cilt dokusu yerelde denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {phase==="ready"&&<>
      <div role="group" aria-label="Cildin karşılaştırılan bileşeni">
        {variants.map(value=><button key={value} type="button" className="astral-pill" aria-pressed={mode===value}
          onClick={()=>{if(study.select(value))setMode(value);}}>{DERIN_SKIN_MODE_NAMES[value]}</button>)}
      </div>
      <p role="status">Görünen: {DERIN_SKIN_MODE_NAMES[mode]}. Poz ve bakış açısı korunuyor.</p>
    </>}
  </section>;
}
