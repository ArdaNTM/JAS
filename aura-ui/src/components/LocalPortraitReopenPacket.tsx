import {useEffect,useRef,useState} from "react";
import type {PortraitProductionProof,PortraitProductionReview,PortraitProductionSelection} from "../spatial/storyPortraitProduction";
import {
  inspectPortraitReopenFile,makePortraitReopenFile,matchesPortraitReopenSelection,
  PORTRAIT_REOPEN_FILE,type PortraitReopenPacket,
} from "../spatial/storyPortraitReopen";

export function LocalPortraitReopenExport({review,proof,copiesObserved}:{
  review:PortraitProductionReview;proof:PortraitProductionProof;copiesObserved:boolean;
}){
  const href=useRef<string|null>(null);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  function clear(){if(href.current){URL.revokeObjectURL(href.current);href.current=null;}}
  useEffect(()=>clear,[review,proof]);
  function save(){
    if(!copiesObserved)return;
    clear();setNotice("");setError("");
    try{
      const data=makePortraitReopenFile(review,proof);
      href.current=URL.createObjectURL(new Blob([data],{type:"application/json"}));
      const link=document.createElement("a");
      link.href=href.current;link.download=PORTRAIT_REOPEN_FILE;link.click();
      setNotice("Yerel dosya kaydetme isteği başlatıldı. Yeni onay verilmedi.");
    }catch{
      clear();
      setError("Yeniden açma bilgileri bu tarayıcıda kaydedilemedi.");
    }
  }
  return <section aria-label="Bu makbuzun yerel yeniden açma dosyası">
    <p>Dosya yalnız bu karakterin inceleme kimliğini ve doğrulama izlerini içerir. Kaynak baytları ve yerel dosya yolları içinde yer almaz. Dosyayı kendinde tut; üretim izni veya imzalı bir makbuz değildir.</p>
    <p>{copiesObserved?"Makbuzdaki beş dosya tek seçimde eşleşti. Bu, daha sonraki dosya değişikliklerini kapsamaz."
      :"Bu dosyayı kaydetmek için önce makbuzdaki beş yerel dosyayı birlikte seçip karşılaştır. Ayrı ayrı biriken sonuçlar yeterli değil."}</p>
    <button className="astral-pill" type="button" disabled={!copiesObserved} onClick={save}>Yeniden açma dosyasını kaydet</button>
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}

export function LocalPortraitReopenImport({selection,disabled,onSelect}:{
  selection:PortraitProductionSelection;disabled:boolean;onSelect:(packet:PortraitReopenPacket)=>void;
}){
  const [packet,setPacket]=useState<Readonly<{selection:PortraitProductionSelection;value:PortraitReopenPacket}>|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const request=useRef<AbortController|null>(null);
  const shown=packet?.selection===selection?packet.value:null;
  function clear(){
    request.current?.abort();request.current=null;
    setPacket(null);setBusy(false);setError("");
  }
  useEffect(()=>{clear();return ()=>{request.current?.abort();request.current=null;};},[selection]);
  async function check(file:File){
    if(disabled)return;
    clear();
    const ticket=new AbortController();
    request.current=ticket;
    setBusy(true);
    try{
      const value=await inspectPortraitReopenFile(file,ticket.signal);
      if(request.current!==ticket)return;
      if(!matchesPortraitReopenSelection(value,selection))throw Error(
        "Bu yeniden açma dosyası ekrandaki öykü, portre, karakter, mekân, çıktı veya üretim seçimine ait değil.");
      setPacket({selection,value});
    }catch(reason){
      if(request.current===ticket)setError(reason instanceof Error?reason.message:"Yeniden açma dosyası denetlenemedi.");
    }finally{
      if(request.current===ticket){request.current=null;setBusy(false);}
    }
  }
  return <section aria-label="Yerel portre yeniden açma dosyasını incele">
    <label>Bu seçim için yerel yeniden açma dosyası
      <input type="file" accept=".json,application/json" disabled={disabled}
        onChange={event=>{
          const file=event.currentTarget.files?.[0];
          event.currentTarget.value="";
          if(file)void check(file);
        }}/></label>
    {busy&&<p role="status">Seçilen yeniden açma dosyası yalnız bu tarayıcıda denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {shown&&<>
      <p role="status">Dosya bu kesin seçime ait. Henüz yerel inceleme veya makbuz doğrulanmadı.</p>
      <dl className="aura-stage-receipt">
        <dt>Dosyadaki yerel inceleme kimliği</dt><dd><code>{shown.inceleme_kimligi}</code></dd>
        <dt>Beklenen paket bildirimi izi</dt><dd><code>{shown.bildirim_izi}</code></dd>
      </dl>
      <button className="astral-pill" type="button" disabled={disabled} onClick={()=>{onSelect(shown);clear();}}>
        Dosyadaki kimliği yalnız makbuz için seç
      </button>
    </>}
    {(shown||busy||error)&&<button className="astral-pill" type="button" onClick={clear}>Yerel yeniden açma dosyasını bırak</button>}
  </section>;
}
