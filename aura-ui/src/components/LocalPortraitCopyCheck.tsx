import {useEffect,useRef,useState} from "react";
import {compareSelectedPortraitCopies,completePortraitCopyObservation,mergePortraitCopySnapshot,type PortraitCopySnapshot,type PortraitProductionProof} from "../spatial/storyPortraitProduction";

const labels={aynı:"Makbuzla aynı","farklı":"Makbuzdan farklı","seçilmedi":"Seçilmedi"};

export default function LocalPortraitCopyCheck({proof,onObservation}:{proof:PortraitProductionProof;
  onObservation?:(observed:PortraitProductionProof|null)=>void}) {
  const input=useRef<HTMLInputElement|null>(null);
  const current=useRef<AbortController|null>(null);
  const [snapshot,setSnapshot]=useState<PortraitCopySnapshot|null>(null);
  const results=snapshot?.proof===proof?snapshot.rows:null;
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");

  function forget(){
    current.current?.abort();
    current.current=null;
    onObservation?.(null);
    setSnapshot(null);
    setError("");
    setBusy(false);
    if(input.current)input.current.value="";
  }
  useEffect(()=>{
    // New receipt: drop old labels and pending work even when this component
    // remains mounted. The render also checks exact current proof identity.
    setSnapshot(null);
    setError("");
    setBusy(false);
    return ()=>{current.current?.abort();current.current=null;};
  },[proof]);

  async function check(copies:File[]){
    current.current?.abort();
    setError("");
    onObservation?.(null);
    const ticket=new AbortController();
    current.current=ticket;
    setBusy(true);
    try {
      const observed=await compareSelectedPortraitCopies(proof,copies,ticket.signal);
      if (current.current===ticket) {
        setSnapshot(prior=>mergePortraitCopySnapshot(proof,prior,observed));
        if(completePortraitCopyObservation(proof,observed))onObservation?.(proof);
      }
    } catch (reason) {
      if (current.current===ticket) setError(reason instanceof Error?reason.message:"Seçilen yerel dosyalar okunamadı.");
    } finally {
      if (current.current===ticket) { current.current=null;setBusy(false); }
    }
  }

  const matched=results?.filter(item=>item.state==="aynı").length??0;
  const changed=results?.filter(item=>item.state==="farklı").length??0;
  const missing=results?.filter(item=>item.state==="seçilmedi").length??0;
  return <section aria-label="Yerel paket kopyalarını karşılaştır">
    <h6>Yerel dosyaları makbuzla karşılaştır</h6>
    <p>Dosyaları ayrı ayrı da seçebilirsin. Bu makbuz açıkken yalnız her dosyanın son karşılaştırma sonucu saklanır;
      seçimi temizlemek bütün sonuçları siler. Dosya yüklenmez; üretim başlamaz.</p>
    <input ref={input} hidden type="file" multiple accept=".blend,.glb,.json" disabled={busy}
      aria-label="Makbuzla karşılaştırılacak yerel dosyaları seç" onChange={event=>{
        const copies=Array.from(event.currentTarget.files??[]);
        event.currentTarget.value="";
        if(copies.length)void check(copies);
      }}/>
    <div className="aura-portrait-actions">
      <button type="button" className="astral-pill" disabled={busy} onClick={()=>input.current?.click()}>
        Makbuzdaki dosyalardan seç
      </button>
      {(busy||results||error)&&<button type="button" className="astral-pill" onClick={forget}>Dosya seçimini temizle</button>}
    </div>
    <p role="status">{busy?"Seçilen yerel dosya izleri hesaplanıyor…":results
      ? (!changed&&!missing?"Makbuzdaki bütün dosyalar seçildikleri anda bayt düzeyinde aynıydı."
        :`${matched} aynı, ${changed} farklı, ${missing} seçilmedi. Bütün paket eşleşmiş sayılmaz.`) : ""}</p>
    {error&&<p role="alert">{error}</p>}
    {results&&<dl className="aura-stage-receipt">{results.map(entry=>
      <div key={entry.name}><dt><code>{entry.name}</code></dt><dd>{labels[entry.state]}</dd></div>)}</dl>}
  </section>;
}
