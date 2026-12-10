import {useId,useLayoutEffect,useRef,useState} from "react";
import {DERIN_PAIR_FILE, expressionCrop, expressionFocus, inspectDerinExpressionStills, inspectDerinPairReceipt,
  type ExpressionPair,type ExpressionPairReceipt,type ExpressionPane} from "../spatial/derinExpressionPair";
import type {CharacterArtifactReceipt,CharacterArtifactReview} from "../spatial/singleCharacterArtifactReview";
import "./localDerinExpressionPair.css";

type Base={primary:CharacterArtifactReceipt; proof:CharacterArtifactReview; label:string};

export default function LocalDerinExpressionPair(props:Base) {
  const [open,setOpen]=useState(false);
  const control=useRef<HTMLButtonElement>(null);
  const id=useId();
  if(props.primary.actor!=="derin-kurgu") return null;
  return <section aria-label="Derin’in iki yerel ifadesi" className="story-mouth-followup-fields">
    <button type="button" className="astral-pill" ref={control} aria-expanded={open} aria-controls={open?id:undefined}
      onClick={()=>setOpen(!open)}>Önceki ve yeni ifadeyi karşılaştır</button>
    {open&&<ExpressionEditor key={props.primary.sha} {...props} id={id} close={()=>{
      setOpen(false);
      control.current?.focus();
    }}/>}
  </section>;
}

type Selections={oldRest:File|null;oldPose:File|null;newPose:File|null};
const empty:Selections={oldRest:null,oldPose:null,newPose:null};
const labels={
  oldRest:"Önceki teslimin nötr karakter.png dosyası",
  oldPose:"Önceki teslimin ifade.png dosyası",
  newPose:"Seçili teslimin ifade.png dosyası",
};

function ExpressionEditor({primary,proof,label,id,close}:Base&{id:string;close:()=>void}){
  const [report,setReport]=useState<File|null>(null);
  const [pin,setPin]=useState("");
  const [receipt,setReceipt]=useState<ExpressionPairReceipt|null>(null);
  const [selected,setSelected]=useState<Selections>(empty);
  const [pair,setPair]=useState<ExpressionPair|null>(null);
  const [status,setStatus]=useState<"report"|"stills"|"">("");
  const [error,setError]=useState("");
  const first=useRef<HTMLInputElement>(null);
  const lifecycle=useRef({serial:0,pending:false});
  useLayoutEffect(()=>{first.current?.focus();return()=>{lifecycle.current.serial++;};},[]);

  function reset(clearReceipt:boolean){
    lifecycle.current.serial++;
    lifecycle.current.pending=false;
    setStatus("");
    setPair(null);
    setError("");
    if(clearReceipt){setReceipt(null);setSelected(empty);}
  }
  async function check(kind:"report"|"stills"){
    if(lifecycle.current.pending)return;
    const {oldRest,oldPose,newPose}=selected;
    if(kind==="report"? !report||!pin.trim() : !receipt||!oldRest||!oldPose||!newPose)return;
    reset(kind==="report");
    const number=lifecycle.current.serial;
    const active=()=>lifecycle.current.serial===number;
    lifecycle.current.pending=true;
    setStatus(kind);
    try {
      if(kind==="report" && report){
        const validated=await inspectDerinPairReceipt(report,pin,primary,proof,active);
        if(active())setReceipt(validated);
      }else if(receipt&&oldRest&&oldPose&&newPose){
        const checked=await inspectDerinExpressionStills({oldRest,oldPose,newPose},receipt,proof,active);
        if(active())setPair(checked);
      }
    }catch(cause){if(active())setError(cause instanceof Error?cause.message:"Yerel ifade görüntüleri karşılaştırılamadı.");}
    finally{if(active()){setStatus("");lifecycle.current.pending=false;}}
  }

  return <div id={id} className="story-mouth-followup-fields" onKeyDown={e=>{
    if(e.key==="Escape"&&!e.defaultPrevented){e.preventDefault();e.stopPropagation();close();}
  }}>
    <h6>{label}: aynı nötr görüntüde iki ifade</h6>
    <p>Bu bölüm yerel PNG’leri açar. Kamera, aydınlatma, mimik açısı veya üretim yönteminin
      aynı olduğunu doğrulamaz.</p>
    <button type="button" className="astral-pill" onClick={close}>İfade karşılaştırmasını kapat</button>
    <label className="aura-stage-field">Yerel ifade karşılaştırma bildirimi
      <input ref={first} type="file" accept=".json,application/json" onChange={event=>{
        reset(true);setReport(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
      }}/>
    </label>
    <p><code>{DERIN_PAIR_FILE}</code> dosyasını ve ayrıca kaydettiğin izini kullan.</p>
    <label className="aura-stage-field">İfade karşılaştırmasının kayıtlı izi
      <input autoComplete="off" spellCheck={false} maxLength={70} value={pin} onChange={event=>{
        reset(true);setPin(event.currentTarget.value);
      }}/>
    </label>
    <button type="button" className="astral-pill" disabled={!report||!pin.trim()} aria-disabled={Boolean(status)||undefined}
      onClick={()=>void check("report")}>İfade bildirimini karşılaştır</button>
    {receipt&&<>
      <p role="status">İfade bildirimi seçili teslimle eşleşti; üç yerel PNG henüz denetlenmedi.</p>
      {(Object.keys(labels) as (keyof Selections)[]).map(key=><label key={key} className="aura-stage-field">
        {labels[key]}
        <input type="file" accept=".png,image/png" onChange={event=>{
          const file=event.currentTarget.files?.[0]??null;
          reset(false);setSelected(state=>({...state,[key]:file}));event.currentTarget.value="";
        }}/>
      </label>)}
      <button type="button" className="astral-pill"
        disabled={!selected.oldRest||!selected.oldPose||!selected.newPose} aria-disabled={Boolean(status)||undefined}
        onClick={()=>void check("stills")}>Üç ifade inceleme dosyasını denetle</button>
    </>}
    {status&&<p role="status">{status==="report"?"İfade bildiriminin izi hesaplanıyor…":"Nötr ve ifade pikselleri çözülüyor…"}</p>}
    {error&&<p role="alert">{error}</p>}
    {pair&&<ExpressionView label={label} pair={pair}/>}
  </div>;
}

function ExpressionView({label,pair}:{label:string;pair:ExpressionPair}) {
  const [urls,setUrls]=useState<readonly [string,string]|null>(null);
  const [pane,setPane]=useState<ExpressionPane>("onceki");
  const [zoom,setZoom]=useState<1|2|3>(1);
  const [x,setX]=useState(50),[y,setY]=useState(50);
  useLayoutEffect(()=>{
    const a=URL.createObjectURL(pair.previous),b=URL.createObjectURL(pair.candidate);
    setUrls([a,b]);
    return ()=>{URL.revokeObjectURL(a);URL.revokeObjectURL(b);};
  },[pair]);
  const projection=expressionCrop(zoom,x,y);
  const changeZoom=(value:string)=>{
    const amount=Number(value)===3?3:Number(value)===2?2:1;
    setZoom(amount);
    if(amount===1){setX(50);setY(50);}
  };
  return <section aria-label="İki doğrulanmış yerel ifade görüntüsü" className="derin-expression-verified">
    <p role="status">Nötr pikseller birebir aynı; iki ifade görüntüsünün pikselleri farklı.</p>
    <p>Önceki ve yeni kareyi incele. Eş kamera veya eş ifade açısı garantisi yok.</p>
    <p>Bir noktaya çift tıklayarak yaklaş. Bir kadraj odaktayken ok tuşları iki görüntüyü birlikte kaydırır.</p>
    <div role="group" aria-label="Karşılaştırılan ifadeyi seç">
      {([["onceki","Önceki ifade"],["sonraki","Yeni ifade"],["ikisi","İki ifade"]] as const).map(([key,title])=>
        <button key={key} type="button" className="astral-pill" aria-pressed={pane===key}
          onClick={()=>setPane(key)}>{title}</button>)}
    </div>
    <div className="derin-expression-grid" data-pair={pane==="ikisi"?"two":"one"}>
      {urls&&([["onceki","Önceki",urls[0]],["sonraki","Yeni",urls[1]]] as const)
       .filter(([name])=>pane===name||pane==="ikisi").map(([name,narration,url])=>
        <figure key={name}>
          <div className="derin-expression-viewport" style={{aspectRatio:pair.width+"/"+pair.height}} tabIndex={0}
            aria-label={narration+" ifade kadrajı"}
            onDoubleClick={e=>{
              const rect=e.currentTarget.getBoundingClientRect();
              if(rect.width<=0||rect.height<=0)return;
              const focal=expressionFocus((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height,x,y,zoom);
              setZoom(focal.zoom);setX(focal.x);setY(focal.y);
            }}
            onKeyDown={e=>{
              if(zoom===1||e.altKey||e.ctrlKey||e.metaKey)return;
              const d=e.shiftKey?15:5;
              const clamp=(n:number)=>Math.min(100,Math.max(0,n));
              if(e.key==="ArrowLeft")setX(n=>clamp(n-d));
              else if(e.key==="ArrowRight")setX(n=>clamp(n+d));
              else if(e.key==="ArrowUp")setY(n=>clamp(n-d));
              else if(e.key==="ArrowDown")setY(n=>clamp(n+d));
              else return;
              e.preventDefault();e.stopPropagation();
            }}>
            <img src={url} alt={label+" · "+narration+" yerel ifade"} width={pair.width} height={pair.height}
              style={{transform:`scale(${projection.scale}) translate(${projection.left}%, ${projection.top}%)`}} />
          </div>
          <figcaption>{narration} ifade · {pair.width} × {pair.height} piksel</figcaption>
        </figure>)}
    </div>
    <label>İfadelerin yakınlaştırması
      <select aria-label="İfadelerin yakınlaştırması" value={zoom} onChange={event=>changeZoom(event.target.value)}>
        <option value="1">Tam görüntü</option><option value="2">2 kat</option><option value="3">3 kat</option>
      </select>
    </label>
    <label>İfadelerin yatay konumu: %{x}
      <input type="range" min={0} max={100} disabled={zoom===1} value={x} onChange={e=>setX(Number(e.target.value))}/>
    </label>
    <label>İfadelerin dikey konumu: %{y}
      <input type="range" min={0} max={100} disabled={zoom===1} value={y} onChange={e=>setY(Number(e.target.value))}/>
    </label>
    <button type="button" className="astral-pill" onClick={()=>{setX(50);setY(50);}}>İfadeleri ortala</button>
  </section>;
}
