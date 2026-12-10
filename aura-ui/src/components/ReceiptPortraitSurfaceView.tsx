import {useLayoutEffect,useId,useRef,useState} from "react";
import {
  materialSwatch,rasterPortraitSurface,SURFACE_FRAME_BUDGET_MS,type PortraitMaterialInspection,type PortraitSurfaceMaterial,
} from "../spatial/receiptPortraitSurface";
import {createReceiptPortraitSurfaceSchedule,type ReceiptPortraitSurfaceSchedule} from "../spatial/receiptPortraitSurfaceSchedule";
import type {NativePortraitView} from "../spatial/receiptNativePortraitGlb";

type Ready=Extract<PortraitMaterialInspection,{state:"ready"}>;
const unsupported={
  malzeme:"Bu GLB, desteklenmeyen malzeme değerleri veya bir malzeme uzantısı kullanıyor.",
  doku:"Bu GLB’nin bir yüzeyi doku kullanıyor. Dokuyu yok sayarak bir sonuç göstermiyoruz.",
  saydamlik:"Bu GLB saydamlık veya alfa kesmesi kullanıyor; yüzey görünümü kapalı.",
  "renk-niteligi":"Bu GLB desteklenmeyen köşe renkleri kullanıyor; onları yok sayarak bir sonuç göstermiyoruz.",
} as const;
const decimal=new Intl.NumberFormat("tr-TR",{maximumFractionDigits:3});

export function ReceiptPortraitSurfaceSupport({inspection}:{inspection:PortraitMaterialInspection}){
  if(inspection.state==="ready")return null;
  return <p role="status">{unsupported[inspection.reason]} Tel kafes kullanılabilir.</p>;
}

export default function ReceiptPortraitSurfaceView({
  inspection,points,view,
}:{inspection:Ready;points:Float32Array;view:NativePortraitView}){
  const [picked,setPicked]=useState<number|null>(null);
  const title=useId();
  return <section className="receipt-native-surface" aria-label="Makbuzdaki yerel GLB yüzeyleri">
    <h6 id={title}>Yüzeylerin taban rengi</h6>
    <p>Bu bir doku veya malzeme renderı değil. Örneklenmiş ağda yalnız GLB’nin kaydettiği
      taban renkleri, varsa desteklenen köşe renkleri ve yönü gösterilir. Pürüzlülük ve metalik değerler okunur, ışığa uygulanmaz.</p>
    <SurfaceCanvas inspection={inspection} points={points} view={view} focus={picked}/>
    <label className="aura-stage-field">Vurgulanacak yerel yüzey
      <select value={picked??""} onChange={event=>{
        const choice=event.currentTarget.value;
        setPicked(choice===""?null:inspection.materials.find(match=>String(match.id)===choice)?.id??null);
      }}>
        <option value="">Tümü</option>
        {inspection.materials.map(material=>
          <option key={material.id} value={material.id}>{ordinal(material)} · {material.name}</option>)}
      </select>
    </label>
    {picked!==null&&<p role="status">Diğer yüzeyler soluk. Geometri gizlenmedi veya değiştirilmedi.</p>}
    <details>
      <summary>GLB taban renklerini ve sayısal değerleri oku ({inspection.materials.length})</summary>
      <ul className="receipt-native-swatch-list" aria-labelledby={title}>
        {inspection.materials.map(material=><MaterialDetails key={material.id} material={material}/>)}
      </ul>
    </details>
  </section>;
}
const ordinal=(material:PortraitSurfaceMaterial)=>material.id===65_535?"Varsayılan":String(material.id+1);
function MaterialDetails({material}:{material:PortraitSurfaceMaterial}){
  return <li>
    <span className="receipt-native-swatch" aria-hidden="true" style={{background:materialSwatch(material.color)}}/>
    <span><strong>{ordinal(material)} · {material.name}</strong>
      <br/>Doğrusal RGB: {material.color.map(value=>decimal.format(value)).join(" / ")}
      <br/>Pürüzlülük: {decimal.format(material.roughness)} · Metalik: {decimal.format(material.metallic)}
      <br/>Örneklenen / kaynak üçgen: {decimal.format(material.sampledTriangles)} / {decimal.format(material.triangles)}</span>
  </li>;
}

function SurfaceCanvas({points,inspection,view,focus}:{
  points:Float32Array;inspection:Ready;view:NativePortraitView;focus:number|null;
}){
  const surface=useRef<HTMLCanvasElement>(null);
  const [issue,setIssue]=useState<"ortam"|"sinir"|"dusuk"|"">("");
  const schedule=useRef<ReceiptPortraitSurfaceSchedule|null>(null);
  useLayoutEffect(()=>{
    const canvas=surface.current;
    const context=canvas?.getContext("2d");
    if(!canvas||!context){setIssue("ortam");return;}
    const current=createReceiptPortraitSurfaceSchedule({
      schedule:callback=>requestAnimationFrame(callback),
      cancel:id=>cancelAnimationFrame(id),
      measure:()=>canvas.getBoundingClientRect(),
      draw(scene,layout){
        const deadline=performance.now()+SURFACE_FRAME_BUDGET_MS;
        const frame=rasterPortraitSurface(scene.points,scene.inspection,scene.yaw,scene.zoom,
          layout.width,layout.height,scene.focus,()=>performance.now()>=deadline);
        return "reason" in frame?null:frame;
      },
      present(frame,reduced){
        if(canvas.width!==frame.width)canvas.width=frame.width;
        if(canvas.height!==frame.height)canvas.height=frame.height;
        context.putImageData(new ImageData(frame.rgba,frame.width,frame.height),0,0);
        setIssue(reduced?"dusuk":"");
      },
      clear:()=>context.clearRect(0,0,canvas.width,canvas.height),
      unavailable:()=>setIssue("sinir"),
    });
    schedule.current=current;
    const watch=typeof ResizeObserver==="function"?new ResizeObserver(current.onResize):null;
    watch?.observe(canvas);
    return ()=>{
      watch?.disconnect();
      current.dispose();
      schedule.current=null;
    };
  },[]);
  useLayoutEffect(()=>{
    schedule.current?.setScene({points,inspection,yaw:view.yaw,zoom:view.zoom,focus});
  },[points,inspection,view.yaw,view.zoom,focus]);
  return <figure>
    <canvas ref={surface} role="img" aria-label="Tek karakterin dokusuz yerel taban renkleri"/>
    <figcaption>{issue==="sinir"?"Çizim bütçesi aşıldı. Uzaklaştır veya tel kafese dön."
      :issue==="ortam"?"Çizim ortamı kullanılamıyor. Kayıtlı yüzey değerleri aşağıda okunabilir."
      :issue==="dusuk"?"Çizim bütçesi için çözünürlük azaltıldı. Gösterim dokusuz bir teknik kontroldür."
      :"Örneklenmiş, sabit ışıklı taban rengi. Blender görünümünün karşılığı değildir."}</figcaption>
  </figure>;
}
