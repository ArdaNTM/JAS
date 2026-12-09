import {useId,useLayoutEffect,useRef,useState,type ChangeEvent} from "react";
import {
  CHARACTER_REVIEW_FILE,inspectCharacterStillRevision,inspectCharacterStillRevisionReceipt,
  characterAngleWindow,type CharacterArtifactReceipt,type CharacterArtifactReview,
  type CharacterStillRevision,type CharacterAngleZoom,
} from "../spatial/singleCharacterArtifactReview";
import {
  CHARACTER_DETAIL_HOME,setDetailPosition,zoomDetailAt,
} from "../spatial/characterDetailViewport";
import "./localSingleCharacterAngleReview.css";

type ReviewSelection={receipt:CharacterArtifactReceipt;primary:CharacterArtifactReview;label:string};
type Action="receipt"|"still";

export default function LocalCharacterRevisionReview(selection:ReviewSelection){
  const [open,setOpen]=useState(false);
  const opener=useRef<HTMLButtonElement>(null);
  const id=useId();
  return <section aria-label="Tek karakterin görsel sürümleri" className="story-mouth-followup-fields">
    <button ref={opener} type="button" className="astral-pill" aria-expanded={open} aria-controls={open?id:undefined}
      onClick={()=>setOpen(value=>!value)}>Görsel düzeltmeyi kıyasla</button>
    {open&&<ReadRevision {...selection} id={id} close={()=>{
      setOpen(false);
      opener.current?.focus();
    }}/>}
  </section>;
}

function ReadRevision({receipt,primary,label,id,close}:ReviewSelection&{id:string;close:()=>void;}){
  const [manifest,setManifest]=useState<File|null>(null);
  const [pin,setPin]=useState("");
  const [candidate,setCandidate]=useState<CharacterArtifactReceipt|null>(null);
  const [png,setPng]=useState<File|null>(null);
  const [revision,setRevision]=useState<CharacterStillRevision|null>(null);
  const [busy,setBusy]=useState<Action|null>(null);
  const [error,setError]=useState("");
  const inputRef=useRef<HTMLInputElement>(null);
  const guard=useRef({serial:0,running:false});
  useLayoutEffect(()=>{
    inputRef.current?.focus();
    return ()=>{guard.current.serial++;};
  },[]);

  function reset(newReceipt:boolean){
    guard.current.serial++;
    guard.current.running=false;
    setBusy(null);
    setError("");
    setRevision(null);
    if(newReceipt){setCandidate(null);setPng(null);}
  }

  function selected(event:ChangeEvent<HTMLInputElement>,action:Action){
    const picked=event.currentTarget.files?.[0]??null;
    event.currentTarget.value="";
    reset(action==="receipt");
    if(action==="receipt")setManifest(picked);
    else setPng(picked);
  }

  async function check(action:Action){
    if(guard.current.running||action==="receipt"&&(!manifest||!pin.trim())||action==="still"&&(!candidate||!png))return;
    reset(action==="receipt");
    const serial=guard.current.serial;
    const active=()=>guard.current.serial===serial;
    guard.current.running=true;
    setBusy(action);
    try {
      if(action==="receipt"&&manifest){
        const verified=await inspectCharacterStillRevisionReceipt(manifest,pin,receipt,primary,active);
        if(active())setCandidate(verified);
      }else if(candidate&&png){
        const verified=await inspectCharacterStillRevision(png,candidate,receipt,primary,active);
        if(active())setRevision(verified);
      }
    }catch(cause){
      if(active())setError(cause instanceof Error?cause.message:"Yerel görsel düzeltme açılamadı.");
    }finally{
      if(active()){guard.current.running=false;setBusy(null);}
    }
  }

  return <div id={id} className="character-angle-review">
    <p>Önceki ve sonraki sabit görüntüyü aynı çerçevede incele. Kameranın, ışığın veya kadrajın aynı olduğunu AURA doğrulamaz.</p>
    <p>Burada yalnız sonraki PNG doğrulanır. Yeni Blender ve GLB dosyaları açılmaz; görselin bu modellerden geldiği kanıtlanmaz.</p>
    <button type="button" className="astral-pill" onClick={close}>Görsel sürüm kıyaslamasını kapat</button>
    <label className="aura-stage-field">Sonraki teslimin yerel bildirimi
      <input ref={inputRef} type="file" accept=".json,application/json" onChange={event=>selected(event,"receipt")}/>
    </label>
    <p>Sonraki paketteki <code>{CHARACTER_REVIEW_FILE}</code> dosyasını ve ayrıca kaydettiğin izini seç.</p>
    <label className="aura-stage-field">Sonraki bildirimin kayıtlı izi
      <input value={pin} maxLength={70} autoComplete="off" spellCheck={false} onChange={event=>{
        reset(true);
        setPin(event.currentTarget.value);
      }}/>
    </label>
    <button type="button" className="astral-pill" disabled={!manifest||!pin.trim()} aria-disabled={Boolean(busy)||undefined}
      onClick={()=>void check("receipt")}>Sonraki bildirimi karşılaştır</button>
    {candidate&&<>
      <p role="status">Sonraki bildirim aynı karakter ve öyküyle eşleşti. Dosya henüz karşılaştırılmadı.</p>
      <label className="aura-stage-field">Sonraki teslimin yerel PNG’si
        <input type="file" accept=".png,image/png" onChange={event=>selected(event,"still")}/>
      </label>
      <button type="button" className="astral-pill" disabled={!png} aria-disabled={Boolean(busy)||undefined}
        onClick={()=>void check("still")}>Sonraki PNG’yi doğrula</button>
    </>}
    {busy&&<p role="status">Seçili yerel dosya inceleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {revision&&<RevisionFrame label={label} primary={primary} revision={revision}/>}
  </div>;
}

function RevisionFrame({label,primary,revision}:{
  label:string;primary:CharacterArtifactReview;revision:CharacterStillRevision;
}){
  const [version,setVersion]=useState<"before"|"after">("before");
  const [crop,setCrop]=useState(CHARACTER_DETAIL_HOME);
  const frameId=useId();
  const [images,setImages]=useState<Readonly<{before:string;after:string}>|null>(null);
  useLayoutEffect(()=>{
    const before=URL.createObjectURL(primary.shot),after=URL.createObjectURL(revision.shot);
    setImages({before,after});
    return ()=>{URL.revokeObjectURL(before);URL.revokeObjectURL(after);};
  },[primary,revision]);
  const [x,y]=crop.center.map(pos=>characterAngleWindow(crop.zoom,pos));
  const title=version==="before"?"Önceki sürüm":"Sonraki sürüm";
  return <section aria-label="Önceki ve sonraki yerel görsel" className="character-angle-review">
    <p role="status">İki sürümün PNG izleri eşleşti; seçilen görüntülerin pikselleri farklı.</p>
    <details>
      <summary>Karşılaştırılan yerel bildirim izleri</summary>
      <dl className="character-revision-identities">
        <dt>Önceki bildirim</dt><dd><code>{revision.baseline}</code></dd>
        <dt>Sonraki bildirim</dt><dd><code>{revision.candidate}</code></dd>
      </dl>
    </details>
    <div className="character-angle-options">
      <label className="aura-stage-field">Sürüm karşılaştırma yakınlaştırması
        <select value={crop.zoom} onChange={event=>{
          const value=Number(event.currentTarget.value);
          if(value===1||value===2||value===3)setCrop(current=>zoomDetailAt(current,value as CharacterAngleZoom));
        }}>{([1,2,3] as const).map(value=><option key={value} value={value}>{value}×</option>)}</select>
      </label>
      {crop.zoom>1&&([
        [0,"Sürüm kıyaslamasında yatay konum"],
        [1,"Sürüm kıyaslamasında dikey konum"],
      ] as const).map(([axis,name])=><label key={axis} className="aura-stage-field">{name}
        <input type="range" min={0} max={100} value={Math.round(crop.center[axis])} onChange={event=>{
          const position=event.currentTarget.valueAsNumber;
          setCrop(current=>setDetailPosition(current,axis,position));
        }}/>
      </label>)}
    </div>
    <div role="group" aria-label="Aynı çerçevede sürüm seç" className="character-angle-switch">
      <button type="button" className="astral-pill" aria-pressed={version==="before"} aria-controls={frameId}
        onClick={()=>setVersion("before")}>Önceki</button>
      <button type="button" className="astral-pill" aria-pressed={version==="after"} aria-controls={frameId}
        onClick={()=>setVersion("after")}>Sonraki</button>
    </div>
    <figure id={frameId} className="character-revision-frame">
      <div className="character-angle-viewport" style={{aspectRatio:`${revision.width} / ${revision.height}`}}>
        {images&&<img src={images[version]} alt={label+" · "+title+" · seçili sabit görüntü"}
          width={revision.width} height={revision.height} draggable={false}
          style={{transform:`scale(${crop.zoom}) translate(${x.translate}%,${y.translate}%)`}}/>}
      </div>
      <figcaption>{title} · {revision.width} × {revision.height} piksel</figcaption>
    </figure>
  </section>;
}
