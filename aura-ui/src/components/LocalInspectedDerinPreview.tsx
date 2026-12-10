import {useContext,useLayoutEffect,useRef,useState} from "react";
import {DrawerImageVisibility} from "./drawerImageVisibility";
import {dragDerinOrbit,derinView,eligibleDerinPreview,NEUTRAL_DERIN_VIEW,type DerinView} from "../spatial/inspectedDerinPreview";
import LocalDerinSkinMaterialStudy from "./LocalDerinSkinMaterialStudy";
import type {InspectedDerinSession} from "../spatial/startInspectedDerinPreview";
import type {CharacterArtifactReceipt,CharacterArtifactReview} from "../spatial/singleCharacterArtifactReview";
import "./localInspectedDerinPreview.css";

type Props={file:File;receipt:CharacterArtifactReceipt;proof:CharacterArtifactReview};

export default function LocalInspectedDerinPreview(props:Props) {
  const visible=useContext(DrawerImageVisibility);
  const [open,setOpen]=useState(false);
  const openButton=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{if(!visible)setOpen(false);},[visible]);
  const close=()=>{setOpen(false);requestAnimationFrame(()=>{
    if (openButton.current?.isConnected && !openButton.current.disabled) openButton.current.focus();
  });};
  return <section aria-label="Derin’in etkileşimli incelemesi" className="local-derin-preview">
    {eligibleDerinPreview(props.receipt,props.proof)==="giysi"&&
      <p>Bu GLB’de ayakkabı ve giysinin çizimi düzeltildi. Blender kaynağı ve portre görüntüleri önceki doğrulanmış teslimden.</p>}
    {eligibleDerinPreview(props.receipt,props.proof)==="ten-denemesi"&&
      <p>Bu teslim Derin’in bölgesel ten rengi ve pürüz denemesidir. Önceki ciltle aynı pozda karşılaştırılabilir.</p>}
    {!open || !visible ? <button type="button" ref={openButton} disabled={!visible} className="astral-pill"
      onClick={()=>setOpen(true)}>Derin’i 3B olarak incele</button> : <PreviewPanel {...props} close={close}/>}
  </section>;
}

function PreviewPanel({file,receipt,proof,close}:Props&{close:()=>void}) {
  const panel=useRef<HTMLDivElement>(null);
  const surface=useRef<HTMLDivElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  const session=useRef<InspectedDerinSession|null>(null);
  const orbit=useRef<{id:number;x:number;y:number;angle:number;width:number}|null>(null);
  const [state,setState]=useState<"opening"|"ready"|"failed">("opening");
  const [view,setView]=useState<DerinView>(NEUTRAL_DERIN_VIEW);
  useLayoutEffect(()=>{
    closeButton.current?.focus();
    if(!surface.current)return;
    const host=surface.current;
    const controller=new AbortController();
    const gone=()=>{
      if(controller.signal.aborted)return;
      if(panel.current?.contains(document.activeElement))closeButton.current?.focus();
      session.current=null;
      setState("failed");
    };
    void import("../spatial/startInspectedDerinPreview").then(async module=>{
      controller.signal.throwIfAborted();
      return module.startInspectedDerinPreview(host,file,receipt,proof,controller.signal,gone);
    }).then(started=>{
      if(controller.signal.aborted){started.close();return;}
      session.current=started;
      setState("ready");
    }).catch(()=>{
      if(!controller.signal.aborted)setState("failed");
    });
    return ()=>{
      controller.abort();
      session.current?.close();session.current=null;
    };
  },[file,receipt,proof]);
  function display(next:DerinView) {
    if(state!=="ready")return;
    setView(next);session.current?.apply(next);
  }
  return <div ref={panel} onKeyDown={event=>{
    if(event.key==="Escape"&&!event.defaultPrevented){
      event.preventDefault();event.stopPropagation();close();
    }
  }}>
    <button ref={closeButton} type="button" className="astral-pill" onClick={close}>3B incelemeyi kapat</button>
    <p>Yalnız bu doğrulanmış Derin dosyası burada çizilir. Dosya değiştirilmez; Blender açılmaz.</p>
    {state==="opening"&&<p role="status">Yerel 3B görünüm hazırlanıyor…</p>}
    {state==="failed"&&<p role="alert">3B görünüm kullanılamıyor. Aşağıdaki yerel görüntülerle inceleyebilirsin.</p>}
    <div ref={surface} className="local-derin-preview-stage" hidden={state==="failed"}
      onPointerDown={event=>{
        if(state!=="ready"||!event.isPrimary||event.button!==0||orbit.current)return;
        orbit.current={id:event.pointerId,x:event.clientX,y:event.clientY,angle:view.rotation,
          width:event.currentTarget.clientWidth};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event=>{
        const current=orbit.current;
        if(!current||current.id!==event.pointerId)return;
        const next=dragDerinOrbit(current.angle,event.clientX-current.x,event.clientY-current.y,current.width);
        if(next!==null && next!==view.rotation) display(derinView(next,view.jaw,view.frame));
      }}
      onPointerUp={event=>{if(orbit.current?.id===event.pointerId)orbit.current=null;}}
      onPointerCancel={event=>{if(orbit.current?.id===event.pointerId)orbit.current=null;}}
      onLostPointerCapture={event=>{if(orbit.current?.id===event.pointerId)orbit.current=null;}}/>
    {state==="ready"&&<p>Görseli sağa veya sola sürükle ya da bakış açısı çubuğunu kullan.</p>}
    {state==="ready"&&<div className="local-derin-preview-controls">
      <div role="group" aria-label="Derin’in kadrajı">
        <button type="button" className="astral-pill" aria-pressed={view.frame==="yuz"}
          onClick={()=>display(derinView(view.rotation,view.jaw,"yuz"))}>Yüz</button>
        <button type="button" className="astral-pill" aria-pressed={view.frame==="govde"}
          onClick={()=>display(derinView(view.rotation,view.jaw,"govde"))}>Tüm karakter</button>
      </div>
      <label>Bakış açısı: {view.rotation}°
        <input type="range" min={-42} max={42} value={view.rotation}
          onChange={event=>display(derinView(Number(event.target.value),view.jaw,view.frame))}/>
      </label>
      <label>Çene açıklığı: %{view.jaw}
        <input type="range" min={0} max={48} value={view.jaw}
          onChange={event=>display(derinView(view.rotation,Number(event.target.value),view.frame))}/>
      </label>
      <button type="button" className="astral-pill" onClick={()=>display(NEUTRAL_DERIN_VIEW)}>Nötr görünüme dön</button>
    </div>}
    {state==="ready"&&session.current?.skinStudy&&<LocalDerinSkinMaterialStudy study={session.current.skinStudy}/>}
  </div>;
}
