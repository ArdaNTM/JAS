import {useId,useLayoutEffect,useRef,useState} from "react";
import {
  CHARACTER_ANGLE_REVIEW_FILE,CHARACTER_SECOND_ANGLE_FILE,characterAngleWindow,
  inspectCharacterAngleReceipt,inspectCharacterSecondAngle,
  type CharacterAngleReceipt,type CharacterAngleReview,type CharacterAngleZoom,
  type CharacterArtifactReceipt,type CharacterArtifactReview,
} from "../spatial/singleCharacterArtifactReview";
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

const views=[["both","İki açı"],["front","Ön"],["quarter","Üç çeyrek"]] as const;
type ImageView=typeof views[number][0];
function Angles({front,second,label}:{front:CharacterArtifactReview;second:CharacterAngleReview;label:string}){
  const [view,setView]=useState<ImageView>("both");
  const [zoom,setZoom]=useState<CharacterAngleZoom>(1);
  const [center,setCenter]=useState([50,50]);
  const [urls,setUrls]=useState<Readonly<{front:string;quarter:string}>|null>(null);
  useLayoutEffect(()=>{
    const frontUrl=URL.createObjectURL(front.shot),sideUrl=URL.createObjectURL(second.shot);
    setUrls({front:frontUrl,quarter:sideUrl});
    return ()=>{URL.revokeObjectURL(frontUrl);URL.revokeObjectURL(sideUrl);};
  },[front,second]);
  const [x,y]=center.map(value=>characterAngleWindow(zoom,value));
  return <section aria-label="Aynı teslimde iki yerel açı" className="character-angle-review">
    <p role="status">İki seçili görüntü aynı yerel teslimde. PNG izleri eşleşti; pikseller birebir aynı değil.</p>
    <p>İki görüntü aynı oranda büyütülür. Kadrajlar tarayıcıda otomatik hizalanmaz; bu bir 3B model görünümü değildir.</p>
    <div className="character-angle-options">
      <label className="aura-stage-field">Görüntülenen açı
        <select value={view} onChange={event=>{
          const option=views.find(([key])=>key===event.currentTarget.value);
          if(option)setView(option[0]);
        }}>{views.map(([key,title])=><option key={key} value={key}>{title}</option>)}</select>
      </label>
      <label className="aura-stage-field">İki açının yakınlaştırması
        <select value={zoom} onChange={event=>{
          const value=Number(event.currentTarget.value);
          if(value===1||value===2||value===3)setZoom(value);
        }}>{([1,2,3] as const).map(value=><option key={value} value={value}>{value}×</option>)}</select>
      </label>
      {zoom>1&&<>
        <label className="aura-stage-field">Görüntü içi yatay konum
          <input type="range" min={0} max={100} step={5} value={center[0]}
            onChange={event=>setCenter([event.currentTarget.valueAsNumber,center[1]])} />
        </label>
        <label className="aura-stage-field">Görüntü içi dikey konum
          <input type="range" min={0} max={100} step={5} value={center[1]}
            onChange={event=>setCenter([center[0],event.currentTarget.valueAsNumber])} />
        </label>
        <button type="button" className="astral-pill" onClick={()=>setCenter([50,50])}>İki görüntüyü ortala</button>
      </>}
    </div>
    <div className="character-angle-grid">
      {urls&&([["front","Ön"],["quarter","Üç çeyrek"]] as const).filter(([id])=>view==="both"||view===id)
        .map(([id,title])=><figure key={id}>
          <div className="character-angle-viewport" style={{aspectRatio:`${front.width} / ${front.height}`}}>
            <img src={urls[id]} alt={label+" · "+title+" · seçili sabit görüntü"}
              width={front.width} height={front.height} draggable={false}
              style={{transform:`scale(${zoom}) translate(${x.translate}%,${y.translate}%)`}} />
          </div>
          <figcaption>{title} · {front.width} × {front.height} piksel</figcaption>
        </figure>)}
    </div>
  </section>;
}
