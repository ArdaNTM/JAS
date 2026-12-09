import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  inspectMouthImagePair, inspectMouthVectorPair, inspectPortraitMouthProof, MOUTH_HEIGHT, MOUTH_PARTS,
  MOUTH_REPORT_NAME, MOUTH_WIDTH, type MouthImagePair, type MouthPart, type MouthPartId,
  type MouthPose, type PortraitMouthProof,
} from "../spatial/storyPortraitMouth";
import type { CalibrationProof, PortraitSheetEditionPair } from "../spatial/storyPortraitReviewSheets";
import LocalStoryPortraitMouthRgbReview from "./LocalStoryPortraitMouthRgbReview";
import "./localStoryPortraitMouthReview.css";

const count = new Intl.NumberFormat("tr-TR");
const mm = new Intl.NumberFormat("tr-TR",{minimumFractionDigits:1,maximumFractionDigits:1});
const formatMm = (value: number) => mm.format(value / 10) + " mm";

function useMouthRead<Result>() {
  const [result,setResult] = useState<Result|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const lease = useRef({generation:0,pending:false});

  function retire(keepResult=false) {
    lease.current.generation++;
    lease.current.pending=false;
    setBusy(false);
    setError("");
    if(!keepResult) setResult(null);
  }
  useLayoutEffect(() => () => { lease.current.generation++; lease.current.pending=false; }, []);
  async function run(read:(active:()=>boolean)=>Promise<Result>) {
    if(lease.current.pending) return;
    retire();
    lease.current.pending=true;
    setBusy(true);
    const ticket=lease.current.generation;
    const active=()=>lease.current.generation===ticket;
    try {
      const match=await read(active);
      if(active()) setResult(match);
    } catch(reason) {
      if(active()) setError(reason instanceof Error?reason.message:"Yerel ağız dosyaları denetlenemedi.");
    } finally { if(active()){lease.current.pending=false;setBusy(false);} }
  }
  return {result,busy,error,retire,run};
}

export default function LocalStoryPortraitMouthReview({ pair,calibration }: {
  pair: PortraitSheetEditionPair; calibration: CalibrationProof;
}) {
  const [open,setOpen]=useState(false);
  const [revision,setRevision]=useState(0);
  const [file,setFile]=useState<File|null>(null);
  const [expected,setExpected]=useState("");
  const {result:proof,busy,error,retire,run}=useMouthRead<PortraitMouthProof>();
  const disclosure=useRef<HTMLDetailsElement>(null);

  function closeReview() {
    // Native details may merge same-turn close/reopen events. Retire
    // pending reads and selected leaf previews even if the report is kept.
    retire(true);
    setRevision(value=>value+1);
  }
  return <section className="story-portrait-calibration story-portrait-mouth" aria-label="Ortak yakın planda ağız biçimi">
    {proof&&<p role="status">Ağız biçimi raporu ortak kadraj ve iki üretimle eşleşiyor.</p>}
    <details ref={disclosure} open={open} onToggle={event=>{
      if(event.target!==event.currentTarget) return;
      const next=event.currentTarget.open;
      if(!next) closeReview();
      setOpen(next);
    }}>
      <summary onClick={()=>{if(disclosure.current?.open)closeReview();}}>Ağız biçimi raporunu aç (isteğe bağlı)</summary>
      <p>İki sürümün nötr, A, E ve M biçimlerini aynı yakın planda karşılaştır. PNG’ler ve hareket tabloları önceden yerelde üretildi; burada animasyon oynatılmaz ve model yeniden çizilmez.</p>
      <p>Her hareket kendi sürümündeki nötr ağa göre ölçülür. İki sürümün ağ noktaları eşleştirilmez; ağız açıklığı, ses kalitesi ya da konuşmaya uyum ölçülmez.</p>
      <label className="aura-stage-field">Yerel ağız biçimi raporu
        <input type="file" accept=".json,application/json" aria-label="Yerel ağız biçimi raporu" onChange={event=>{
          retire();setFile(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
        }} />
      </label>
      <label className="aura-stage-field">Ağız biçimi raporu için kayıtlı iz
        <input maxLength={70} value={expected} autoComplete="off" spellCheck={false}
          onChange={event=>{retire();setExpected(event.currentTarget.value);}} />
      </label>
      <p><code>{MOUTH_REPORT_NAME}</code> dosyasını ve yerel aracın verdiği ayrı izi kullan. HTML dosyası burada açılmaz.</p>
      <button className="astral-pill" type="button" disabled={!file||!expected.trim()} aria-disabled={busy||undefined}
        onClick={()=>{if(file&&expected.trim())void run(()=>inspectPortraitMouthProof(file,expected,pair,calibration));}}>
        Ağız biçimi raporu izini denetle
      </button>
      {busy&&<p role="status">Ağız biçimi raporu ortak kadrajla karşılaştırılıyor…</p>}
      {error&&<p role="alert">{error}</p>}
      {open&&proof&&<MouthPosePicker key={revision} proof={proof} />}
      {open&&proof&&<LocalStoryPortraitMouthRgbReview key={"rgb:"+revision+":"+proof.manifestSha256}
        mouth={proof} pair={pair} calibration={calibration} />}
    </details>
  </section>;
}

function MouthPosePicker({proof}:{proof:PortraitMouthProof}) {
  const [current,setCurrent]=useState<MouthPose["id"]>("dinlen");
  const pose=proof.poses.find(item=>item.id===current)??proof.poses[0];
  return <div className="story-mouth-controls">
    <label className="aura-stage-field">İncelenen ağız biçimi
      <select aria-label="İncelenen ağız biçimi" value={current} onChange={event=>{
        const item=proof.poses.find(value=>value.id===event.currentTarget.value);
        if(item)setCurrent(item.id);
      }}>
        {proof.poses.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <MouthPoseReview key={pose.id} pose={pose} />
  </div>;
}

function MouthPoseReview({pose}:{pose:MouthPose}) {
  const [part,setPart]=useState<MouthPartId>("lip-upper");
  const before=pose.before.parts.find(item=>item.id===part);
  const after=pose.after.parts.find(item=>item.id===part);
  return <section className="story-mouth-controls" aria-label="Seçili ağız biçimi">
    <h6>{pose.label}</h6>
    <MouthFilePair
      descriptions={["Önceki ağız PNG karesi","Sonraki ağız PNG karesi"]}
      names={[pose.before.image.fileName,pose.after.image.fileName]} accept=".png,image/png"
      action="İki ağız karesini denetle" clear="Ağız karelerini temizle"
      waiting="İki ağız karesi denetleniyor…"
      check={(old,next,active)=>inspectMouthImagePair(old,next,pose,active)}>
        {value=><>
          <p role="status">İki ağız karesi raporla eşleşiyor.</p>
          <MouthImages pair={value} title={pose.label} />
        </>}
    </MouthFilePair>
    {before&&after?<section className="story-mouth-controls" aria-label="Nötr ağa göre ağız hareketi">
      <label className="aura-stage-field">İncelenen ağız ağı
        <select aria-label="İncelenen ağız ağı" value={part} onChange={event=>{
          const chosen=MOUTH_PARTS.find(([id])=>id===event.currentTarget.value);
          if(chosen)setPart(chosen[0]);
        }}>{MOUTH_PARTS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
      </label>
      <MouthMovement key={part} before={before} after={after} />
    </section>:<p>Nötr kareler hareket ölçümünün başlangıcıdır. A, E veya M biçiminde yer değiştirmeyi inceleyebilirsin.</p>}
  </section>;
}

function MouthMovement({before,after}:{before:MouthPart;after:MouthPart}) {
  const old=before.measures, next=after.measures;
  const rows=[
    ["Eşik üstünde hareket eden noktalar (≥ 0,3 mm)",`${count.format(old.moved)} / ${count.format(old.points)}`,
      `${count.format(next.moved)} / ${count.format(next.points)}`],
    ["Ortanca yer değiştirme",formatMm(old.median),formatMm(next.median)],
    ["En büyük yer değiştirme",formatMm(old.peak),formatMm(next.peak)],
  ];
  return <>
    <table className="story-mouth-table">
      <caption>{before.label} · Onaylı raporun nötr ağa göre hareket ölçümleri</caption>
      <thead><tr><th scope="col">Ölçü</th><th scope="col">Önce</th><th scope="col">Sonra</th></tr></thead>
      <tbody>{rows.map(([label,earlier,later])=><tr key={label}><th scope="row">{label}</th><td>{earlier}</td><td>{later}</td></tr>)}</tbody>
    </table>
    <details>
      <summary>İşaretli eksen aralıkları</summary>
      <table className="story-mouth-table">
        <caption>Blender dünya eksenlerinde nötr ağa göre alt ve üst uçlar</caption>
        <thead><tr><th scope="col">Eksen</th><th scope="col">Önce</th><th scope="col">Sonra</th></tr></thead>
        <tbody>{["X","Y","Z"].map((axis,i)=><tr key={axis}><th scope="row">{axis}</th>
          <td>{formatMm(old.low[i])} → {formatMm(old.high[i])}</td><td>{formatMm(next.low[i])} → {formatMm(next.high[i])}</td></tr>)}</tbody>
      </table>
    </details>
    <p>İstersen kayıtlı işaretli vektörleri de saydırabilirsin. Bu denetim iki sürümün ağ noktalarını ortak bir kimliğe bağlamaz.</p>
    <MouthFilePair
      descriptions={["Önceki ağız hareketi tablosu","Sonraki ağız hareketi tablosu"]}
      names={[before.data.fileName,after.data.fileName]} accept=".i16,application/octet-stream"
      action="İki ağız hareketi tablosunu denetle" clear="Ağız hareketi tablolarını temizle"
      waiting="İki hareket tablosunun işaretli vektörleri sayılıyor…"
      check={async(old,next,active)=>{await inspectMouthVectorPair(old,next,before,after,active);return true;}}>
        {()=><p role="status">İki ağız hareketi tablosunun sayımı ve ölçüleri raporla eşleşiyor.</p>}
    </MouthFilePair>
  </>;
}

function MouthFilePair<Result>({descriptions,names,accept,action,clear,waiting,check,children}:{
  descriptions:readonly [string,string]; names:readonly [string,string]; accept:string; action:string; clear:string; waiting:string;
  check:(before:File,after:File,active:()=>boolean)=>Promise<Result>;children:(result:Result)=>ReactNode;
}) {
  const [files,setFiles]=useState<readonly [File|null,File|null]>([null,null]);
  const first=useRef<HTMLInputElement>(null);
  const {result,busy,error,retire,run}=useMouthRead<Result>();
  function choose(index:number,file:File|null) {
    retire();
    setFiles(previous=>index===0?[file,previous[1]]:[previous[0],file]);
  }
  return <div className="story-mouth-controls">
    {descriptions.map((label,index)=><label className="aura-stage-field" key={label}>{label}
      <input type="file" accept={accept} aria-label={label} ref={index===0?first:undefined}
        onChange={event=>{choose(index,event.currentTarget.files?.[0]??null);event.currentTarget.value="";}} />
      <span>Beklenen: <code>{names[index]}</code></span>
    </label>)}
    <div className="story-mouth-actions">
      <button className="astral-pill" type="button" disabled={!files[0]||!files[1]} aria-disabled={busy||undefined}
        onClick={()=>{const [before,after]=files;if(before&&after)void run(active=>check(before,after,active));}}>{action}</button>
      {(files[0]||files[1]||error)&&<button className="astral-pill" type="button"
        onClick={()=>{retire();setFiles([null,null]);first.current?.focus();}}>{clear}</button>}
    </div>
    {busy&&<p role="status">{waiting}</p>}
    {error&&<p role="alert">{error}</p>}
    {result!==null&&children(result)}
  </div>;
}

function MouthImages({pair,title}:{pair:MouthImagePair;title:string}) {
  const [urls,setUrls]=useState<readonly [string,string]|null>(null);
  const [failed,setFailed]=useState(false);
  useLayoutEffect(()=>{
    if(failed)return;
    const before=URL.createObjectURL(pair.before),after=URL.createObjectURL(pair.after);
    setUrls([before,after]);
    return ()=>{URL.revokeObjectURL(before);URL.revokeObjectURL(after);};
  },[pair,failed]);
  if(failed)return <p role="alert">Doğrulanan ağız PNG’lerinden biri tekrar açılamadı.</p>;
  return urls&&<div className="story-mouth-figures">
    {["Önce","Sonra"].map((label,index)=><figure key={label}>
      <img src={urls[index]} width={MOUTH_WIDTH} height={MOUTH_HEIGHT} alt={`${label} · ${title} ağız yakın planı`}
        onError={()=>setFailed(true)} />
      <figcaption>{label} · {title}</figcaption>
    </figure>)}
  </div>;
}
