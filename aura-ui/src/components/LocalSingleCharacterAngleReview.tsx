import {useId,useLayoutEffect,useRef,useState,type PointerEvent} from "react";
import {
  CHARACTER_ANGLE_REVIEW_FILE,CHARACTER_SECOND_ANGLE_FILE,characterAngleWindow,
  inspectCharacterAngleReceipt,inspectCharacterSecondAngle,
  type CharacterAngleReceipt,type CharacterAngleReview,type CharacterAngleZoom,
  type CharacterArtifactReceipt,type CharacterArtifactReview,
} from "../spatial/singleCharacterArtifactReview";
import {
  CHARACTER_DETAIL_HOME,detailFramePoint,panDetailBy,setDetailPosition,zoomDetailAt,
  type CharacterDetailCrop,type DetailPoint,
} from "../spatial/characterDetailViewport";
import "./localSingleCharacterAngleReview.css";

export default function LocalSingleCharacterAngleReview({receipt,front,label}:{
  receipt:CharacterArtifactReceipt;front:CharacterArtifactReview;label:string;
}) {
  const [open,setOpen]=useState(false);
  const show=useRef<HTMLButtonElement>(null);
  const id=useId();
  return <section aria-label="Tek karakterin iki açısı" className="story-mouth-followup-fields">
    <button ref={show} type="button" className="astral-pill" aria-expanded={open} aria-controls={open?id:undefined}
      onClick={()=>setOpen(value=>!value)}>Ön ve üç çeyrek açıyı karşılaştır</button>
    {open&&<ReadAngles id={id} receipt={receipt} front={front} label={label}
      close={()=>{setOpen(false);show.current?.focus();}}/>}
  </section>;
}

function ReadAngles({id,receipt,front,label,close}:{
  id:string;receipt:CharacterArtifactReceipt;front:CharacterArtifactReview;label:string;close:()=>void;
}) {
  const [file,setFile]=useState<File|null>(null);
  const [pin,setPin]=useState("");
  const [manifest,setManifest]=useState<CharacterAngleReceipt|null>(null);
  const [image,setImage]=useState<File|null>(null);
  const [verified,setVerified]=useState<CharacterAngleReview|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lease=useRef({waiting:false,revision:0});
  const picker=useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{picker.current?.focus();return ()=>{lease.current.revision++;};},[]);
  function reset(replaceReceipt:boolean){
    lease.current.revision++;
    lease.current.waiting=false;
    setVerified(null);setBusy(false);setError("");
    if(replaceReceipt){setManifest(null);setImage(null);}
  }
  async function check(kind:"receipt"|"png"){
    if(lease.current.waiting||kind==="receipt"&&(!file||!pin.trim())||kind==="png"&&(!image||!manifest))return;
    reset(kind==="receipt");
    const version=lease.current.revision, active=()=>lease.current.revision===version;
    lease.current.waiting=true;setBusy(true);
    try {
      if(kind==="receipt"&&file){
        const result=await inspectCharacterAngleReceipt(file,pin,receipt,front,active);
        if(active())setManifest(result);
      }else if(kind==="png"&&image&&manifest){
        const result=await inspectCharacterSecondAngle(image,manifest,front,active);
        if(active())setVerified(result);
      }
    }catch(cause){if(active())setError(cause instanceof Error?cause.message:"Yerel açılar incelenemedi.");}
    finally{if(active()){lease.current.waiting=false;setBusy(false);}}
  }
  return <div id={id} className="character-angle-review">
    <p>Bu bildirim, zaten incelenen dosya takımıyla senin seçtiğin ikinci PNG’yi bağlar.
      Tarayıcı kamera açısını, eş kadrajı veya PNG’nin modelden çizildiğini kanıtlamaz.</p>
    <button type="button" className="astral-pill" onClick={close}>İki açı incelemesini kapat</button>
    <label className="aura-stage-field">Yerel ikinci açı bildirimi
      <input ref={picker} type="file" accept=".json,application/json" onChange={event=>{
        reset(true);setFile(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
      }} />
    </label>
    <p><code>{CHARACTER_ANGLE_REVIEW_FILE}</code> dosyasını ve ayrıca kaydettiğin izini seç.</p>
    <label className="aura-stage-field">İkinci açı bildiriminin kayıtlı izi
      <input maxLength={70} autoComplete="off" spellCheck={false} value={pin} onChange={event=>{
        reset(true);setPin(event.currentTarget.value);
      }} />
    </label>
    <button type="button" className="astral-pill" disabled={!file||!pin.trim()} aria-disabled={busy||undefined}
      onClick={()=>void check("receipt")}>İkinci açı bildirimini karşılaştır</button>
    {manifest&&<>
      <p role="status">İkinci açı bildirimi aynı seçili öykü, karakter ve yerel teslimle eşleşti.</p>
      <label className="aura-stage-field">Yerel üç çeyrek PNG
        <input type="file" accept=".png,image/png" onChange={event=>{
          reset(false);setImage(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
        }} />
      </label>
      <p><code>{CHARACTER_SECOND_ANGLE_FILE}</code> dosyasını seç. Yalnız tek kareli, üstverisi ayıklanmış PNG açılır.</p>
      <button type="button" className="astral-pill" disabled={!image} aria-disabled={busy||undefined}
        onClick={()=>void check("png")}>Üç çeyrek görüntüyü karşılaştır</button>
    </>}
    {busy&&<p role="status">İkinci açı ve yerel dosya izleri denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {verified&&<Angles front={front} second={verified} label={label}/>}
  </div>;
}

const views=[["auto","Ekrana uygun"],["both","İki açı"],["front","Ön"],["quarter","Üç çeyrek"]] as const;
type ImageView=typeof views[number][0];
type ViewportAngle="front"|"quarter";
type Drag={node:HTMLDivElement;id:number;start:DetailPoint;crop:CharacterDetailCrop;rect:DOMRect};

function Angles({front,second,label}:{front:CharacterArtifactReview;second:CharacterAngleReview;label:string}){
  const [view,setView]=useState<ImageView>("auto");
  const [crop,setCrop]=useState(CHARACTER_DETAIL_HOME);
  const layout=useRef<HTMLDivElement>(null);
  const [fitsBoth,setFitsBoth]=useState(false);
  const [urls,setUrls]=useState<Readonly<{front:string;quarter:string}>|null>(null);
  const drag=useRef<Drag|null>(null);
  const [dragging,setDragging]=useState(false);
  const viewportId=useId();
  const shown=view==="auto"?(fitsBoth?"both":"front"):view;
  function releaseDrag(){
    const active=drag.current;
    drag.current=null;
    setDragging(false);
    if(active?.node.hasPointerCapture(active.id))active.node.releasePointerCapture(active.id);
  }
  function pointerStart(event:PointerEvent<HTMLDivElement>){
    if(crop.zoom===1||drag.current||!event.isPrimary||event.button!==0)return;
    const node=event.currentTarget,rect=node.getBoundingClientRect();
    const start=detailFramePoint(rect,[event.clientX,event.clientY]);
    if(!start)return;
    node.setPointerCapture(event.pointerId);
    drag.current={node,id:event.pointerId,start,crop,rect};
    setDragging(true);
  }
  function pointerMove(event:PointerEvent<HTMLDivElement>){
    const active=drag.current;
    if(!active||active.node!==event.currentTarget||active.id!==event.pointerId)return;
    const end=detailFramePoint(active.rect,[event.clientX,event.clientY]);
    if(end)setCrop(panDetailBy(active.crop,active.start,end));
  }
  function pointerEnd(event:PointerEvent<HTMLDivElement>){
    if(drag.current?.id===event.pointerId)releaseDrag();
  }
  function chooseView(option:ImageView){releaseDrag();setView(option);}
  function chooseZoom(value:CharacterAngleZoom){releaseDrag();setCrop(current=>zoomDetailAt(current,value));}
  function changeCrop(axis:0|1,value:number){releaseDrag();setCrop(current=>setDetailPosition(current,axis,value));}
  useLayoutEffect(()=>{
    const frontUrl=URL.createObjectURL(front.shot),sideUrl=URL.createObjectURL(second.shot);
    setUrls({front:frontUrl,quarter:sideUrl});
    return ()=>{
      drag.current=null;
      URL.revokeObjectURL(frontUrl);URL.revokeObjectURL(sideUrl);
    };
  },[front,second]);
  // The actual drawer can stay narrow on a wide monitor or at high zoom.
  // Read its own width; neither screen width nor device type is its layout.
  useLayoutEffect(()=>{
    const node=layout.current;
    if(!node)return;
    const em=parseFloat(getComputedStyle(document.documentElement).fontSize)||16;
    const measure=()=>setFitsBoth(node.clientWidth>=36.55*em);
    measure();
    const observer=new ResizeObserver(()=>{
      measure();
      if(drag.current)releaseDrag();
    });
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  const [x,y]=crop.center.map(value=>characterAngleWindow(crop.zoom,value));
  return <section aria-label="Aynı teslimde iki yerel açı" className="character-angle-review">
    <p role="status">İki seçili görüntü aynı yerel teslimde. PNG izleri eşleşti; pikseller birebir aynı değil.</p>
    <p>İki görüntü aynı oranda büyütülür. Kadrajlar tarayıcıda otomatik hizalanmaz; bu bir 3B model görünümü değildir.</p>
    <div className="character-angle-options">
      <label className="aura-stage-field">Görüntülenen açı
        <select value={view} onChange={event=>{
          const option=views.find(([key])=>key===event.currentTarget.value);
          if(option)chooseView(option[0]);
        }}>{views.map(([key,title])=><option key={key} value={key}>{title}</option>)}</select>
      </label>
      <label className="aura-stage-field">İki açının yakınlaştırması
        <select value={crop.zoom} onChange={event=>{
          const value=Number(event.currentTarget.value);
          if(value===1||value===2||value===3)chooseZoom(value);
        }}>{([1,2,3] as const).map(value=><option key={value} value={value}>{value}×</option>)}</select>
      </label>
      {crop.zoom>1&&<>
        <label className="aura-stage-field">Görüntü içi yatay konum
          <input type="range" min={0} max={100} step={1} value={Math.round(crop.center[0])}
            onChange={event=>changeCrop(0,event.currentTarget.valueAsNumber)} />
        </label>
        <label className="aura-stage-field">Görüntü içi dikey konum
          <input type="range" min={0} max={100} step={1} value={Math.round(crop.center[1])}
            onChange={event=>changeCrop(1,event.currentTarget.valueAsNumber)} />
        </label>
        <button type="button" className="astral-pill" onClick={()=>{
          releaseDrag();setCrop(current=>({...current,center:[50,50]}));
        }}>İki görüntüyü ortala</button>
      </>}
    </div>
    <p className="character-angle-gesture-tip">Bir ayrıntıya çift tıklayarak yaklaş. Yakın görünümü sürükleyebilir veya konum çubuklarıyla gezebilirsin.</p>
    <div role="group" aria-label="Açıya hızlı geç" className="character-angle-switch">
      {([["front","Ön açı"],["quarter","Üç çeyrek açı"],["both","İki açı"]] as const).map(([id,title])=>
        <button key={id} type="button" className="astral-pill" aria-controls={viewportId}
          aria-pressed={shown===id} onClick={()=>chooseView(id)}>{title}</button>)}
    </div>
    <div className="character-angle-grid" ref={layout} id={viewportId}>
      {urls&&([["front","Ön"],["quarter","Üç çeyrek"]] as const).filter(([id])=>shown==="both"||shown===id)
        .map(([id,title]:readonly [ViewportAngle,string])=><figure key={id}>
          <div className="character-angle-viewport" data-enlarged={crop.zoom>1||undefined}
            data-dragging={dragging||undefined} style={{aspectRatio:`${front.width} / ${front.height}`}}
            onPointerDown={pointerStart} onPointerMove={pointerMove} onPointerUp={pointerEnd}
            onPointerCancel={pointerEnd} onLostPointerCapture={pointerEnd}
            onDoubleClick={event=>{
              const point=detailFramePoint(event.currentTarget.getBoundingClientRect(),[event.clientX,event.clientY]);
              if(!point)return;
              releaseDrag();
              setCrop(current=>zoomDetailAt(current,current.zoom===1?2:current.zoom===2?3:1,point));
            }}>
            <img src={urls[id]} alt={label+" · "+title+" · seçili sabit görüntü"}
              width={front.width} height={front.height} draggable={false}
              style={{transform:`scale(${crop.zoom}) translate(${x.translate}%,${y.translate}%)`}} />
          </div>
          <figcaption>{title} · {front.width} × {front.height} piksel</figcaption>
        </figure>)}
    </div>
  </section>;
}
