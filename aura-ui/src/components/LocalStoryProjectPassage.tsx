import { useEffect, useRef, useState } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import {
  editPassage, emptyProjectPassage, inspectProjectPassage, integerWithin, makePassageReceipt, passageActors,
  passageBatch, PROJECT_PASSAGE_BOUNDS, PROJECT_PASSAGE_FILE,
  type PassageReceipt, type PassageSide, type ProjectPassageDraft,
} from "../spatial/storyProjectPassage";

type Props=Readonly<{ proof: CheckedStoryProject; workspaceSha: string }>;
const sides = {exit:"Çıkış",arrival:"Varış"} as const;
const { xMin,xMax,depthMin,depthMax }=PROJECT_PASSAGE_BOUNDS;

export default function LocalStoryProjectPassage({proof,workspaceSha}:Props) {
  const [opened,setOpened]=useState(false);
  return <section className="story-project-passage" aria-label="Paketler arası geçit taslağı">
    <h5>Paketler arası geçit</h5>
    <p>Asıl Godot teslim izi eşleşti. Bu taslak yalnız senin seçtiğin iki dilim arasında tek yönlü bir geçiş tarif eder.</p>
    <button className="astral-pill" type="button" aria-expanded={opened} onClick={()=>setOpened(!opened)}>
      {opened?"Geçit taslağını kapat":"Paket geçidini tasarla"}
    </button>
    {opened&&<PassageEditor proof={proof} workspaceSha={workspaceSha} />}
  </section>;
}

type Update=(field:keyof PassageSide,value:string)=>void;

function PassageInput({name,id,min,max,value,changed}:{
  name:string; id:string; min:number; max:number; value:string; changed:(next:string)=>void;
}) {
  return <label className="aura-stage-field">{name}
    <input aria-label={name} type="number" min={min} max={max} step={1} value={value}
      aria-describedby={id} onChange={event=>changed(event.currentTarget.value)} />
    <small id={id}>{min} ile {max} arasında tam santimetre.</small>
  </label>;
}

function FloorSketch({name,side}:{name:string; side:PassageSide}) {
  const x=integerWithin(side.x,xMin,xMax);
  const z=integerWithin(side.depth,depthMin,depthMax);
  const title=`${name} için yaklaşık yürüyüş şeridi`;
  return <figure className="story-passage-sketch">
    <svg role="img" aria-label={title} viewBox="0 0 310 96">
      <rect x="18" y="12" width="274" height="70" rx="8" fill="none" stroke="currentColor" />
      <path d="M155 12v70 M18 47h274" fill="none" stroke="currentColor" strokeDasharray="4 5" />
      {x!==undefined&&z!==undefined&&<circle
        cx={18+(x-xMin)*274/(xMax-xMin)} cy={82-(z-depthMin)*70/(depthMax-depthMin)}
        r="5" fill="Canvas" stroke="currentColor" strokeWidth="3" />}
    </svg>
    <figcaption>{x===undefined||z===undefined?"Konum henüz seçilmedi.":
      `Yatay ${x} cm, derinlik ${z} cm. Son yerleşimi Godot denetler.`}</figcaption>
  </figure>;
}

function SideFields({name,side,otherPackage,proof,changed}:{
  name: "exit" | "arrival"; side:PassageSide; otherPackage:string; proof:CheckedStoryProject; changed:Update;
}) {
  const label=sides[name];
  const pack=passageBatch(proof,side.package);
  return <fieldset className="story-passage-end">
    <legend>{label}</legend>
    <label className="aura-stage-field">{label} paketi
      <select aria-label={`${label} paketi`} value={side.package} onChange={event=>changed("package",event.currentTarget.value)}>
        <option value="">Paket seç</option>
        {proof.batches.filter(item=>name==="exit"||String(item.number)!==otherPackage).map(item=>
          <option value={item.number} key={item.number}>{item.number}. paket</option>)}
      </select>
    </label>
    <label className="aura-stage-field">{label} mekân dilimi
      <select aria-label={`${label} mekân dilimi`} value={side.room} disabled={!pack} onChange={event=>changed("room",event.currentTarget.value)}>
        <option value="">Mekân dilimi seç</option>
        {pack?.story.locations.map(room=><option key={room.id} value={room.id}>{room.label}</option>)}
      </select>
    </label>
    <label className="aura-stage-field">{label} işareti adı
      <input aria-label={`${label} işareti adı`} type="text" maxLength={54} value={side.name} onChange={event=>changed("name",event.currentTarget.value)} />
    </label>
    <div className="story-passage-coordinate">
      <PassageInput name={`${label} yatay konumu`} id={`story-passage-${name}-x`} min={xMin} max={xMax} value={side.x}
        changed={value=>changed("x",value)} />
      <PassageInput name={`${label} derinliği`} id={`story-passage-${name}-z`} min={depthMin} max={depthMax} value={side.depth}
        changed={value=>changed("depth",value)} />
    </div>
    <FloorSketch name={label} side={side} />
  </fieldset>;
}

function save(receipt:PassageReceipt) {
  const url=URL.createObjectURL(new Blob([receipt.byteView],{type:"application/json"}));
  const anchor=document.createElement("a");
  anchor.href=url;
  anchor.download=PROJECT_PASSAGE_FILE;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function PassageEditor({proof,workspaceSha}:Props) {
  const [draft,setDraft]=useState<ProjectPassageDraft>(emptyProjectPassage);
  const [accepted,setAccepted]=useState<PassageReceipt|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const recorded=useRef<HTMLElement|null>(null);
  const revision=useRef(0);
  const actors=passageActors(proof,draft.exit);
  const picked=actors.find(person=>person.id===draft.actor);
  useEffect(()=>()=>{revision.current++;},[]);
  useEffect(()=>{if(accepted)recorded.current?.focus();},[accepted]);

  function update(patch:(old:ProjectPassageDraft)=>ProjectPassageDraft) {
    revision.current++;
    setDraft(patch);
    setAccepted(null);
    setBusy(false);
    setError("");
  }
  async function review() {
    const current=++revision.current;
    setBusy(true);
    setError("");
    setAccepted(null);
    try {
      const sealed=await makePassageReceipt(inspectProjectPassage(proof,workspaceSha,draft));
      if(revision.current===current)setAccepted(sealed);
    } catch (reason) {
      if(revision.current===current)setError(reason instanceof Error?reason.message:"Geçit taslağı incelenemedi.");
    } finally { if(revision.current===current)setBusy(false); }
  }
  const change=(side:"exit"|"arrival"):Update=>(field,value)=>update(old=>editPassage(old,{side,field,value}));
  return <div className="story-passage-editor">
    <p>Kaynak paketler ve asıl Godot projesi değişmez. Geçidi denemek için ayrı bir yerel kopya oluşturulur.</p>
    <p>Her iki dilimdeki eşikleri kendin adlandır ve konumlandır. Aynı adlı mekânlar otomatik olarak birleşmez.</p>
    <div className="story-passage-ends">
      <SideFields name="exit" side={draft.exit} otherPackage="" proof={proof} changed={change("exit")} />
      <SideFields name="arrival" side={draft.arrival} otherPackage={draft.exit.package} proof={proof} changed={change("arrival")} />
    </div>
    <label className="aura-stage-field">Çıkış diliminin oyuncusu
      <select aria-label="Çıkış diliminin oyuncusu" value={draft.actor} disabled={!actors.length} onChange={event=>{
        const actor=event.currentTarget.value;
        update(old=>({...old,actor,portable:false}));
      }}>
        <option value="">Çıkış diliminden karakter seç</option>
        {actors.map(person=><option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}
      </select>
    </label>
    <label className="story-passage-permit">
      <input type="checkbox" checked={draft.portable} disabled={!picked||!draft.arrival.room} onChange={event=>{
        const portable=event.currentTarget.checked;
        update(old=>({...old,portable}));
      }} /> Seçili karakterin yalnız bu varış dilimine taşınmasına izin ver
    </label>
    <div className="story-passage-actions">
      <button className="astral-pill" disabled={busy} type="button" onClick={()=>void review()}>
        {busy?"Geçit izi hesaplanıyor…":"Geçidi incele"}</button>
      <button className="astral-pill" type="button" onClick={()=>update(emptyProjectPassage)}>Geçit taslağını temizle</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {accepted&&<section aria-label="İncelenen paket geçidi" tabIndex={-1} ref={recorded} className="story-passage-receipt">
      <h6>Geçit dosyası hazır</h6>
      <p>{accepted.verified.actorLabel}: {accepted.verified.sourceLabel} → {accepted.verified.destinationLabel}.</p>
      <dl className="aura-stage-receipt">
        <dt>Değişmeyen Godot teslim izi</dt><dd><code>{workspaceSha}</code></dd>
        <dt>Yeni geçit dosyasının izi</dt><dd><code data-story-passage-digest>{accepted.sha256}</code></dd>
      </dl>
      <p>Yerel <code>story_project_connector.py</code> aracında <code>goster</code> ile önce girdileri denetle.
        Deneme kopyası için <code>uret</code> ve yeni bir çıktı klasörü kullan.</p>
      <dl className="story-passage-cli">
        <dt>Değişmeyen kaynak klasörü</dt><dd><code>--calisma PROJE</code></dd>
        <dt>Önceden saklanan proje makbuzu</dt><dd><code>--teslim-onayi {workspaceSha}</code></dd>
        <dt>İndirilen geçit taslağı</dt><dd><code>--plan {PROJECT_PASSAGE_FILE}</code></dd>
        <dt>Yalnız deneme kopyası üretirken</dt>
        <dd><code>--onay {accepted.sha256} --cikti YENI_KLASOR</code></dd>
      </dl>
      <p>İndirmek, Godot’u çalıştırmaz veya dosyaları göndermez. Yürüyüşü ve çarpışmayı yerel kopyada doğrula.</p>
      <button className="astral-pill" type="button" onClick={()=>save(accepted)}>İncelenen geçidi indir</button>
    </section>}
  </div>;
}
