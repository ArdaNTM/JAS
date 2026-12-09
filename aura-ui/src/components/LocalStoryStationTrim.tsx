import { useId, useRef, useState } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import {
  STATION_DEFAULTS, STATION_FIELDS, STATION_FINISHES, STATION_LIMITS, STATION_PLAN_FILE, STATION_PROFILES,
  planStation, reopenStation, stationApproval, stationEntries, stationIssue, STATION_MAX_BYTES, type StationFinish, type StationProfile, type StationSettings,
} from "../spatial/storyStationTrim";

type Approval = Awaited<ReturnType<typeof stationApproval>>;
type Props = Readonly<{proof:CheckedStoryProject}>;
type NumberField = typeof STATION_FIELDS[number][0];
type Draft = Readonly<Record<NumberField,string> & { profil:StationProfile; bitis:StationFinish }>;
const initial:Draft = {
  baslangic_x_cm:String(STATION_DEFAULTS.baslangic_x_cm),genislik_cm:String(STATION_DEFAULTS.genislik_cm),
  yukseklik_cm:String(STATION_DEFAULTS.yukseklik_cm),goz_sayisi:String(STATION_DEFAULTS.goz_sayisi),
  profil:STATION_DEFAULTS.profil,bitis:STATION_DEFAULTS.bitis,
};

function measure(value:string):number { return /^-?[0-9]+$/u.test(value) ? Number(value) : NaN; }

function Elevation({settings}:{settings:StationSettings}) {
  const title=useId();
  const pattern=useId();
  const [tile,rim,edge,shadow]=STATION_FINISHES[settings.bitis].colors;
  const x=settings.baslangic_x_cm-STATION_LIMITS.left;
  const w=settings.genislik_cm;
  const bay=w/settings.goz_sayisi;
  const h=settings.yukseklik_cm;
  const bottom=172, top=bottom-h;
  return <figure style={{margin:"12px 0"}}>
    <svg viewBox="-25 12 840 191" role="img" aria-labelledby={title} style={{width:"100%",display:"block"}}>
      <title id={title}>Arka duvar ön görünüşü: {settings.goz_sayisi} göz, {w} santimetreye {h} santimetre, {STATION_PROFILES[settings.profil]}</title>
      <defs><pattern id={pattern} width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 12L12 0" fill="none" stroke="#ad805c"/></pattern></defs>
      <rect x="0" y="24" width="805" height="149" fill="#22282f"/>
      <rect x="717" y="24" width="88" height="149" fill={`url(#${pattern})`}/>
      <path d="M0 24V173H805" stroke="#97a5b2" fill="none"/>
      <rect x={x} y={top} width={w} height={h} fill={tile}/>
      <rect x={x} y={top} width={w} height={11} fill={edge}/>
      <rect x={x} y={top+14} width={w} height={4} fill={shadow}/>
      <rect x={x} y={bottom-10} width={w} height={10} fill={edge}/>
      {Array.from({length:settings.goz_sayisi},(_,i)=>{
        const left=x+i*bay+3, high=top+22, right=left+bay-6, low=bottom-17;
        const path=(p:number)=>`M${left+6+p} ${high+p} H${right-6-p} L${right-p} ${high+6+p} V${low-6-p} L${right-6-p} ${low-p} H${left+6+p} L${left+p} ${low-6-p} V${high+6+p} Z`;
        const center=(left+right)/2;
        return <g key={i}>
          <path d={path(0)} fill={rim}/>
          <path d={path(6)} fill={shadow}/>
          {settings.profil==="oyma" ? <g>
            <path d={`M${center} ${high+14} L${center+(right-left)*.25} ${(high+low)/2} L${center} ${low-13} L${center-(right-left)*.25} ${(high+low)/2} Z`} fill={tile} stroke={edge}/>
            {[-1,1].map(n=><path key={n} d={`M${center+n*(right-left)*.32} ${high+17} V${low-17}`} fill="none" stroke={edge} strokeWidth="2"/>)}
          </g> : Array.from({length:5},(_,j)=><path key={j} d={`M${center+(j-2)*(right-left)*.12} ${high+15} V${low-15}`} fill="none" stroke={j===2?edge:tile} strokeWidth="3"/>)}
        </g>;
      })}
      <path d={`M${x} 183v8h${w}v-8`} fill="none" stroke="currentColor"/>
    </svg>
    <figcaption>{w} × {h} cm · {settings.goz_sayisi} göz · Göz başına {bay.toFixed(1).replace(".",",")} cm. Taralı alan mevcut kemere ayrılmıştır. Bu çizim ışık veya oyun önizlemesi değildir.</figcaption>
  </figure>;
}

export default function LocalStoryStationTrim({proof}:Props) {
  const entries=stationEntries(proof);
  const [room,setRoom]=useState("");
  const [draft,setDraft]=useState(initial);
  const [review,setReview]=useState<Approval|null>(null);
  const [accepted,setAccepted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState("");
  const [notice,setNotice]=useState("");
  const picker=useRef<HTMLInputElement|null>(null);
  const generation=useRef(0);
  const entry=entries.find(item=>item.key===room);
  const settings:StationSettings={
    baslangic_x_cm:measure(draft.baslangic_x_cm),genislik_cm:measure(draft.genislik_cm),
    yukseklik_cm:measure(draft.yukseklik_cm),goz_sayisi:measure(draft.goz_sayisi),profil:draft.profil,bitis:draft.bitis,
  };
  const error=stationIssue(settings);
  function invalidate() {
    generation.current++;
    setReview(null); setAccepted(false); setProblem(""); setNotice(""); setBusy(false);
  }
  function update<K extends keyof Draft>(key:K,value:Draft[K]) {
    invalidate();
    setDraft(old=>({...old,[key]:value}));
  }
  async function prepare() {
    if (!entry || error || busy) return;
    invalidate();
    const waiting=generation.current;
    setBusy(true);
    try {
      const current=await stationApproval(planStation(entry,settings));
      if (waiting===generation.current) setReview(current);
    } catch (reason) {
      if (waiting===generation.current) setProblem(reason instanceof Error?reason.message:"Kaplama izi hazırlanamadı.");
    } finally { if (waiting===generation.current) setBusy(false); }
  }
  async function restore(file:File|null) {
    if (!file) return;
    invalidate();
    const waiting=generation.current;
    try {
      if (!file.size || file.size>STATION_MAX_BYTES) throw new Error("Kaplama dosyası boş veya boyut sınırını aşıyor.");
      const bytes=await file.arrayBuffer();
      if(waiting!==generation.current)return;
      const result=reopenStation(bytes,entries);
      const value=result.plan;
      setRoom(result.entry.key);
      setDraft({
        baslangic_x_cm:String(value.baslangic_x_cm),genislik_cm:String(value.genislik_cm),
        yukseklik_cm:String(value.yukseklik_cm),goz_sayisi:String(value.goz_sayisi),
        profil:value.profil,bitis:value.bitis,
      });
      setNotice("Taslak açıldı. Önceki dosya onayı aktarılmadı.");
    } catch (reason) {
      if (waiting===generation.current) setProblem(reason instanceof Error?reason.message:"Kaplama taslağı açılamadı.");
    }
  }
  function download() {
    if (!review || !accepted) return;
    const url=URL.createObjectURL(new Blob([review.text],{type:"application/json;charset=utf-8"}));
    const a=document.createElement("a");
    a.href=url;
    a.download=STATION_PLAN_FILE;
    a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1200);
  }
  return <section aria-label="Peron duvarı kaplaması" className="story-project-passage">
    <h5>Peron duvarı kaplaması</h5>
    <p>Özgün kaplama gözleri, bordürleri ve gerçek girintiyle arka duvarı zenginleştir.
      Taslak yerelde kalır; tarayıcı Blender çalıştırmaz veya eski oyunu değiştirmez.</p>
    {!entries.length ? <p>Bu teslimde kaplamaya uygun bir giriş mekânı yok.</p>:<>
      <button type="button" className="astral-pill" onClick={()=>picker.current?.click()}>İndirilen kaplama taslağını aç</button>
      <input ref={picker} hidden aria-label="Kaplama taslağı dosyası" type="file" accept=".json,application/json"
             onChange={event=>{const file=event.target.files?.[0]??null;event.target.value="";void restore(file);}}/>
      {notice&&<p role="status">{notice}</p>}
      <label>Mekân <select value={room} onChange={event=>{invalidate();setRoom(event.target.value);}}>
        <option value="">Paket ve mekân seç</option>
        {entries.map(item=><option key={item.key} value={item.key}>Paket {item.batch.number} · {item.label} ({item.id})</option>)}
      </select></label>
      <fieldset disabled={!entry}>
        <legend>Gerçek kesit ve fiziksel yüzey</legend>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(150px,100%),1fr))",gap:".6rem"}}>
          {STATION_FIELDS.map(([key,label,min,max])=><label key={key}>{label} <input style={{display:"block",width:"100%",boxSizing:"border-box"}} type="number" step={1} min={min} max={max}
             value={draft[key]} onChange={event=>update(key,event.target.value)}/></label>)}
          <label>Kesit <select value={draft.profil} onChange={event=>update("profil",event.target.value as StationProfile)}>
            {Object.entries(STATION_PROFILES).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Yüzey <select value={draft.bitis} onChange={event=>update("bitis",event.target.value as StationFinish)}>
            {Object.entries(STATION_FINISHES).map(([id,{label}])=><option key={id} value={id}>{label}</option>)}
          </select></label>
        </div>
      </fieldset>
      {entry && (error?<p role="status">{error}</p>:<Elevation settings={settings}/>)}
      <button type="button" className="astral-pill" disabled={!entry||!!error||busy} onClick={()=>void prepare()}>
        {busy?"İz hesaplanıyor…":"Kaplama dosyasını incele"}</button>
      {problem&&<p role="alert">{problem}</p>}
      {review&&entry&&<div aria-label="Kaplama planı onayı">
        <p>Bu dosya yalnız Paket {entry.batch.number} içindeki {entry.label} için geçerlidir.</p>
        <dl style={{overflowWrap:"anywhere"}}>
          <dt>Paket dosyası</dt><dd>{entry.batch.name}</dd>
          <dt>Öykü paketi SHA-256</dt><dd><code>{review.plan.oyku_sha256}</code></dd>
          <dt>Kaplama SHA-256</dt><dd><code>{review.sha}</code></dd>
        </dl>
        <p>Ayrı yerel üretim için önce öykü paketini ve kaplama dosyasını
          <code> story_narrative_review.py goster --plan … --peron-kaplama-plani …</code> ile incele.
          Üretimde <code>--ayrintili-mekan</code> ve iki ayrı onay izi gerekir.</p>
        <label><input type="checkbox" checked={accepted} onChange={event=>setAccepted(event.target.checked)}/> Bu mekân ve kesit için dosyayı inceledim.</label>
        <button type="button" className="astral-pill" disabled={!accepted} onClick={download}>Onayladığım kaplama dosyasını indir</button>
      </div>}
    </>}
  </section>;
}
