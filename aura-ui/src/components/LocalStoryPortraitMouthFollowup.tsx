import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { DocketReader, useDocketRead } from "./LocalStoryPortraitMouthDocket";
import { MOUTH_DOCKET_POSES, type MouthDocket, type VerifiedMouthDocketCard } from "../spatial/storyPortraitMouthDocket";
import { MOUTH_MARK_TOPICS } from "../spatial/storyPortraitMouthMarks";
import { MOUTH_RGB_NAME } from "../spatial/storyPortraitMouthRgb";
import {
  buildMouthFollowup, inspectFollowupParent, inspectMouthFollowupReport,
  MOUTH_FOLLOWUP_NAME, type MouthFollowupCase, type MouthFollowupReport,
} from "../spatial/storyPortraitMouthFollowup";
import "./localStoryPortraitMouthFollowup.css";

type ReadyBoards=Readonly<{docket:MouthDocket;boards:readonly VerifiedMouthDocketCard[]}>;

export default function LocalStoryPortraitMouthFollowup() {
  const [open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const box=useId();
  return <section className="story-mouth-followup" aria-label="Ortak başlangıçtan ağız izlemi">
    <button className="astral-pill" type="button" ref={trigger} aria-expanded={open} aria-controls={open?box:undefined}
      onClick={()=>setOpen(value=>!value)}>İki ağız revizyonunu karşılaştır</button>
    {open&&<FollowupReader id={box} onClose={()=>{setOpen(false);trigger.current?.focus();}}/>}
  </section>;
}

function FollowupReader({id,onClose}:{id:string;onClose:()=>void}) {
  const [earlier,setEarlier]=useState<MouthFollowupCase|null>(null);
  const [later,setLater]=useState<MouthFollowupCase|null>(null);
  const [result,setResult]=useState<MouthFollowupReport|null>(null);
  const [error,setError]=useState("");
  const heading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{heading.current?.focus();},[]);
  const prior=useCallback((value:MouthFollowupCase|null)=>{setEarlier(value);setResult(null);setError("");},[]);
  const current=useCallback((value:MouthFollowupCase|null)=>{setLater(value);setResult(null);setError("");},[]);
  return <div id={id} className="story-mouth-followup-fields">
    <h4 tabIndex={-1} ref={heading}>Aynı başlangıç, iki aday</h4>
    <p>Her aday için kayıtlı iziyle kendi işaret makbuzunu, içindeki işaret PNG’lerini ve ona ait üst görüntü raporunu seç.
      Burada özgün öykü, Blender modeli, HTML ve tam portre kareleri açılmaz.</p>
    <button className="astral-pill" type="button" onClick={onClose}>Ağız izleminden çık</button>
    <div className="story-mouth-followup-side-grid">
      <FollowupSide title="Önceki adayın yerel kanıtı" onReady={prior}/>
      <FollowupSide title="Yeni adayın yerel kanıtı" onReady={current}/>
    </div>
    <button className="astral-pill" type="button" disabled={!earlier||!later} onClick={()=>{
      if(!earlier||!later)return;
      setError("");
      setResult(null);
      try{setResult(buildMouthFollowup(earlier,later));}
      catch(reason){setError(reason instanceof Error?reason.message:"İki aday aynı başlangıçta karşılaştırılamadı.");}
    }}>İki adayı yeniden say ve karşılaştır</button>
    {error&&<p role="alert">{error}</p>}
    {result&&earlier&&later&&<FollowupSummary key={result.onceki.isaret_sha256+":"+result.yeni.isaret_sha256}
      result={result} earlier={earlier} later={later}/>}
  </div>;
}

function FollowupSide({title,onReady}:{title:string;onReady:(value:MouthFollowupCase|null)=>void}) {
  const [ready,setReady]=useState<ReadyBoards|null>(null);
  const [open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const id=useId();
  const fromBoards=useCallback((value:ReadyBoards|null)=>{onReady(null);setReady(value);},[onReady]);
  return <section className="story-mouth-followup-side story-mouth-followup-fields" aria-label={title}>
    <h5>{title}</h5>
    <button className="astral-pill" type="button" ref={trigger} aria-expanded={open} aria-controls={open?id:undefined}
      onClick={()=>setOpen(value=>!value)}>{open?"Aday seçimini kapat":"Aday dosyalarını seç"}</button>
    {open&&<>
      <DocketReader id={id} onBoardReady={fromBoards}/>
      {ready&&<FollowupParent key={ready.docket.manifestSha256} source={ready} onReady={onReady}/>}
    </>}
  </section>;
}

function FollowupParent({source,onReady}:{source:ReadyBoards;onReady:(value:MouthFollowupCase|null)=>void}) {
  const [file,setFile]=useState<File|null>(null);
  const {result:approved,busy,error,reset,run}=useDocketRead<MouthFollowupCase>();
  useLayoutEffect(()=>{
    if(!approved)return;
    onReady(approved);
    return ()=>onReady(null);
  },[approved,onReady]);
  return <div className="story-mouth-followup-fields">
    <label className="aura-stage-field">Adayın yerel üst görüntü raporu
      <input type="file" accept=".json,application/json" onChange={event=>{
        reset();setFile(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
      }} />
    </label>
    <p><code>{MOUTH_RGB_NAME}</code> dosyasının tam izi, seçtiğin işaret makbuzunda kayıtlı olmalı.</p>
    <button className="astral-pill" type="button" disabled={!file} aria-disabled={busy||undefined}
      onClick={()=>{if(file)void run(active=>inspectFollowupParent(file,source,active));}}>
      Üst görüntü raporunu işaretlerle eşleştir
    </button>
    {busy&&<p role="status">Üst görüntü raporu ve tam kare izleri denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {approved&&<p role="status">Bu adayın görüntü raporu dört kare iziyle işaretlere bağlandı.</p>}
  </div>;
}

const number=new Intl.NumberFormat("tr-TR",{maximumFractionDigits:3});
const withSign=(value:number)=>value>0?"+"+number.format(value):value<0?"−"+number.format(-value):"0";

function FollowupSummary({result,earlier,later}:{
  result:MouthFollowupReport;earlier:MouthFollowupCase;later:MouthFollowupCase;
}) {
  const [which,setWhich]=useState(0);
  const [showBoards,setShowBoards]=useState(false);
  const boardId=useId();
  const point=result.isaretler[which];
  const summary=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{summary.current?.focus();},[]);
  const label=(sample:typeof point)=>MOUTH_DOCKET_POSES[sample.bicim]+" · "+MOUTH_MARK_TOPICS.find(([key])=>key===sample.konu)?.[1];
  return <section className="story-mouth-followup-fields" aria-label="Doğrulanmış iki adayın izlemi">
    <h5 ref={summary} tabIndex={-1}>Ortak başlangıçtan iki adayın izlemi</h5>
    <p role="status">Başlangıç karelerinin tam izleri ve seçili tüm başlangıç pikselleri iki adayda aynı.
      {result.isaretler.length} işaretin küçük örnekleri yeniden sayıldı.</p>
    <p>Önceki ve yeni adayın başlangıca uzaklığı ile iki adayın doğrudan farkı ayrı ölçülür. Üç kanal kodunun altındaki uzaklık
      değişimi eşik içinde kalır. Yaklaşmak iyileşme, uzaklaşmak hata anlamına gelmez; bu veriler geometri, ifade veya konuşma kalitesini kanıtlamaz.</p>
    <label className="aura-stage-field">İzlem işareti
      <select value={which} onChange={event=>{
        const next=Number(event.currentTarget.value);
        if(Number.isSafeInteger(next)&&next>=0&&next<result.isaretler.length)setWhich(next);
      }}>{result.isaretler.map((item,index)=><option value={index} key={[item.bicim,...item.konum].join(":")}>
        {label(item)} · tam kare ({item.kare_xy.join(", ")})
      </option>)}</select>
    </label>
    <div className="story-mouth-followup-side-grid">
      <FollowupMeasures title="Ham RGB farkı" feature={point.ham}/>
      <FollowupMeasures title="Nötre göre RGB farkı" feature={point.notre_gore}/>
    </div>
    <button className="astral-pill" type="button" aria-expanded={showBoards} aria-controls={showBoards?boardId:undefined}
      onClick={()=>setShowBoards(value=>!value)}>İki adayın küçük örneklerini gör</button>
    {showBoards&&<div id={boardId} className="story-mouth-followup-side-grid">
      {([[earlier,"Önceki adayın PNG örneği"],[later,"Yeni adayın PNG örneği"]] as const).map(([source,title])=>{
        const board=source.boards.find(({card})=>card.pose===point.bicim&&card.focus.every((value,i)=>value===point.konum[i]));
        return board?<FollowupBoard key={title+":"+which} title={title} blob={board.blob}/>:null;
      })}
    </div>}
    <FollowupReportFile result={result}/>
  </section>;
}

function FollowupMeasures({title,feature}:{title:string;feature:MouthFollowupReport["isaretler"][number]["ham"]}) {
  const center=feature.merkez, trend=feature.odaga_uzaklik_degisimi, direct=feature.iki_aday_dogrudan;
  const rows=[
    ["Başlangıca merkez uzaklığı",`${center.onceki_uzaklik} → ${center.yeni_uzaklik} ( ${withSign(center.fark)} )`],
    ["İki adayın doğrudan merkez farkı",number.format(center.iki_aday_farki)],
    ["Başlangıca yaklaşan",`${trend.yaklasan} / ${trend.piksel} piksel`],
    ["Başlangıçtan uzaklaşan",`${trend.uzaklasan} / ${trend.piksel} piksel`],
    ["Eşik içinde kalan",`${trend.esige_gore_ayni} / ${trend.piksel} piksel`],
    ["Çevrede ortalama uzaklık değişimi",withSign(trend.ortalama_degisimi_q/1000)],
    ["Tek pikselde en az ve en çok uzaklık değişimi",`${withSign(trend.en_az)} / ${withSign(trend.en_cok)}`],
    ["İki aday arasında farkı en az 8 olan",`${direct.esik_ustu} / ${direct.piksel} piksel`],
    ["İki adayın doğrudan farkı: tepe, %95 sınırı, ortalama",
      `${number.format(direct.tepe)} / ${number.format(direct.yuzdelik95)} / ${number.format(direct.ortalama_q/1000)}`],
  ] as const;
  return <section className="story-mouth-followup-side" aria-label={title}>
    <table><caption>{title}</caption><tbody>
      {rows.map(([key,value])=><tr key={key}><th scope="row">{key}</th><td>{value}</td></tr>)}
    </tbody></table>
  </section>;
}

function FollowupBoard({title,blob}:{title:string;blob:Blob}) {
  const [url,setUrl]=useState("");
  useLayoutEffect(()=>{
    const next=URL.createObjectURL(blob);
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[blob]);
  return <figure className="story-mouth-followup-board">
    {url&&<img src={url} alt={title} width={20} height={20} />}
    <figcaption>{title}. Üst sıra nötr, alt sıra seçili biçim; her sırada ortak başlangıç solda, aday sağda.</figcaption>
  </figure>;
}

function FollowupReportFile({result}:{result:MouthFollowupReport}) {
  const [file,setFile]=useState<File|null>(null);
  const [pin,setPin]=useState("");
  const [opened,setOpened]=useState(false);
  const {result:verified,busy,error,reset,run}=useDocketRead<string>();
  const id=useId();
  return <div className="story-mouth-followup-fields">
    <button className="astral-pill" type="button" aria-expanded={opened} aria-controls={opened?id:undefined}
      onClick={()=>{
        if(opened){reset();setFile(null);setPin("");}
        setOpened(value=>!value);
      }}>Yerel izlem makbuzunu karşılaştır (isteğe bağlı)</button>
    {opened&&<div id={id} className="story-mouth-followup-fields">
      <p><code>{MOUTH_FOLLOWUP_NAME}</code> ve sana ayrıca iletilen makbuz izini seç. HTML açılmaz.</p>
      <label className="aura-stage-field">Yerel ağız izlem makbuzu
        <input type="file" accept=".json,application/json" onChange={event=>{
          reset();setFile(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
        }} />
      </label>
      <label className="aura-stage-field">İzlem makbuzunun kayıtlı izi
        <input value={pin} maxLength={70} autoComplete="off" spellCheck={false} onChange={event=>{
          reset();setPin(event.currentTarget.value);
        }} />
      </label>
      <button className="astral-pill" type="button" disabled={!file||!pin.trim()} aria-disabled={busy||undefined}
        onClick={()=>{if(file&&pin.trim())void run(active=>inspectMouthFollowupReport(file,pin,result,active));}}>
        İzlem makbuzunu yeniden sayımla karşılaştır
      </button>
      {busy&&<p role="status">Yerel izlem makbuzu karşılaştırılıyor…</p>}
      {error&&<p role="alert">{error}</p>}
      {verified&&<p role="status">Kayıtlı izlem makbuzu, seçilen iki incelemeden yeniden hesaplanan sonuçlarla eşleşiyor.</p>}
    </div>}
  </div>;
}
