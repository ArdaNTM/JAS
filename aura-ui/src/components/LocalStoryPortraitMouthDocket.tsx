import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  inspectMouthDocket, inspectMouthDocketCard, MOUTH_DOCKET_NAME, MOUTH_DOCKET_PNG_SIDE,
  MOUTH_DOCKET_POSES, MOUTH_DOCKET_SHOTS, selectMouthDocketCards,
  type MouthDocket, type VerifiedMouthDocketCard,
} from "../spatial/storyPortraitMouthDocket";
import { MOUTH_MARK_TOPICS } from "../spatial/storyPortraitMouthMarks";
import type { MouthPixel } from "../spatial/storyPortraitMouthRgb";
import "./localStoryPortraitMouthDocket.css";

export function useDocketRead<T>() {
  const [result,setResult]=useState<T|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lease=useRef({counter:0,busy:false});
  function reset() {
    lease.current.counter++;
    lease.current.busy=false;
    setResult(null);setBusy(false);setError("");
  }
  useLayoutEffect(()=>()=>{lease.current.counter++;lease.current.busy=false;},[]);
  async function run(read:(active:()=>boolean)=>Promise<T>) {
    if(lease.current.busy)return;
    reset();
    const id=lease.current.counter, active=()=>id===lease.current.counter;
    lease.current.busy=true;
    setBusy(true);
    try {
      const match=await read(active);
      if(active())setResult(match);
    } catch(reason) {
      if(active())setError(reason instanceof Error?reason.message:"Yerel işaret dosyası incelenemedi.");
    } finally {
      if(active()){lease.current.busy=false;setBusy(false);}
    }
  }
  return {result,busy,error,reset,run};
}

export default function LocalStoryPortraitMouthDocket() {
  const [open,setOpen]=useState(false);
  const toggle=useRef<HTMLButtonElement>(null);
  const body=useId();
  return <section className="story-mouth-docket" aria-label="Taşınabilir ağız işaretleri">
    <button className="astral-pill" type="button" ref={toggle} aria-expanded={open} aria-controls={open?body:undefined}
      onClick={()=>setOpen(value=>!value)}>Taşınabilir ağız işaretlerini incele</button>
    {open&&<DocketReader id={body} onClose={()=>{setOpen(false);toggle.current?.focus();}}/>}
  </section>;
}

type BoardReady=Readonly<{docket:MouthDocket;boards:readonly VerifiedMouthDocketCard[]}>;
export function DocketReader({id,onClose,onBoardReady}:{
  id:string;onClose?:()=>void;onBoardReady?:(ready:BoardReady|null)=>void;
}) {
  const [file,setFile]=useState<File|null>(null);
  const [pin,setPin]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  const {result:docket,busy,error,reset,run}=useDocketRead<MouthDocket>();
  useLayoutEffect(()=>{if(!onBoardReady)picker.current?.focus();},[onBoardReady]);
  return <div id={id} className="story-mouth-docket-fields">
    <p>Bu inceleme için öykü, Blender modeli veya asıl portre kareleri gerekmez. Sana ayrıca iletilen makbuz izini kullan:
      doğrulama seçilen küçük örneklerle sınırlıdır, örneklerin asıl Blender karelerinden çıkarıldığını kanıtlamaz.</p>
    <div className="story-mouth-docket-actions">
      {onClose&&<button className="astral-pill" type="button" onClick={onClose}>Taşınabilir işaret incelemesini kapat</button>}
      {(file||pin)&&<button className="astral-pill" type="button" onClick={()=>{
        reset();setFile(null);setPin("");picker.current?.focus();
      }}>Taşınabilir makbuzu temizle</button>}
    </div>
    <label className="aura-stage-field">Yerel ağız işareti makbuzu
      <input type="file" accept=".json,application/json" ref={picker} onChange={event=>{
        reset();setFile(event.currentTarget.files?.[0]??null);event.currentTarget.value="";
      }} />
    </label>
    <p><code>{MOUTH_DOCKET_NAME}</code> dosyasını seç. HTML açılmaz, başka bir yere dosya gönderilmez.</p>
    <label className="aura-stage-field">Taşınabilir işaret makbuzunun kayıtlı izi
      <input value={pin} maxLength={70} autoComplete="off" spellCheck={false} onChange={event=>{
        reset();setPin(event.currentTarget.value);
      }} />
    </label>
    <button className="astral-pill" type="button" disabled={!file||!pin.trim()} aria-disabled={busy||undefined}
      onClick={()=>{if(file&&pin.trim())void run(active=>inspectMouthDocket(file,pin,active));}}>
      İşaret makbuzu izini denetle
    </button>
    {busy&&<p role="status">Makbuz ve işaret konumları denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {docket&&<DocketBoards key={docket.manifestSha256} docket={docket} onBoardReady={onBoardReady}/>}
  </div>;
}

function DocketBoards({docket,onBoardReady}:{docket:MouthDocket;onBoardReady?:(ready:BoardReady|null)=>void}) {
  const [files,setFiles]=useState<File[]>([]);
  const [inputError,setInputError]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  const {result,busy,error,reset,run}=useDocketRead<readonly VerifiedMouthDocketCard[]>();
  useLayoutEffect(()=>{
    if(!onBoardReady||!result)return;
    onBoardReady({docket,boards:result});
    return ()=>onBoardReady(null);
  },[docket,onBoardReady,result]);
  let chosen:ReturnType<typeof selectMouthDocketCards>|null=null;
  let invalid=inputError;
  if(!invalid) {
    try{chosen=selectMouthDocketCards(docket,files);}
    catch(reason){invalid=reason instanceof Error?reason.message:"Yerel işaret PNG’leri seçilemedi.";}
  }
  return <div className="story-mouth-docket-fields">
    <p role="status">Makbuz kayıtlı izle eşleşiyor. Kurgusal karakter: {docket.actor}. {docket.cards.length} işaret var; küçük örnekler henüz ayrı doğrulanmalı.</p>
    <details>
      <summary>Makbuzda bildirilen kaynak izleri</summary>
      <p>Özgün dosyalar açılmadı. Bu izler kaynakla karşılaştırmak isteyen inceleyici içindir.</p>
      <dl className="story-mouth-docket-traces">
        {([["Görüntü raporu",docket.origin.rgb],["Ağız biçimi raporu",docket.origin.mouth],
          ["Ortak kadraj",docket.origin.pair],["İlk seçim dosyası",docket.selectionSha256]] as const).map(([label,hash])=>
          <div key={label}><dt>{label}</dt><dd><code>{hash}</code></dd></div>)}
      </dl>
    </details>
    <label className="aura-stage-field">Yerel işaret PNG’leri
      <input type="file" multiple ref={picker} accept=".png,image/png" onChange={event=>{
        reset();
        const incoming=event.currentTarget.files;
        if(incoming&&incoming.length>12){setFiles([]);setInputError("Bir seferde en fazla 12 dosya seç.");}
        else {setFiles(Array.from(incoming??[]));setInputError("");}
        event.currentTarget.value="";
      }} />
    </label>
    <p>{docket.cards.map(({asset})=>asset.name).join(", ")}.</p>
    {chosen&&files.length>0&&<p role="status">{chosen.entries.length}/{docket.cards.length} beklenen PNG seçildi.
      {chosen.ignored>0&&` Listede olmayan ${chosen.ignored} dosya okunmayacak.`}</p>}
    {invalid&&<p role="alert">{invalid}</p>}
    <div className="story-mouth-docket-actions">
      <button className="astral-pill" type="button" disabled={!chosen||chosen.missing.length>0} aria-disabled={busy||undefined}
        onClick={()=>{
          if(!chosen||chosen.missing.length)return;
          const entries=chosen.entries;
          void run(async active=>{
            const verified:VerifiedMouthDocketCard[]=[];
            for(const {file,card} of entries) {
              if(!active())throw Error("Yerel işaret incelemesi kapatıldı.");
              verified.push(await inspectMouthDocketCard(file,card,active));
            }
            return verified;
          });
        }}>Küçük işaret örneklerini yeniden say</button>
      {files.length>0&&<button className="astral-pill" type="button" onClick={()=>{
        reset();setFiles([]);setInputError("");picker.current?.focus();
      }}>İşaret PNG seçimini temizle</button>}
    </div>
    {busy&&<p role="status">PNG izleri, merkez kanalları ve 81 piksellik çevreler denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {result&&(onBoardReady?<p role="status">Bu adayın yerel PNG’leri makbuzdan yeniden sayıldı.</p>:
      <DocketComparison cards={result}/>)}
  </div>;
}

function topicLabel(topic:VerifiedMouthDocketCard["card"]["topic"]) {
  return MOUTH_MARK_TOPICS.find(([key])=>key===topic)?.[1]??"Genel inceleme";
}

const TITLE={
  "once-notr":"Önce · nötr","sonra-notr":"Sonra · nötr",
  "once-bicim":"Önce · seçili biçim","sonra-bicim":"Sonra · seçili biçim",
} as const;

const format=new Intl.NumberFormat("tr-TR",{maximumFractionDigits:3});

function DocketComparison({cards}:{cards:readonly VerifiedMouthDocketCard[]}) {
  const [first,setFirst]=useState(cards[0].card.id);
  const [second,setSecond]=useState<number|null>(cards[1]?.card.id??null);
  const [offset,setOffset]=useState<MouthPixel>([4,4]);
  const a=cards.find(({card})=>card.id===first)??cards[0];
  const b=cards.find(({card})=>card.id===second&&card.id!==first);
  const select=(value:string)=>cards.find(({card})=>card.id===Number(value))?.card.id;
  const itemLabel=(item:VerifiedMouthDocketCard)=>`${item.card.id}. ${MOUTH_DOCKET_POSES[item.card.pose]} · ${topicLabel(item.card.topic)}`;
  const max=8;
  return <section className="story-mouth-docket-fields" aria-label="Doğrulanmış yerel işaret örnekleri">
    <p role="status">Yerel örneklerin merkez ve çevre ölçüleri PNG’lerden yeniden sayıldı. Kaynak kareler açılmadı.</p>
    <p>Konular, inceleyenin koyduğu etiketlerdir. Kod farkı, dudak hareketini, nedeni veya algısal renk farkını kanıtlamaz.</p>
    <div className="story-mouth-docket-actions">
      <label className="aura-stage-field">İncelenen işaret
        <select value={a.card.id} onChange={event=>{
          const next=select(event.currentTarget.value);
          if(next===undefined)return;
          if(next===second)setSecond(a.card.id);
          setFirst(next);
        }}>{cards.map(item=><option key={item.card.id} value={item.card.id}>{itemLabel(item)}</option>)}</select>
      </label>
      {cards.length>1&&<label className="aura-stage-field">Karşılaştırılan işaret
        <select value={b?.card.id??""} onChange={event=>setSecond(select(event.currentTarget.value)??null)}>
          <option value="">Tek işaret</option>
          {cards.filter(({card})=>card.id!==first).map(item=><option key={item.card.id} value={item.card.id}>{itemLabel(item)}</option>)}
        </select>
      </label>}
    </div>
    <div className="story-mouth-docket-actions" role="group" aria-label="Örnek içinde eşzamanlı konum">
      <label className="aura-stage-field">Örnekte yatay piksel
        <input type="range" min={0} max={max} step={1} value={offset[0]} aria-valuetext={String(offset[0]-4)}
          onChange={event=>setOffset([event.currentTarget.valueAsNumber,offset[1]])} />
      </label>
      <label className="aura-stage-field">Örnekte dikey piksel
        <input type="range" min={0} max={max} step={1} value={offset[1]} aria-valuetext={String(offset[1]-4)}
          onChange={event=>setOffset([offset[0],event.currentTarget.valueAsNumber])} />
      </label>
      <button className="astral-pill" type="button" onClick={()=>setOffset([4,4])}>İşaret merkezine dön</button>
    </div>
    <p role="status">Merkeze göre konum: ({offset[0]-4}, {offset[1]-4}). İki kart açıksa aynı kaydırma uygulanır.</p>
    <div className="story-mouth-docket-grid">
      <DocketCard item={a} offset={offset}/>
      {b&&<DocketCard item={b} offset={offset}/>}
    </div>
  </section>;
}

function DocketCard({item,offset}:{item:VerifiedMouthDocketCard;offset:MouthPixel}) {
  const {card,blob,sample}=item;
  const [url,setUrl]=useState("");
  const title=`İşaret ${card.id}: ${MOUTH_DOCKET_POSES[card.pose]} · ${topicLabel(card.topic)}`;
  useLayoutEffect(()=>{
    const next=URL.createObjectURL(blob);
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[blob]);
  const pixel=sample(...offset);
  const x=card.frame[0]+offset[0]-4,y=card.frame[1]+offset[1]-4;
  return <article className="story-mouth-docket-card" aria-label={title}>
    <h4>{title}</h4>
    <p>İşaret merkezi: tam kare ({card.frame[0]}, {card.frame[1]}), odak içinde ({card.focus[0]}, {card.focus[1]}).</p>
    {url&&<figure>
      <div className="story-mouth-docket-tile">
        <img src={url} alt={title+" için dört doğrulanmış RGB örneği"} width={MOUTH_DOCKET_PNG_SIDE} height={MOUTH_DOCKET_PNG_SIDE} />
        {MOUTH_DOCKET_SHOTS.map((shot,index)=><span key={shot} className="story-mouth-docket-marker" aria-hidden="true"
          style={{left:`${(offset[0]+.5+11*(index%2))*5}%`,top:`${(offset[1]+.5+11*Math.floor(index/2))*5}%`}} />)}
      </div>
      <figcaption>Üst: önceki ve sonraki nötr. Alt: seçili biçimin önceki ve sonraki görünümü.</figcaption>
    </figure>}
    {pixel&&<>
      <p>Tam kare pikseli ({x}, {y}). Ham fark: {pixel.raw}. Nötre göre fark: {pixel.relative} kanal kodu.</p>
      <table>
        <caption>Seçili pikselde kanal kodları</caption>
        <thead><tr><th scope="col">Örnek</th><th scope="col">Kırmızı</th><th scope="col">Yeşil</th><th scope="col">Mavi</th></tr></thead>
        <tbody>{MOUTH_DOCKET_SHOTS.map(key=><tr key={key}><th scope="row">{TITLE[key]}</th>
          {pixel.shots[key].map((code,index)=><td key={index}>{code}</td>)}</tr>)}</tbody>
      </table>
    </>}
    <table>
      <caption>81 piksellik çevre</caption>
      <thead><tr><th scope="col">Ölçü</th><th scope="col">Ham fark</th><th scope="col">Nötre göre fark</th></tr></thead>
      <tbody>{([
        ["Farkı en az 8 olan",card.metrics.raw.over,card.metrics.relative.over],
        ["Tepe",card.metrics.raw.peak,card.metrics.relative.peak],
        ["%95 sınırı",card.metrics.raw.p95,card.metrics.relative.p95],
        ["Ortalama",card.metrics.raw.meanMilli/1000,card.metrics.relative.meanMilli/1000],
      ] as const).map(([label,raw,relative])=><tr key={label}><th scope="row">{label}</th>
        <td>{format.format(raw)}</td><td>{format.format(relative)}</td></tr>)}</tbody>
    </table>
  </article>;
}
