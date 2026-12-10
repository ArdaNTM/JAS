import {useId,useLayoutEffect,useRef,useState} from "react";
import LocalSingleCharacterAngleReview from "./LocalSingleCharacterAngleReview";
import LocalCharacterRevisionReview from "./LocalCharacterRevisionReview";
import LocalInspectedDerinPreview from "./LocalInspectedDerinPreview";
import LocalDerinExpressionPair from "./LocalDerinExpressionPair";
import {eligibleDerinPreview} from "../spatial/inspectedDerinPreview";
import {CHARACTER_REVIEW_FILE,inspectCharacterArtifactReceipt,inspectCharacterArtifacts,
  selectCharacterArtifactFiles,type CharacterArtifactReceipt,type CharacterArtifactReview} from "../spatial/singleCharacterArtifactReview";

export default function LocalSingleCharacterArtifactReview({actor,label,storySha}:{
  actor:string;label:string;storySha:string;
}) {
  const [open,setOpen]=useState(false);
  const control=useRef<HTMLButtonElement>(null);
  const id=useId();
  return <section aria-label="Tek karakterin yerel dosyaları" className="story-mouth-followup-fields">
    <button type="button" className="astral-pill" ref={control} aria-expanded={open} aria-controls={open?id:undefined}
      onClick={()=>setOpen(value=>!value)}>Bir karakterin yerel teslimini incele</button>
    {open&&<ReviewEditor key={actor+":"+storySha} id={id} actor={actor} label={label} storySha={storySha}
      close={()=>{setOpen(false);control.current?.focus();}}/>}
  </section>;
}
function ReviewEditor({actor,label,storySha,id,close}:{
  actor:string;label:string;storySha:string;id:string;close:()=>void;
}) {
  const [manifest,setManifest]=useState<File|null>(null);
  const [pin,setPin]=useState("");
  const [files,setFiles]=useState<readonly File[]>([]);
  const [receipt,setReceipt]=useState<CharacterArtifactReceipt|null>(null);
  const [proof,setProof]=useState<CharacterArtifactReview|null>(null);
  const [busy,setBusy]=useState<"receipt"|"files"|"">("");
  const [error,setError]=useState("");
  const selection=useRef<HTMLInputElement>(null);
  const lease=useRef({revision:0,waiting:false});
  useLayoutEffect(()=>{selection.current?.focus();return ()=>{lease.current.revision++;};},[]);
  const interactiveFile=proof&&receipt&&eligibleDerinPreview(receipt,proof) ? files.find(file=>file.name==="karakter.glb") : undefined;
  let eligibility="";
  if(receipt&&files.length){
    try{selectCharacterArtifactFiles(files,receipt);}
    catch(reason){eligibility=reason instanceof Error?reason.message:"Yerel dosya seçimi uygun değil.";}
  }
  function invalidate(clearReceipt:boolean){
    lease.current.revision++;
    lease.current.waiting=false;
    setBusy("");setError("");setProof(null);
    if(clearReceipt){setReceipt(null);setFiles([]);}
  }
  async function check(kind:"receipt"|"files"){
    if(lease.current.waiting||kind==="receipt"&&(!manifest||!pin.trim())||kind==="files"&&(!receipt||!files.length||eligibility))return;
    invalidate(kind==="receipt");
    const revision=lease.current.revision;
    const active=()=>lease.current.revision===revision;
    lease.current.waiting=true;
    setBusy(kind);
    try {
      if(kind==="receipt"&&manifest){
        const result=await inspectCharacterArtifactReceipt(manifest,pin,actor,storySha,active);
        if(active())setReceipt(result);
      }else if(kind==="files"&&receipt){
        const result=await inspectCharacterArtifacts(files,receipt,active);
        if(active())setProof(result);
      }
    }catch(reason){if(active())setError(reason instanceof Error?reason.message:"Yerel teslim dosyaları açılamadı.");}
    finally{if(active()){setBusy("");lease.current.waiting=false;}}
  }
  return <div id={id} className="story-mouth-followup-fields">
    <h6>{label}: tek karakter, çevrimdışı inceleme</h6>
    <p>Bu bölüm üretim başlatmaz ve AURA’nın üretim makbuzu yerine geçmez. Yerel bildirimin kime ait olduğunu
      doğrulamaz. Ayrı kaydettiğin iz ile seçili öykü ve karakterin dosya baytlarını karşılaştırır.</p>
    <button type="button" className="astral-pill" onClick={close}>Yerel karakter incelemesini kapat</button>
    <label className="aura-stage-field">Tek karakterin yerel bildirimi
      <input ref={selection} type="file" accept=".json,application/json" onChange={event=>{
        invalidate(true);setManifest(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
      }} />
    </label>
    <p><code>{CHARACTER_REVIEW_FILE}</code> dosyasını seç. Öykü izi, seçili öykü dosyasının tam baytlarına ait olmalı.</p>
    <label className="aura-stage-field">Yerel karakter bildiriminin kayıtlı izi
      <input autoComplete="off" spellCheck={false} maxLength={70} value={pin} onChange={event=>{
        invalidate(true);setPin(event.currentTarget.value);
      }} />
    </label>
    <button type="button" className="astral-pill" disabled={!manifest||!pin.trim()} aria-disabled={Boolean(busy)||undefined}
      onClick={()=>void check("receipt")}>Yerel karakter bildirimini karşılaştır</button>
    {receipt&&<>
      <p role="status">Bildirim kayıtlı izle, seçili karakterle ve öyküyle eşleşti. Dosyalar henüz karşılaştırılmadı.</p>
      <label className="aura-stage-field">Yerel Blender, GLB ve PNG dosyaları
        <input type="file" accept=".blend,.glb,.png" multiple onChange={event=>{
          invalidate(false);
          const chosen=event.currentTarget.files;
          if(chosen&&chosen.length>3){setFiles([]);setError("Bir seferde yalnız üç dosya seç.");}
          else setFiles(Array.from(chosen??[]));
          event.currentTarget.value="";
        }} />
      </label>
      <p><code>karakter.blend</code>, <code>karakter.glb</code> ve <code>karakter.png</code> dosyalarını birlikte seç.
        Karşılaştırma Blender’ı çalıştırmaz veya kendiliğinden 3B görünüm açmaz.</p>
      {eligibility&&<p role="alert">{eligibility}</p>}
      <button type="button" className="astral-pill" disabled={!files.length||Boolean(eligibility)} aria-disabled={Boolean(busy)||undefined}
        onClick={()=>void check("files")}>Üç yerel dosyayı karşılaştır</button>
    </>}
    {busy&&<p role="status">{busy==="receipt"?"Yerel bildirim izi hesaplanıyor…":"Dosya izleri ve PNG denetleniyor…"}</p>}
    {error&&<p role="alert">{error}</p>}
    {proof&&receipt&&<>
      {interactiveFile&&<LocalInspectedDerinPreview file={interactiveFile} receipt={receipt} proof={proof}/>}
      <CharacterStill label={label} proof={proof}/>
      <LocalSingleCharacterAngleReview receipt={receipt} front={proof} label={label}/>
      <LocalCharacterRevisionReview receipt={receipt} primary={proof} label={label}/>
      <LocalDerinExpressionPair primary={receipt} proof={proof} label={label}/>
    </>}
  </div>;
}
function CharacterStill({label,proof}:{label:string;proof:CharacterArtifactReview}){
  const [url,setUrl]=useState("");
  useLayoutEffect(()=>{
    const source=URL.createObjectURL(proof.shot);setUrl(source);
    return ()=>URL.revokeObjectURL(source);
  },[proof]);
  return <section aria-label="Yerel karakter görüntüsü" className="story-mouth-followup-fields">
    <p role="status">Üç yerel dosyanın izleri eşleşti. Bildirilen PNG açıldı.</p>
    <figure style={{margin:0}}>
      {url&&<img src={url} alt={label+" için dosyayla birlikte seçilen yerel sabit görüntü"}
        width={proof.width} height={proof.height} style={{width:"min(100%, 38rem)",height:"auto",objectFit:"contain"}}/>}
      <figcaption>{proof.width} × {proof.height} piksel · Blender başlığı {proof.blenderVersion}.
        PNG’nin bu modelden üretildiğini, modelin görünümünü veya düzenlenebilirliğini tarayıcı doğrulamaz.</figcaption>
    </figure>
  </section>;
}
