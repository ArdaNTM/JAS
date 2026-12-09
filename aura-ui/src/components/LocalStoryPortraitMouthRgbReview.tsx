import { useLayoutEffect, useRef, useState } from "react";
import {
  inspectMouthRgbAtlas, inspectMouthRgbProof, MOUTH_RGB_NAME, RGB_ATLAS_HEIGHT,
  RGB_ATLAS_ORIGIN, RGB_ATLAS_WIDTH, selectMouthRgbFiles, type RgbPose, type RgbProof,
  type RgbRegions, type VerifiedRgbAtlas,
} from "../spatial/storyPortraitMouthRgb";
import { MOUTH_HEIGHT, MOUTH_WIDTH, type PortraitMouthProof } from "../spatial/storyPortraitMouth";
import type { CalibrationProof, PortraitSheetEditionPair } from "../spatial/storyPortraitReviewSheets";
import "./localStoryPortraitMouthRgbReview.css";

const format=new Intl.NumberFormat("tr-TR");
const decimals=new Intl.NumberFormat("tr-TR",{maximumFractionDigits:3});

function useRgbRead<Result>() {
  const [result,setResult]=useState<Result|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lease=useRef({revision:0,waiting:false});
  function reset(keepResult=false) {
    lease.current.revision++;
    lease.current.waiting=false;
    setError("");
    setBusy(false);
    if(!keepResult)setResult(null);
  }
  useLayoutEffect(()=>()=>{lease.current.revision++;lease.current.waiting=false;},[]);
  async function run(read:(active:()=>boolean)=>Promise<Result>) {
    if(lease.current.waiting)return;
    reset();
    const ticket=lease.current.revision;
    const active=()=>lease.current.revision===ticket;
    lease.current.waiting=true;
    setBusy(true);
    try {
      const match=await read(active);
      if(active())setResult(match);
    } catch(reason) {
      if(active())setError(reason instanceof Error?reason.message:"Yerel görüntü dosyaları denetlenemedi.");
    } finally {if(active()){lease.current.waiting=false;setBusy(false);}}
  }
  return {result,busy,error,reset,run};
}

export default function LocalStoryPortraitMouthRgbReview({mouth,pair,calibration}:{
  mouth:PortraitMouthProof;pair:PortraitSheetEditionPair;calibration:CalibrationProof;
}) {
  const [file,setFile]=useState<File|null>(null);
  const [expected,setExpected]=useState("");
  const [opened,setOpened]=useState(false);
  const [epoch,setEpoch]=useState(0);
  const disclosure=useRef<HTMLDetailsElement>(null);
  const {result:proof,busy,error,reset,run}=useRgbRead<RgbProof>();
  function close() {
    // A native details toggle can coalesce a same-turn close/reopen.
    reset(true);
    setEpoch(value=>value+1);
  }
  return <section className="story-mouth-rgb" aria-label="Ağız yakın planında görüntü farkı">
    {proof&&<p role="status">Görüntü raporu onaylı ağız biçimi ve ortak kadrajla eşleşiyor.</p>}
    <details ref={disclosure} open={opened} onToggle={event=>{
      if(event.target!==event.currentTarget)return;
      const next=event.currentTarget.open;
      if(!next)close();
      setOpened(next);
    }}>
      <summary onClick={()=>{if(disclosure.current?.open)close();}}>Ağız görüntüsü farkını incele (isteğe bağlı)</summary>
      <p>Ham fark, aynı konumdaki RGB kanal kodlarını karşılaştırır. Nötre göre fark önce her sürümün nötr görünüşünü çıkarır. Böylece nötr karede zaten bulunan renk farkını ayrı görebilirsin. Biçime bağlı renk etkisi yine de kalabilir.</p>
      <p>Bu iki ölçü, tek başına geometriyi, malzemeyi, dudak senkronunu veya algısal renk farkını kanıtlamaz. AURA kaynak PNG’leri yeniden sayar; modeli yeniden çizmez.</p>
      <label className="aura-stage-field">Yerel ağız görüntüsü raporu
        <input type="file" accept=".json,application/json" aria-label="Yerel ağız görüntüsü raporu"
          onChange={event=>{reset();setFile(event.currentTarget.files?.[0]??null);event.currentTarget.value="";}} />
      </label>
      <label className="aura-stage-field">Ağız görüntüsü raporu için kayıtlı iz
        <input value={expected} maxLength={70} autoComplete="off" spellCheck={false}
          onChange={event=>{reset();setExpected(event.currentTarget.value);}} />
      </label>
      <p><code>{MOUTH_RGB_NAME}</code> dosyasını ve yerel aracın verdiği ayrı izi kullan. HTML dosyası burada açılmaz.</p>
      <button className="astral-pill" type="button" disabled={!file||!expected.trim()} aria-disabled={busy||undefined}
        onClick={()=>{if(file&&expected.trim())void run(()=>inspectMouthRgbProof(file,expected,mouth,pair,calibration));}}>
        Görüntü raporu izini denetle
      </button>
      {busy&&<p role="status">Görüntü raporu ve kadraj sınırları denetleniyor…</p>}
      {error&&<p role="alert">{error}</p>}
      {opened&&proof&&<RgbPosePicker key={epoch} proof={proof} />}
    </details>
  </section>;
}

function RgbPosePicker({proof}:{proof:RgbProof}) {
  const [id,setId]=useState<RgbPose["id"]>("dinlen");
  const pose=proof.poses.find(item=>item.id===id)??proof.poses[0];
  return <div className="story-mouth-rgb-fields">
    <label className="aura-stage-field">Görüntü farkı ağız biçimi
      <select aria-label="Görüntü farkı ağız biçimi" value={pose.id} onChange={event=>{
        const item=proof.poses.find(value=>value.id===event.currentTarget.value);
        if(item)setId(item.id);
      }}>{proof.poses.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select>
    </label>
    <RgbFiles key={pose.id} pose={pose} regions={proof.regions}/>
  </div>;
}

function RgbFiles({pose,regions}:{pose:RgbPose;regions:RgbRegions}) {
  const [files,setFiles]=useState<readonly File[]>([]);
  const [selectionError,setSelectionError]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  const {result,busy,error,reset,run}=useRgbRead<VerifiedRgbAtlas>();
  const names=[...pose.frameFiles,pose.board].map(file=>file.fileName);
  let picked:ReturnType<typeof selectMouthRgbFiles>|null=null;
  let invalid=selectionError;
  if(!invalid) {
    try{picked=selectMouthRgbFiles(files,pose);}
    catch(reason){invalid=reason instanceof Error?reason.message:"Görüntü dosyası seçimi geçersiz.";}
  }
  function clean() {
    reset();
    setFiles([]);
    setSelectionError("");
    picker.current?.focus();
  }
  return <section className="story-mouth-rgb-fields" aria-label="Seçili biçimin görüntü levhası">
    <p>Kaynak kareleri ve levhayı aynı seçimde ekle. Nötr olmayan bir biçim için iki nötr kare de gerekir.
      Tarayıcı yalnız listedeki dosyaları okur. Sonraki bir biçime geçmek bu seçimi kapatır.</p>
    <ul className="story-mouth-rgb-file-list">{names.map(name=><li key={name}><code>{name}</code></li>)}</ul>
    <label className="aura-stage-field">Yerel görüntü levhası ve kaynak PNG’leri
      <input type="file" multiple ref={picker} accept=".png,image/png" aria-label="Yerel görüntü levhası ve kaynak PNG’leri"
        onChange={event=>{
          reset();
          const slot=event.currentTarget.files;
          if(slot&&slot.length>16){setFiles([]);setSelectionError("Bir seferde en fazla 16 dosya seç.");}
          else {setFiles(Array.from(slot??[]));setSelectionError("");}
          event.currentTarget.value="";
        }} />
    </label>
    {picked&&files.length>0&&<p role="status">{picked.entries.length}/{names.length} dosya seçildi{result?".":" (henüz denetlenmedi)."}
      {picked.ignored>0&&` Listede olmayan ${picked.ignored} dosya okunmayacak.`}</p>}
    {invalid&&<p role="alert">{invalid}</p>}
    <div className="story-mouth-rgb-actions">
      <button className="astral-pill" type="button" disabled={!picked||picked.missing.length>0} aria-disabled={busy||undefined}
        onClick={()=>{if(picked&&!picked.missing.length)void run(active=>inspectMouthRgbAtlas(files,pose,regions,active));}}>
        Levhayı kaynak PNG’lerden denetle
      </button>
      {(files.length>0||invalid)&&<button className="astral-pill" type="button" onClick={clean}>Görüntü dosyası seçimini temizle</button>}
    </div>
    {busy&&<p role="status">Kaynak PNG’ler ve levhanın tüm pikselleri denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
    {result&&<>
      <p role="status">Levhayı ve sayımları onaylı kaynak karelerden doğruladım.</p>
      <RgbAtlas blob={result.blob} title={pose.label} />
      <RgbCounts verified={result} />
    </>}
  </section>;
}

const panes=[
  ["all","Dört panel"],["before","Önce"],["after","Sonra"],["raw","Ham fark"],["relative","Nötre göre fark"],
] as const;
type Pane=typeof panes[number][0];
const paneOffset:Record<Exclude<Pane,"all">,readonly [number,number]>={
  before:[0,0],after:[RGB_ATLAS_ORIGIN[0],0],raw:[0,RGB_ATLAS_ORIGIN[1]],relative:RGB_ATLAS_ORIGIN,
};

function RgbAtlas({blob,title}:{blob:Blob;title:string}) {
  const [url,setUrl]=useState("");
  const [pane,setPane]=useState<Pane>("all");
  const [failed,setFailed]=useState(false);
  useLayoutEffect(()=>{
    if(failed)return;
    const image=URL.createObjectURL(blob);
    setUrl(image);
    return ()=>URL.revokeObjectURL(image);
  },[blob,failed]);
  if(failed)return <p role="alert">Doğrulanan görüntü levhası tekrar açılamadı.</p>;
  const label=panes.find(([id])=>id===pane)?.[1];
  const offset=pane==="all"?null:paneOffset[pane];
  return <div className="story-mouth-rgb-fields">
    <label className="aura-stage-field">Görüntü levhası paneli
      <select aria-label="Görüntü levhası paneli" value={pane} onChange={event=>{
        const item=panes.find(([id])=>id===event.currentTarget.value);
        if(item)setPane(item[0]);
      }}>{panes.map(([id,text])=><option key={id} value={id}>{text}</option>)}</select>
    </label>
    {url&&<figure className="story-mouth-rgb-figure">
      <div className={offset?"story-mouth-rgb-crop":"story-mouth-rgb-all"}
        style={offset?{aspectRatio:`${MOUTH_WIDTH} / ${MOUTH_HEIGHT}`}:undefined}>
        <img src={url} alt={`${title} · ${label} · doğrulanmış ağız görüntüsü`} width={RGB_ATLAS_WIDTH} height={RGB_ATLAS_HEIGHT}
          style={offset?{width:`${100*RGB_ATLAS_WIDTH/MOUTH_WIDTH}%`,left:`${-100*offset[0]/MOUTH_WIDTH}%`,
            top:`${-100*offset[1]/MOUTH_HEIGHT}%`}:undefined} onError={()=>setFailed(true)} />
      </div>
      <figcaption>{pane==="all"?"Üstte: önce ve sonra. Altta: ham fark ve nötre göre fark.":`${label} · aynı doğrulanmış levhadan.`}</figcaption>
    </figure>}
    <ul className="story-mouth-rgb-legend" aria-label="Kanal farkı ölçeği">
      {([[0x202d3b,"0–7"],[0x4d8497,"8–19"],[0x6ac0d4,"20–44"],[0xf6b763,"45–89"],[0xf75b53,"90 ve üzeri"]] as const)
        .map(([shade,text])=><li key={text}><span aria-hidden="true" style={{backgroundColor:`#${shade.toString(16)}`}}/>{text}</li>)}
    </ul>
  </div>;
}

function RgbCounts({verified}:{verified:VerifiedRgbAtlas}) {
  const [selection,setSelection]=useState<"focus"|"ring">("focus");
  const raw=verified.counts.raw[selection], relative=verified.counts.relative[selection];
  const rows=[
    ["Farkı en az 8 olan piksel",`${format.format(raw.over)} / ${format.format(raw.pixels)}`,
      `${format.format(relative.over)} / ${format.format(relative.pixels)}`],
    ["Tepe kanal farkı",format.format(raw.peak),format.format(relative.peak)],
    ["Piksellerin %95 sınırı",format.format(raw.p95),format.format(relative.p95)],
    ["Ortalama kanal farkı",decimals.format(raw.meanMilli/1000),decimals.format(relative.meanMilli/1000)],
  ];
  return <section aria-label="Yeniden sayılan görüntü farkları" className="story-mouth-rgb-fields">
    <label className="aura-stage-field">Görüntü sayım bölgesi
      <select aria-label="Görüntü sayım bölgesi" value={selection} onChange={event=>{
        if(event.currentTarget.value==="focus"||event.currentTarget.value==="ring")setSelection(event.currentTarget.value);
      }}><option value="focus">Ağız odağı</option><option value="ring">Çevre bileziği</option></select>
    </label>
    <table className="story-mouth-rgb-measures">
      <caption>Kaynak PNG’lerden yeniden sayılan {selection==="focus"?"ağız odağı":"çevre bileziği"}</caption>
      <thead><tr><th scope="col">Ölçü</th><th scope="col">Ham fark</th><th scope="col">Nötre göre fark</th></tr></thead>
      <tbody>{rows.map(([key,before,after])=><tr key={key}><th scope="row">{key}</th><td>{before}</td><td>{after}</td></tr>)}</tbody>
    </table>
    <p>Turkuaz sınır ağız odağıdır; dış çizgi sekiz piksellik çevre bileziğini ayırır. Ham fark 0–255, nötre göre fark 0–510 kanal kodu aralığındadır.</p>
  </section>;
}
