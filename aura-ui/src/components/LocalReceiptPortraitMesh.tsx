import {useEffect,useId,useRef,useState} from "react";
import ReceiptPortraitSurfaceView,{ReceiptPortraitSurfaceSupport} from "./ReceiptPortraitSurfaceView";
import {
  inspectReceiptNativePortraitGlb,portraitMeshView,portraitMeshProjector,NATIVE_PORTRAIT_GLB_MAX,
  type NativePortraitMeshInspection,type NativePortraitView,
} from "../spatial/receiptNativePortraitGlb";
import type {PortraitProductionProof,PortraitProductionSelection} from "../spatial/storyPortraitProduction";
import "./localReceiptPortraitMesh.css";

type Props=Readonly<{selection:PortraitProductionSelection;proof:PortraitProductionProof}>;

export default function LocalReceiptPortraitMesh({selection,proof}:Props){
  const [open,setOpen]=useState(false);
  const control=useRef<HTMLButtonElement>(null);
  const panel=useId();
  return <section className="receipt-native-mesh" aria-label="Makbuzdaki tek karakteri teknik olarak aç">
    <h6>Doğrulanan karakterin ağ görünümü</h6>
    <p>Bu bölüm seçili karakterin yerel GLB’sini okur. Doku, cilt, animasyon ve görsel gerçekçilik göstermez.
      Diğer karakterleri, mekânı veya Blender’ı açmaz.</p>
    <p>Makbuzdaki kopyaları yeniden seçersen açık ağ görünümü temizlenir.</p>
    <button className="astral-pill" type="button" ref={control}
      aria-expanded={open} aria-controls={open?panel:undefined}
      onClick={()=>setOpen(value=>!value)}>
      {open?"Karakter ağ görünümünü kapat":"Karakter ağ görünümünü aç"}
    </button>
    {open&&<ReceiptMeshEditor key={proof.manifest} id={panel} selection={selection} proof={proof}
      close={()=>{setOpen(false);control.current?.focus();}}/>}
  </section>;
}

type Binding=Pick<Props,"selection"|"proof">;
function ReceiptMeshEditor({id,selection,proof,close}:Binding&{id:string;close:()=>void}){
  const scope=useRef<HTMLInputElement>(null);
  const generation=useRef<AbortController|null>(null);
  const [result,setResult]=useState<Readonly<{binding:Binding;mesh:NativePortraitMeshInspection}>|null>(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const visible=result?.binding.proof===proof&&result.binding.selection===selection?result.mesh:null;
  function clear(){
    generation.current?.abort();
    generation.current=null;
    setResult(null);
    setBusy(false);
    setMessage("");
  }
  useEffect(()=>{
    scope.current?.focus();
    return ()=>{generation.current?.abort();generation.current=null;};
  },[selection,proof]);
  async function check(file:File){
    clear();
    const ticket=new AbortController();
    generation.current=ticket;
    setBusy(true);
    try{
      const mesh=await inspectReceiptNativePortraitGlb(file,selection,proof,ticket.signal);
      if(generation.current===ticket)setResult({binding:{selection,proof},mesh});
    }catch(error){
      if(generation.current===ticket)setMessage(error instanceof Error?error.message:"Yerel karakter açılmadı.");
    }finally{
      if(generation.current===ticket){generation.current=null;setBusy(false);}
    }
  }
  return <div id={id} className="receipt-native-mesh-editor">
    <label className="aura-stage-field">Doğrulanan makbuzdaki karakter GLB’si
      <input ref={scope} type="file" accept=".glb,model/gltf-binary"
        onChange={event=>{
          const file=event.currentTarget.files?.[0];
          event.currentTarget.value="";
          if(file)void check(file);
        }}/>
    </label>
    <p>Yalnız <code>{`karakter-${selection.actor}.glb`}</code> dosyasını seç. En fazla {
      Math.floor(NATIVE_PORTRAIT_GLB_MAX/1_000_000)} MB. Ağ görünümü tarayıcıda hesaplanır; dosya gönderilmez.</p>
    <div className="receipt-native-mesh-actions">
      <button className="astral-pill" type="button" onClick={close}>Yerel ağ incelemesini kapat</button>
      {(busy||visible||message)&&<button className="astral-pill" type="button"
        onClick={()=>{clear();scope.current?.focus();}}>Yerel ağ seçimini temizle</button>}
    </div>
    {busy&&<p role="status">Makbuz izi ve seçilen geometri denetleniyor…</p>}
    {message&&<p role="alert">{message}</p>}
    {visible&&<MeshSummary mesh={visible} />}
  </div>;
}

const numberFormat=new Intl.NumberFormat("tr-TR",{maximumFractionDigits:3});
function MeshSummary({mesh}:{mesh:NativePortraitMeshInspection}){
  const [view,setView]=useState<NativePortraitView>(()=>portraitMeshView(0,1));
  const help=useId(),modeId=useId();
  const [mode,setMode]=useState<"wire"|"surface">("wire");
  return <section aria-label="Tek karakterin doğrulanan GLB ağı" className="receipt-native-mesh-summary">
    <p role="status">GLB’nin baytları bu makbuzla aynı. Seçili karakterin nötr geometri ağı açıldı.</p>
    <dl className="aura-stage-receipt">
      <dt>Bu GLB’nin izi</dt><dd><code>{mesh.assetSha}</code></dd>
      <dt>Ağ / üçgen / köşe kaydı</dt><dd>{[mesh.meshes,mesh.triangles,mesh.vertices].map(x=>numberFormat.format(x)).join(" / ")}</dd>
      <dt>Dışa aktarımda bildirilen iskelet noktası sayısı</dt><dd>{numberFormat.format(mesh.joints)}</dd>
      <dt>Bir yüzeydeki en fazla ifade kanalı</dt><dd>{numberFormat.format(mesh.expressionTargetCount)}</dd>
      <dt>Dışa aktarılan nötr ağın kutusu (glTF birimi)</dt><dd>{[mesh.width,mesh.height,mesh.depth].map(x=>numberFormat.format(x)).join(" × ")}</dd>
    </dl>
    <fieldset className="receipt-native-surface-choice">
      <legend>Yerel GLB görünümü</legend>
      <label><input type="radio" name={modeId} checked={mode==="wire"} onChange={()=>setMode("wire")}/> Tel kafes</label>
      <label><input type="radio" name={modeId} checked={mode==="surface"} disabled={mesh.surface.state!=="ready"}
        onChange={()=>setMode("surface")}/> Yüzey taban renkleri</label>
    </fieldset>
    <ReceiptPortraitSurfaceSupport inspection={mesh.surface}/>
    {mode==="surface"&&mesh.surface.state==="ready"?<ReceiptPortraitSurfaceView
      inspection={mesh.surface} points={mesh.points} view={view}/>:
      <figure><MeshCanvas mesh={mesh} view={view}/>
        <figcaption>Geometrinin örneklenmiş çizgileri. Bu bir Blender yüz ifadesi testi değildir.</figcaption>
      </figure>}
    <p id={help}>Yön ve yakınlık yalnız bu ekrandaki teknik görünümü değiştirir.</p>
    <div className="receipt-native-mesh-controls" aria-describedby={help}>
      <label>Yön ({view.yaw}°)<input value={view.yaw} type="range" min={-90} max={90} step={3}
        aria-label="Yerel karakter ağının yönü"
        onChange={event=>setView(portraitMeshView(event.currentTarget.valueAsNumber,view.zoom))}/></label>
      <label>Yakınlık ({Math.round(view.zoom*100)}%)<input value={view.zoom} type="range" min={.7} max={1.7} step={.05}
        aria-label="Yerel karakter ağının yakınlığı"
        onChange={event=>setView(portraitMeshView(view.yaw,event.currentTarget.valueAsNumber))}/></label>
      <button className="astral-pill" type="button" onClick={()=>setView(portraitMeshView(0,1))}>Ağı ön görünüme al</button>
    </div>
  </section>;
}

function MeshCanvas({mesh,view}:{mesh:NativePortraitMeshInspection;view:NativePortraitView}){
  const surface=useRef<HTMLCanvasElement>(null);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    const canvas=surface.current;
    const context=canvas?.getContext("2d");
    if(!canvas||!context){setUnavailable(true);return;}
    setUnavailable(false);
    let frame=0;
    function draw(){
      if(!canvas||!context)return;
      const css=canvas.getBoundingClientRect();
      const dpr=Number.isFinite(window.devicePixelRatio)?Math.min(1.75,Math.max(1,window.devicePixelRatio)):1;
      const width=Math.max(16,Math.min(980,Math.round(css.width*dpr)));
      const height=Math.max(16,Math.min(680,Math.round(css.height*dpr)));
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==height)canvas.height=height;
      const project=portraitMeshProjector(view,Math.min(width,height));
      context.clearRect(0,0,width,height);
      context.fillStyle="#101e29";
      context.fillRect(0,0,width,height);
      context.lineWidth=Math.max(.65,dpr*.55);
      context.strokeStyle="#6cd9de";
      context.globalAlpha=.72;
      context.beginPath();
      for(let i=0;i<mesh.points.length;i+=9){
        for(let vertex=0;vertex<3;vertex++){
          const base=i+vertex*3;
          const [x,y]=project([mesh.points[base],mesh.points[base+1],mesh.points[base+2]]);
          if(vertex===0)context.moveTo(width/2+x,height/2+y);
          else context.lineTo(width/2+x,height/2+y);
        }
        context.closePath();
      }
      context.stroke();
      context.globalAlpha=1;
    }
    function queue(){cancelAnimationFrame(frame);frame=requestAnimationFrame(draw);}
    const watch=typeof ResizeObserver==="function"?new ResizeObserver(queue):null;
    watch?.observe(canvas);
    queue();
    return ()=>{cancelAnimationFrame(frame);watch?.disconnect();};
  },[mesh,view]);
  return <><canvas ref={surface} role="img" aria-label="Seçili karakterin yerel tel kafes çizimi"/>
    {unavailable&&<p role="status">Bu ortam çizimi açamadı. Doğrulanan ağ sayıları kullanılabilir.</p>}</>;
}
