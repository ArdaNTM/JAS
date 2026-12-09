import { useEffect, useRef, useState } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import LocalStoryProjectCorrectionInput from "./LocalStoryProjectCorrectionInput";
import LocalStoryPassageCorrectionProgress from "./LocalStoryPassageCorrectionProgress";
import LocalStoryPassageCorrectionCompare from "./LocalStoryPassageCorrectionCompare";
import { chooseCorrectedArrival, chooseCorrectedDeparture, type RoleRouteCorrection } from "../spatial/storyRoleRouteCorrection";
import {
  newStoryRouteHistory, projectRouteContent, PROJECT_REVISION_LIMIT, recordStoryRouteRevision,
  stepStoryRouteRevision, type StoryRouteHistory, type StoryRouteRevisionContent,
} from "../spatial/storyProjectRevision";
import { PROJECT_ROUTE_IMPORT_BYTES, readProjectRouteDraft } from "../spatial/storyProjectDiamondImport";
import {
  editPassage, emptyProjectPassage, inspectProjectPassage, integerWithin, makePassageReceipt, passageActors,
  passageBatch, PROJECT_PASSAGE_BOUNDS, PROJECT_PASSAGE_FILE, PROJECT_ROUTE_FILE, PROJECT_ROUTE_LIMITS,
  changeRouteLength, editRouteEdge, emptyProjectRoute, inspectProjectRoute, makeRouteReceipt, pickRouteActor,
  blankObservation, inspectProjectObservations, makeObservationReceipt, observationRooms, pruneObservations,
  OBSERVATION_STYLES, PROJECT_OBSERVATION_FILE, PROJECT_OBSERVATION_LIMITS,
  blankDecision, inspectProjectDecisions, makeDecisionReceipt, PROJECT_DECISION_FILE, PROJECT_DECISION_LIMITS,
  type DecisionDraft, type ProjectDecision, type ProjectDecisionReceipt,
  blankBranch, inspectProjectBranches, makeBranchReceipt, PROJECT_BRANCH_FILE,
  type BranchDraft, type ProjectBranch, type ProjectBranchReceipt,
  diamondRooms, emptyProjectDiamond, inspectProjectDiamond, makeDiamondReceipt, PROJECT_DIAMOND_FILE,
  DIAMOND_EDGE_ROLES, type ProjectDiamondReceipt,
  type ObservationDraft, type ObservationRoom, type ProjectObservationReceipt,
  type PassageReceipt, type PassageSide, type ProjectPassageDraft, type ProjectRouteDraft, type ProjectRouteReceipt,
} from "../spatial/storyProjectPassage";

import LocalStoryDiamondCorrection, { DiamondAlignment,PriorDiamondStop } from "./LocalStoryDiamondCorrection";
import { retireChangedDiamondAnchors } from "../spatial/storyRoleDiamondProgress";
import type { DiamondCorrection } from "../spatial/storyRoleDiamondCorrection";
import LocalStoryStationTrim from "./LocalStoryStationTrim";
import LocalStoryLightingDecor from "./LocalStoryLightingDecor";
import LocalStoryLedgerDecor from "./LocalStoryLedgerDecor";
import LocalStoryClueProgress from "./LocalStoryClueProgress";
import LocalStoryClueCorrection, { PriorCluePoint } from "./LocalStoryClueCorrection";
import type { ClueCorrection } from "../spatial/storyRoleClueCorrection";
import { inspectProjectClueRoute,makeClueRouteReceipt,PROJECT_CLUE_ROUTE_FILE,type ProjectClueReceipt } from "../spatial/storyProjectClueRoute";

type Props=Readonly<{ proof: CheckedStoryProject; workspaceSha: string }>;
const sides = {exit:"Çıkış",arrival:"Varış"} as const;
const { xMin,xMax,depthMin,depthMax }=PROJECT_PASSAGE_BOUNDS;

export default function LocalStoryProjectPassage({proof,workspaceSha}:Props) {
  const [mode,setMode]=useState<"correction"|"clue-correction"|"diamond-correction"|"clues"|"passage"|"route"|"observations"|"decisions"|"branches"|"diamond"|"ledger"|"lighting"|"station-trim"|null>(null);
  return <section className="story-project-passage" aria-label="Paketler arası geçit taslağı">
    <h5>Paketler arası geçit</h5>
    <p>Asıl Godot teslim izi eşleşti. Tek geçit, sıralı rota veya seyri yerel gözlemlerle ilerleyen bir rota hazırlayabilirsin.</p>
    <div className="story-passage-actions">
      <button className="astral-pill" type="button" aria-expanded={mode==="correction"}
        onClick={()=>setMode(mode==="correction"?null:"correction")}>
        {mode==="correction"?"Geçit düzeltmesini kapat":"Önceki geçit düzeltmesini aç"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="clue-correction"}
        onClick={()=>setMode(mode==="clue-correction"?null:"clue-correction")}>
        {mode==="clue-correction"?"İpuçlu rota düzeltmesini kapat":"İpuçlu rota düzeltmesini aç"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="diamond-correction"}
        onClick={()=>setMode(mode==="diamond-correction"?null:"diamond-correction")}>
        {mode==="diamond-correction"?"Ayrım düzeltmesini kapat":"Ayrım düzeltmesini aç"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="clues"}
        onClick={()=>setMode(mode==="clues"?null:"clues")}>
        {mode==="clues"?"İpuçlu rotayı kapat":"İpuçlu rotayı tasarla"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="passage"} onClick={()=>setMode(mode==="passage"?null:"passage")}>
        {mode==="passage"?"Geçit taslağını kapat":"Paket geçidini tasarla"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="route"} onClick={()=>setMode(mode==="route"?null:"route")}>
        {mode==="route"?"Rota taslağını kapat":"Paket rotasını tasarla"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="observations"}
        onClick={()=>setMode(mode==="observations"?null:"observations")}>
        {mode==="observations"?"Gözlem rotasını kapat":"Gözlem rotasını tasarla"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="decisions"}
        onClick={()=>setMode(mode==="decisions"?null:"decisions")}>
        {mode==="decisions"?"Karar rotasını kapat":"Karar rotasını tasarla"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="branches"}
        onClick={()=>setMode(mode==="branches"?null:"branches")}>
        {mode==="branches"?"Sonuç rotasını kapat":"Sonuç rotasını tasarla"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="station-trim"}
        onClick={()=>setMode(mode==="station-trim"?null:"station-trim")}>
        {mode==="station-trim"?"Peron kaplamasını kapat":"Peron kaplamasını tasarla"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="lighting"}
        onClick={()=>setMode(mode==="lighting"?null:"lighting")}>
        {mode==="lighting"?"Sahne ışığını kapat":"Sahne ışığı taslağını aç"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="ledger"}
        onClick={()=>setMode(mode==="ledger"?null:"ledger")}>
        {mode==="ledger"?"Defter dekorunu kapat":"Defter dekorunu aç"}
      </button>
      <button className="astral-pill" type="button" aria-expanded={mode==="diamond"}
        onClick={()=>setMode(mode==="diamond"?null:"diamond")}>
        {mode==="diamond"?"Ayrım rotasını kapat":"Ayrım rotasını tasarla"}
      </button>
    </div>
    {mode&&<p>Bu taslağı kapatmak veya diğer tasarıma geçmek, taslağı ve dosya onayını bırakır.</p>}
    {mode==="station-trim"&&<LocalStoryStationTrim key={workspaceSha} proof={proof} />}
    {mode==="lighting"&&<LocalStoryLightingDecor key={workspaceSha} proof={proof} workspaceSha={workspaceSha} />}
    {mode==="ledger"&&<LocalStoryLedgerDecor key={workspaceSha} proof={proof} workspaceSha={workspaceSha} />}
    {mode==="correction"&&<LocalStoryProjectCorrectionInput proof={proof} workspaceSha={workspaceSha}>
      {correction=><PassageEditor key={correction.digest} proof={proof} workspaceSha={workspaceSha} correction={correction} />}
    </LocalStoryProjectCorrectionInput>}
    {mode==="clue-correction"&&<LocalStoryClueCorrection proof={proof} workspaceSha={workspaceSha}>
      {note=><RouteEditor key={note.digest} proof={proof} workspaceSha={workspaceSha} withObservations withClues correctionNote={note} />}
    </LocalStoryClueCorrection>}
    {mode==="diamond-correction"&&<LocalStoryDiamondCorrection proof={proof} workspaceSha={workspaceSha}>
      {note=><RouteEditor key={note.digest} proof={proof} workspaceSha={workspaceSha} withObservations withBranches
        withDiamond correctionNote={note} />}
    </LocalStoryDiamondCorrection>}
    {mode==="clues"&&<RouteEditor key={workspaceSha+"-ipuclari"} proof={proof} workspaceSha={workspaceSha} withObservations withClues />}
    {mode==="passage"&&<PassageEditor proof={proof} workspaceSha={workspaceSha} />}
    {mode==="route"&&<RouteEditor key="route" proof={proof} workspaceSha={workspaceSha} />}
    {mode==="observations"&&<RouteEditor key={workspaceSha} proof={proof} workspaceSha={workspaceSha} withObservations />}
    {mode==="decisions"&&<RouteEditor key={workspaceSha+"-karar"} proof={proof} workspaceSha={workspaceSha}
      withObservations withDecisions />}
    {mode==="branches"&&<RouteEditor key={workspaceSha+"-sonuc"} proof={proof} workspaceSha={workspaceSha}
      withObservations withBranches />}
    {mode==="diamond"&&<RouteEditor key={workspaceSha+"-ayrim"} proof={proof} workspaceSha={workspaceSha}
      withObservations withBranches withDiamond />}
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

function SideFields({name,side,otherPackage,proof,changed,step}:{
  name: "exit" | "arrival"; side:PassageSide; otherPackage:string; proof:CheckedStoryProject; changed:Update; step?: number;
}) {
  const label=step===undefined?sides[name]:`${step}. geçit · ${sides[name]}`;
  const fieldId=step===undefined?`story-passage-${name}`:`story-route-${step}-${name}`;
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
        {pack?.story.locations.map(room=><option key={room.id} value={room.id}>
          {step===undefined?room.label:`${room.label} · ${room.id}`}
        </option>)}
      </select>
    </label>
    <label className="aura-stage-field">{label} işareti adı
      <input aria-label={`${label} işareti adı`} type="text" maxLength={step===undefined?54:PROJECT_ROUTE_LIMITS.labelChars*2} value={side.name} onChange={event=>changed("name",event.currentTarget.value)} />
    </label>
    <div className="story-passage-coordinate">
      <PassageInput name={`${label} yatay konumu`} id={`${fieldId}-x`} min={xMin} max={xMax} value={side.x}
        changed={value=>changed("x",value)} />
      <PassageInput name={`${label} derinliği`} id={`${fieldId}-z`} min={depthMin} max={depthMax} value={side.depth}
        changed={value=>changed("depth",value)} />
    </div>
    <FloorSketch name={label} side={side} />
  </fieldset>;
}

function save(receipt:Pick<PassageReceipt,"byteView">,filename=PROJECT_PASSAGE_FILE) {
  const url=URL.createObjectURL(new Blob([receipt.byteView],{type:"application/json"}));
  const anchor=document.createElement("a");
  anchor.href=url;
  anchor.download=filename;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function PassageEditor({proof,workspaceSha,correction}:Props&{correction?:RoleRouteCorrection}) {
  const [target,setTarget]=useState("");
  const [compared,setCompared]=useState(false);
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

  function update(patch:(old:ProjectPassageDraft)=>ProjectPassageDraft,keepComparison=false) {
    revision.current++;
    if(!keepComparison)setCompared(false);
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
      if(correction&&!compared)throw Error("Yeni eşik adlarını ve konumlarını önce karşılaştır.");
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
    {correction&&<LocalStoryPassageCorrectionProgress draft={draft} reference={correction} proof={proof}
      begin={()=>{update(old=>({...old,portable:false}));return revision.current;}}
      stillEditing={ticket=>revision.current===ticket} replace={value=>{setTarget("");update(()=>value);}} />}
    {correction&&<section aria-label="Önceki eşikler ve yeni dilim seçimi">
      <h6>Önceki eşikler ve yeni dilim seçimi</h6>
      <p>Önceki değerler yalnız karşılaştırma içindir. Bir dilim düğmesini kullanmak o tarafın yeni
        işaret adı ve koordinatlarını boşaltır; yeni taşımaya izin vermez.</p>
      <ul>
        <li>Çıkış: {correction.departure.name} · <code>{correction.departure.scene.id}</code>
          {" "}({correction.departure.x} / {correction.departure.depth} cm)</li>
        <li>Varış: {correction.arrival.name} · <code>{correction.arrival.scene.id}</code>
          {" "}({correction.arrival.x} / {correction.arrival.depth} cm)</li>
      </ul>
      <p>Yeni başlangıç: {correction.actor.name} (<code>{correction.actor.id}</code>) · <code>{correction.actor.start.id}</code></p>
      <button className="astral-pill" type="button" onClick={()=>{
        setTarget("");update(old=>chooseCorrectedDeparture(old,correction));
      }}>Oyuncunun doğrulanan yeni çıkışını seç</button>
      <label className="aura-stage-field">İncelenecek yeni varış dilimi
        <select aria-label="İncelenecek yeni varış dilimi" value={target} onChange={event=>setTarget(event.currentTarget.value)}>
          <option value="">Yeni varış dilimi seç</option>
          {correction.targets.map(site=><option key={site.id} value={site.id}
            disabled={draft.exit.package===String(site.packet)}>{site.label} · {site.id}</option>)}
        </select>
      </label>
      <button className="astral-pill" type="button" disabled={!draft.exit.package||!target||
        correction.targets.some(site=>site.id===target&&String(site.packet)===draft.exit.package)}
        onClick={()=>update(old=>chooseCorrectedArrival(old,correction,target))}>Seçili yeni varış dilimini kullan</button>
      <p>İstersen aşağıdaki paket ve mekân listelerinden farklı bir çıkış veya varışı da açıkça seçebilirsin.</p>
    </section>}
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
    {correction&&<LocalStoryPassageCorrectionCompare draft={draft} reference={correction} proof={proof}
      reviewed={compared} change={checked=>{update(old=>({...old,portable:false}),true);setCompared(checked);}} />}
    <label className="story-passage-permit">
      <input type="checkbox" checked={draft.portable} disabled={!picked||!draft.arrival.room||(!!correction&&!compared)} onChange={event=>{
        const portable=event.currentTarget.checked;
        update(old=>({...old,portable}),true);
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


function ObservationFields({proof,room,stage,rows,player,update,oneClue=false}:{
  proof:CheckedStoryProject; room:ObservationRoom; stage:number; rows:readonly ObservationDraft[]; player:string;
  update:(change:(old:readonly ObservationDraft[])=>readonly ObservationDraft[])=>void;oneClue?:boolean;
}) {
  const limits=PROJECT_OBSERVATION_LIMITS;
  const residents=passageActors(proof,room.side).filter(actor=>actor.id!==player);
  const edit=(index:number,field:keyof ObservationDraft,value:string)=>
    update(old=>old.map((row,j)=>j===index?{...row,[field]:value}:row));
  const move=(index:number,delta:number)=>update(old=>{
    if(index<0||index>=old.length||index+delta<0||index+delta>=old.length)return old;
    const created=[...old];
    [created[index],created[index+delta]]=[created[index+delta],created[index]];
    return created;
  });
  return <section aria-label={`${stage}. mekân gözlemleri`} className="story-passage-editor">
    <h6>{stage}. mekân · {room.label}</h6>
    <p>{oneClue?"Yerel ipucu incelenmeden sonraki eşik açılmaz.":"İlk nesneyi inceleyince sıradaki açılır. Mekânın bütün gözlemleri bitmeden sonraki eşik açılmaz."}</p>
    {rows.map((row,index)=>{
      const display=oneClue?`${stage}. mekân ipucu`:`${stage}. mekân · ${index+1}. gözlem`;
      const id=`story-observation-${stage}-${index+1}`;
      return <fieldset key={index} className="story-passage-end">
        <legend>{display}</legend>
        <label className="aura-stage-field">{display} adı
          <input aria-label={`${display} adı`} type="text" maxLength={limits.titleChars*2} value={row.name}
            onChange={event=>edit(index,"name",event.currentTarget.value)} />
        </label>
        <label className="aura-stage-field">{display} metni
          <input aria-label={`${display} metni`} type="text" maxLength={limits.clueChars*2} value={row.clue}
            onChange={event=>edit(index,"clue",event.currentTarget.value)} />
        </label>
        {!oneClue&&<label className="aura-stage-field">{display} nesnesi
          <select aria-label={`${display} nesnesi`} value={row.style} onChange={event=>edit(index,"style",event.currentTarget.value)}>
            <option value="">Nesne türü seç</option>
            {Object.entries(OBSERVATION_STYLES).map(([name,label])=><option value={name} key={name}>{label}</option>)}
          </select>
        </label>}
        <label className="aura-stage-field">{display} ile ilişkili kişi (isteğe bağlı)
          <select aria-label={`${display} ile ilişkili kişi`} value={row.resident}
            onChange={event=>edit(index,"resident",event.currentTarget.value)}>
            <option value="">Kişiye bağlama</option>
            {residents.map(person=><option key={person.id} value={person.id}>{person.name} · {person.id}</option>)}
          </select>
        </label>
        <div className="story-passage-coordinate">
          <PassageInput name={`${display} yatay konumu`} id={id+"-x"} min={xMin} max={xMax} value={row.x}
            changed={value=>edit(index,"x",value)} />
          <PassageInput name={`${display} derinliği`} id={id+"-depth"} min={depthMin} max={depthMax} value={row.depth}
            changed={value=>edit(index,"depth",value)} />
        </div>
        {!oneClue&&<div className="story-passage-actions">
          <button type="button" className="astral-pill" disabled={index===0}
            aria-label={`${display} önceye taşı`} onClick={()=>move(index,-1)}>Önceye taşı</button>
          <button type="button" className="astral-pill" disabled={index===rows.length-1}
            aria-label={`${display} sonraya taşı`} onClick={()=>move(index,1)}>Sonraya taşı</button>
          <button type="button" className="astral-pill" disabled={rows.length===1}
            aria-label={`${display} çıkar`} onClick={()=>update(old=>old.filter((_,j)=>j!==index))}>Çıkar</button>
        </div>}
      </fieldset>;
    })}
    {!oneClue&&<button type="button" className="astral-pill" disabled={rows.length>=limits.stations}
      onClick={()=>update(old=>[...old,blankObservation()])}>{stage}. mekâna gözlem ekle</button>}
  </section>;
}

function DecisionFields({room,stage,value,update}:{
  room:ObservationRoom;stage:number;value:DecisionDraft;update:(field:keyof DecisionDraft,text:string)=>void;
}) {
  const title=`${stage}. mekân kararı`;
  const limits=PROJECT_DECISION_LIMITS;
  const texts = [
    ["question","sorusu",limits.question],["first","birinci seçeneği",limits.option],
    ["second","ikinci seçeneği",limits.option],["retry","tekrar yanıtı",limits.reply],["accept","dayanaklı yanıtı",limits.reply],
  ] as const;
  return <fieldset className="story-passage-end">
    <legend>{title}</legend>
    <p>{room.label}. Soru ancak bu mekândaki tüm gözlemler tamamlandıktan sonra açılır.
      Yanlış seçim sonraki eşiği açmaz; yerel oyuncu tekrar deneyebilir.</p>
    {texts.map(([field,label,limit])=><label key={field} className="aura-stage-field">{title} {label}
      <input aria-label={`${title} ${label}`} type="text" maxLength={limit*2} value={value[field]}
        onChange={event=>update(field,event.currentTarget.value)} />
    </label>)}
    <label className="aura-stage-field">{title} dayanaklı seçeneği
      <select aria-label={`${title} dayanaklı seçeneği`} value={value.right}
        onChange={event=>update("right",event.currentTarget.value)}>
        <option value="">Dayanaklı seçeneği seç</option>
        <option value="0">Birinci seçenek</option>
        <option value="1">İkinci seçenek</option>
      </select>
    </label>
  </fieldset>;
}

function DecisionReview({decision}:{decision:ProjectDecision}) {
  return <section aria-label="Onaylanan yerel karar">
    <p><strong>{decision.soru}</strong></p>
    <ol>{decision.secenekler.map((option,i)=><li key={i}>
      {option}{decision.dogru===i&&<> · <strong>Dayanaklı seçenek</strong></>}
    </li>)}</ol>
    <p>Tekrar yanıtı: {decision.yanlis_yanit}</p>
    <p>Dayanaklı yanıt: {decision.dogru_yanit}</p>
  </section>;
}

function BranchFields({room,stage,value,earlier,update,portalChoice=false}:{
  room:ObservationRoom;stage:number;earlier:readonly ObservationRoom[];value:BranchDraft;portalChoice?:boolean;
  update:(field:keyof BranchDraft,text:string)=>void;
}) {
  const title=`${stage}. mekân sonucu`;
  const limits=PROJECT_DECISION_LIMITS;
  const texts = [
    ["question","sorusu",limits.question],["first","birinci seçeneği",limits.option],
    ["second","ikinci seçeneği",limits.option],["firstResult","birinci sonucu",limits.reply],
    ["secondResult","ikinci sonucu",limits.reply],
  ] as const;
  const memory = [["firstRecall","önceki birinci seçim anısı"],["secondRecall","önceki ikinci seçim anısı"]] as const;
  return <fieldset className="story-passage-end">
    <legend>{title}</legend>
    <p>{room.label}. {portalChoice
      ?"İlk seçenek ilk ayrım geçidini, ikinci seçenek ikinci ayrım geçidini açar."
      :"İki seçim de geçerlidir ve farklı bir sonuç gösterir. Bu karar geçidin hedefini değiştirmez."}</p>
    {texts.map(([field,label,limit])=><label key={field} className="aura-stage-field">{title} {label}
      <input aria-label={`${title} ${label}`} type="text" maxLength={limit*2} value={value[field]}
        onChange={event=>update(field,event.currentTarget.value)} />
    </label>)}
    <label className="aura-stage-field">{title} önceki mekânı (isteğe bağlı)
      <select aria-label={`${title} önceki mekânı`} value={value.recall} disabled={!earlier.length}
        onChange={event=>update("recall",event.currentTarget.value)}>
        <option value="">Önceki kararı anma</option>
        {earlier.map(prior=><option key={prior.key} value={prior.key}>{prior.label}</option>)}
      </select>
    </label>
    {value.recall&&memory.map(([field,label])=><label key={field} className="aura-stage-field">{title} {label}
      <input aria-label={`${title} ${label}`} type="text" maxLength={limits.reply*2} value={value[field]}
        onChange={event=>update(field,event.currentTarget.value)} />
    </label>)}
  </fieldset>;
}

function BranchReview({choice}:{choice:ProjectBranch}) {
  return <section aria-label="Onaylanan öykü sonucu">
    <p><strong>{choice.soru}</strong></p>
    <ol>{choice.secenekler.map((label,i)=><li key={i}>{label} → {choice.sonuclar[i]}</li>)}</ol>
    {choice.hatirla&&<>
      <p>Hatırlanan kesin mekân: paket {choice.hatirla.paket} · <code>{choice.hatirla.mekan}</code>.</p>
      <ol>{choice.hatirla.yanitlar.map((memory,i)=><li key={i}>{memory}</li>)}</ol>
    </>}
  </section>;
}

function RouteEditor({proof,workspaceSha,withObservations=false,withDecisions=false,withBranches=false,withDiamond=false,withClues=false,correctionNote}:
  Props&{withObservations?:boolean;withDecisions?:boolean;withBranches?:boolean;withDiamond?:boolean;withClues?:boolean;correctionNote?:ClueCorrection|DiamondCorrection},
) {
  const diamondNote=correctionNote&&"stops" in correctionNote?correctionNote:null;
  const clueNote=correctionNote&&"clues" in correctionNote?correctionNote:null;
  const [alignment,setAlignment]=useState(false);
  const emptyDraft=()=>{
    if(withDiamond)return emptyProjectDiamond();
    const base=emptyProjectRoute();
    if(!correctionNote)return base;
    return {...base,edges:correctionNote.edges.map(()=>base.edges[0])};
  };
  const [history,setHistory]=useState(()=>newStoryRouteHistory(projectRouteContent(emptyDraft())));
  const exactHistory=useRef(history);
  const [portable,setPortable]=useState(false);
  const [historyNotice,setHistoryNotice]=useState("");
  const [reviewedLegs,setReviewedLegs]=useState<ReadonlySet<number>>(()=>new Set());
  const draft:ProjectRouteDraft={...history.current.content.draft,portable};
  const {observations:groups,decisions,branches}=history.current.content;
  const [accepted,setAccepted]=useState<ProjectRouteReceipt|ProjectObservationReceipt|ProjectDecisionReceipt|
    ProjectBranchReceipt|ProjectDiamondReceipt|ProjectClueReceipt|null>(null);
  const [observationPermit,setObservationPermit]=useState(false);
  const [decisionPermit,setDecisionPermit]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [importNotice,setImportNotice]=useState("");
  const heading=useRef<HTMLHeadingElement|null>(null);
  const result=useRef<HTMLElement|null>(null);
  const revision=useRef(0);
  const {minEdges,maxEdges,stagingCm}=PROJECT_ROUTE_LIMITS;
  const actors=passageActors(proof,draft.edges[0].exit);
  const picked=actors.find(person=>person.id===draft.actor);
  const selected=draft.edges.every(edge=>edge.exit.room&&edge.arrival.room);
  const rooms=withDiamond?diamondRooms(proof,draft):withObservations?observationRooms(proof,draft):[];
  const filename=withClues?PROJECT_CLUE_ROUTE_FILE:withDiamond?PROJECT_DIAMOND_FILE:withBranches?PROJECT_BRANCH_FILE:withDecisions?PROJECT_DECISION_FILE:withObservations?PROJECT_OBSERVATION_FILE:PROJECT_ROUTE_FILE;
  const version=withClues?3:withDiamond?7:withBranches?6:withDecisions?5:withObservations?4:2;
  const designTitle=withClues?"İpuçlu rota":withDiamond?"Ayrım rotası":withBranches?"Sonuç rotası":withDecisions?"Karar rotası":withObservations?"Gözlem rotası":"Sıralı paket rotası";
  const observedReceipt=accepted&&"rooms" in accepted.verified?accepted.verified:null;
  useEffect(()=>{
    heading.current?.focus();
    return ()=>{revision.current++;};
  },[]);
  useEffect(()=>{if(accepted)result.current?.focus();},[accepted]);

  function invalidateReceipt() {
    // Pending crypto from a prior revision cannot re-enable an obsolete download.
    revision.current++;
    setAccepted(null);
    setBusy(false);
    setError("");
  }
  function applyHistory(next:StoryRouteHistory) {
    exactHistory.current=next;
    setHistory(next);
  }
  function record(action:string, content:StoryRouteRevisionContent) {
    const next=recordStoryRouteRevision(exactHistory.current,action,content);
    if(next===exactHistory.current)return;
    applyHistory(next);
    setHistoryNotice("");
  }
  function revokeAll() {
    setPortable(false);
    setObservationPermit(false);
    setDecisionPermit(false);
    setReviewedLegs(new Set());
    setAlignment(false);
  }
  function moveHistory(direction:"back"|"forward") {
    const old=exactHistory.current;
    const next=stepStoryRouteRevision(old,direction);
    if(next===old)return;
    invalidateReceipt();
    revokeAll();
    applyHistory(next);
    setImportNotice("");
    setHistoryNotice((direction==="back"?old.current.action+" geri alındı.":next.current.action+" yeniden uygulandı.")
      +" Gerekli izinleri yeniden ver.");
  }
  function update(patch:(old:ProjectRouteDraft)=>ProjectRouteDraft,action="Rota alanı değişikliği") {
    invalidateReceipt();
    const before=exactHistory.current.current.content;
    const next=patch({...before.draft,portable});
    setPortable(withClues||diamondNote?false:next.portable);
    if(diamondNote)setAlignment(false);
    if(correctionNote)setReviewedLegs(new Set());
    if(withObservations)setObservationPermit(false);
    if(withDecisions||withBranches)setDecisionPermit(false);
    const retained=withBranches?pruneObservations(before.branches,proof,next):before.branches;
    const anchors=diamondNote?retireChangedDiamondAnchors(retained,next):{branches:retained,retired:0};
    record(action,projectRouteContent(next,
      withObservations?pruneObservations(before.observations,proof,next):before.observations,
      withDecisions?pruneObservations(before.decisions,proof,next):before.decisions,anchors.branches));
    if(anchors.retired)setHistoryNotice(`${anchors.retired} önceki ortak dayanak kaldırıldı; yeni dayanağı ayrı seç.`);
  }
  function updateObservations(room:ObservationRoom,change:(old:readonly ObservationDraft[])=>readonly ObservationDraft[]) {
    invalidateReceipt();
    setObservationPermit(false);
    if(withClues||diamondNote)setPortable(false);
    if(diamondNote)setAlignment(false);
    if(withDecisions||withBranches)setDecisionPermit(false);
    const before=exactHistory.current.current.content;
    record("Mekân gözlemi değişikliği",{...before,observations:{...before.observations,
      [room.key]:change(before.observations[room.key]??[blankObservation()])}});
  }
  function updateDecision(room:ObservationRoom,field:keyof DecisionDraft,value:string) {
    invalidateReceipt();
    setDecisionPermit(false);
    const before=exactHistory.current.current.content;
    record("Mekân kararı değişikliği",{...before,decisions:{...before.decisions,
      [room.key]:{...(before.decisions[room.key]??blankDecision()),[field]:value}}});
  }
  function updateBranch(room:ObservationRoom,field:keyof BranchDraft,value:string) {
    invalidateReceipt();
    if(diamondNote){setAlignment(false);setPortable(false);setObservationPermit(false);}
    setDecisionPermit(false);
    const before=exactHistory.current.current.content;
    const prior=before.branches[room.key]??blankBranch();
    const next={...prior,[field]:value};
    if(field==="recall"&&prior.recall!==value) {
      next.firstRecall="";
      next.secondRecall="";
    }
    record("Mekân sonucu değişikliği",{...before,branches:{...before.branches,[room.key]:next}});
  }
  async function reopenRoute(file:File|undefined) {
    if (!file) return;
    invalidateReceipt();
    const ticket=revision.current;
    revokeAll();
    setHistoryNotice("");
    setImportNotice("");
    if (file.size<1 || file.size>PROJECT_ROUTE_IMPORT_BYTES[version]) {
      setError(`Rota dosyası boş veya ${PROJECT_ROUTE_IMPORT_BYTES[version]/1024} KiB sınırının dışında.`);
      return;
    }
    setBusy(true);
    try {
      const bytes=await file.arrayBuffer();
      if(revision.current!==ticket)return;
      if(bytes.byteLength!==file.size)throw Error("Rota dosyasının boyutu okunurken değişti.");
      const reopened=readProjectRouteDraft(bytes,proof,workspaceSha,version);
      if(correctionNote&&reopened.draft.edges.length!==correctionNote.edges.length)
        throw Error("Açılan taslağın geçit sayısı düzeltme notuna uymuyor.");
      record("Rota dosyasının açılması",projectRouteContent(
        reopened.draft,reopened.observations,reopened.decisions,reopened.branches));
      setImportNotice((withDiamond?"Ayrım taslağı":"Rota taslağı")+" yeniden açıldı. "+
        (version>=5?"Oyuncu, gözlem ve seçim izinlerini yeniden ver."
           :version===3?"Yeni oyuncu ve ipucu izinlerini yeniden ver."
          :version===4?"Oyuncu ve gözlem izinlerini yeniden ver.":"Oyuncuyu taşıma iznini yeniden ver."));
    } catch (reason) {
      if(revision.current===ticket)setError(reason instanceof Error?reason.message:"Rota taslağı okunamadı.");
    } finally { if(revision.current===ticket)setBusy(false); }
  }
  async function review() {
    const current=++revision.current;
    setBusy(true);
    setError("");
    setAccepted(null);
    try {
      if(diamondNote&&!alignment)throw Error("İki yeni karar dalını ve birleşimini karşılaştırdığını işaretle.");
      if(correctionNote&&draft.edges.length!==reviewedLegs.size)throw Error("Her yeni geçidi öncekiyle karşılaştırıp ayrı işaretle.");
      const sealed=withClues?await makeClueRouteReceipt(inspectProjectClueRoute(proof,workspaceSha,draft,
        Object.fromEntries(Object.entries(groups).flatMap(([key,rows])=>rows[0]?[[key,rows[0]]]:[])),observationPermit)):
        withDiamond?await makeDiamondReceipt(inspectProjectDiamond(
        proof,workspaceSha,draft,groups,observationPermit,branches,decisionPermit)):
        withBranches?await makeBranchReceipt(inspectProjectBranches(
          proof,workspaceSha,draft,groups,observationPermit,branches,decisionPermit)):
        withDecisions?await makeDecisionReceipt(inspectProjectDecisions(
        proof,workspaceSha,draft,groups,observationPermit,decisions,decisionPermit)):
        withObservations?await makeObservationReceipt(inspectProjectObservations(
          proof,workspaceSha,draft,groups,observationPermit)):
          await makeRouteReceipt(inspectProjectRoute(proof,workspaceSha,draft));
      if(revision.current===current)setAccepted(sealed);
    } catch (reason) {
      if(revision.current===current)setError(reason instanceof Error?reason.message:"Paket rotası incelenemedi.");
    } finally { if(revision.current===current)setBusy(false); }
  }
  const change=(index:number,side:"exit"|"arrival"):Update=>
    (field,value)=>update(old=>editRouteEdge(old,index,{side,field,value}));
  return <section className="story-passage-editor" aria-label={designTitle+" taslağı"}>
    <h6 tabIndex={-1} ref={heading}>{designTitle} · Sürüm {version}</h6>
    <div className="story-passage-editor" aria-label="Rota düzenleme geçmişi" role="group">
      <div className="story-passage-actions">
        <button className="astral-pill" type="button" disabled={!history.past.length}
          onClick={()=>moveHistory("back")}>Rota değişikliğini geri al</button>
        <button className="astral-pill" type="button" disabled={!history.future.length}
          onClick={()=>moveHistory("forward")}>Rota değişikliğini yinele</button>
      </div>
      <p>Bu taslak açıkken en çok {PROJECT_REVISION_LIMIT} değişikliği geri alabilirsin.
        İnceleme ve izinler geri yüklenmez.</p>
      {historyNotice&&<p role="status">{historyNotice}</p>}
    </div>
    <div className="story-passage-editor">
      <label className="aura-stage-field">{withDiamond?"Önceden indirilen ayrım taslağını aç":"Önceden indirilen rota taslağını aç"}
        <input type="file" accept=".json,application/json" onChange={event=>{
          const file=event.currentTarget.files?.[0];
          event.currentTarget.value="";
          void reopenRoute(file);
        }} />
      </label>
      <p>Bu editörden indirilen dosya aynı Godot tesliminde düzenlenebilir. Dosya geçerliyse ekrandaki
        taslağın yerini alır. Oyunun ortasındaki kayıt veya önceden verilen izinler yüklenmez.</p>
      {importNotice&&<p role="status">{importNotice}</p>}
    </div>
    {diamondNote&&<LocalStoryClueProgress reference={diamondNote} proof={proof} draft={draft} groups={groups} branches={branches}
      epoch={()=>revision.current} revoke={()=>{invalidateReceipt();revokeAll();}}
      restore={opened=>record("Yarım ayrımı açma",projectRouteContent(opened.draft,opened.observations,
        undefined,"branches" in opened?opened.branches:undefined))} />}
    {clueNote&&<LocalStoryClueProgress reference={clueNote} proof={proof} draft={draft} groups={groups}
      epoch={()=>revision.current} revoke={()=>{invalidateReceipt();revokeAll();}}
      restore={opened=>record("Yarım ipuçlu rotayı açma",projectRouteContent(opened.draft,opened.observations))} />}
    {withObservations&&!withClues&&<p>Bu ekran 3B oyunu çalıştırmaz. Yerel Godot rotasında ilk mekândan sona kadar
      hangi fiziksel nesnelerin hangi sırayla inceleneceğini yazıp ayrı bir dosya hazırlarsın.</p>}
    {withDiamond?<p>Dört ayrı mekân seç: ortak ayrım, iki farklı dal ve ortak birleşim. İlk iki geçit,
      ayrım mekânındaki birinci ve ikinci seçime bağlı. Son iki geçit kendi dalından aynı birleşime gider.
      Aynı mekândaki iki işaret en az {stagingCm} cm ayrı olmalı. Godot’ta seçilen dalın veya
      ortak birleşimin onaylı varışını bu cihaza kaydedebilirsin. Devam ederken o mekânın gözlemleri baştan başlar.</p>:<>
      <p>{minEdges}–{maxEdges} tek yönlü geçit seç. Her geçidin iki dilimini, işaret adını ve konumunu kendin gir.
        Aynı adlı mekânlar birleşmez; sonraki çıkış tam önceki varış diliminde olmalı.</p>
      <p>Ara dilimdeki varış ve sonraki çıkış işaretleri en az {stagingCm} cm ayrı olmalı.
        Bir dilime geri dönülmez. Zemini ve çarpışmayı ancak ayrı Godot kopyasında doğrulayabilirsin.</p>
    </>}
    <p role="status">{draft.edges.length} geçit taslağı. {withObservations
      ?"Rota değişikliği taşıma iznini kaldırır; her düzenleme önceki dosya onayını kaldırır."
      :"Her değişiklik taşıma iznini ve önceki dosya onayını kaldırır."}</p>
    {draft.edges.map((edge,index)=>{
      const previous=draft.edges[index-1]?.arrival;
      const previousBatch=previous&&passageBatch(proof,previous.package);
      const previousRoom=previousBatch?.story.locations.find(room=>room.id===previous.room);
      return <section key={index} aria-label={`${index+1}. geçit taslağı`}>
        <h6>{index+1}. geçit{withDiamond?" · "+DIAMOND_EDGE_ROLES[index]:""}</h6>
        {!withDiamond&&index>0&&<p>{previousBatch&&previousRoom
          ? `Bu çıkışı seçmen gereken dilim: ${previousRoom.label} · Paket ${previousBatch.number} · ${previousRoom.id}.`
          : "Önce önceki varışın paketini ve mekânını seç; burada hiçbir dilim otomatik doldurulmaz."}</p>}
        {correctionNote&&<section aria-label={`${index+1}. önceki ve yeni eşikler`}>
          <h6>Önceki çıkış ve varış · Salt okunur</h6>
          <PriorCluePoint old={correctionNote.edges[index].cikis} site={edge.exit} />
          <PriorCluePoint old={correctionNote.edges[index].varis} site={edge.arrival} />
        </section>}
        <div className="story-passage-ends">
          <SideFields step={index+1} name="exit" side={edge.exit} otherPackage="" proof={proof} changed={change(index,"exit")} />
          <SideFields step={index+1} name="arrival" side={edge.arrival} otherPackage={edge.exit.package} proof={proof} changed={change(index,"arrival")} />
        </div>
        {correctionNote&&<label className="story-passage-permit">
          <input type="checkbox" checked={reviewedLegs.has(index)}
            disabled={!edge.exit.room||!edge.arrival.room||!edge.exit.name.trim()||!edge.arrival.name.trim()||
              [edge.exit,edge.arrival].some(side=>integerWithin(side.x,xMin,xMax)===undefined||
                integerWithin(side.depth,depthMin,depthMax)===undefined)}
            onChange={event=>{
              invalidateReceipt();setPortable(false);setObservationPermit(false);setDecisionPermit(false);
              const next=new Set(reviewedLegs);if(event.currentTarget.checked)next.add(index);else next.delete(index);
              setReviewedLegs(next);
            }} /> {index+1}. yeni geçidi öncekiyle karşılaştırdım
        </label>}
      </section>;
    })}
    {!withDiamond&&!correctionNote&&<div className="story-passage-actions">
      <button className="astral-pill" type="button" disabled={draft.edges.length>=maxEdges}
        onClick={()=>update(old=>changeRouteLength(old,"append"))}>Rotaya geçit ekle</button>
      <button className="astral-pill" type="button" disabled={draft.edges.length<=minEdges}
        onClick={()=>update(old=>changeRouteLength(old,"remove-last"))}>Son geçidi çıkar</button>
    </div>}
    <label className="aura-stage-field">Rotanın ilk çıkışındaki oyuncu
      <select aria-label="Rotanın ilk çıkışındaki oyuncu" value={draft.actor} disabled={!actors.length} onChange={event=>{
        const actor=event.currentTarget.value;
        update(old=>pickRouteActor(old,actor));
      }}>
        <option value="">İlk çıkış diliminden karakter seç</option>
        {actors.map(person=><option key={person.id} value={person.id}>{person.name} · {person.role} · {person.id}</option>)}
      </select>
    </label>
    <label className="story-passage-permit">
      <input type="checkbox" checked={draft.portable} disabled={!picked||!selected} onChange={event=>{
        const portable=event.currentTarget.checked;
        invalidateReceipt();
        setObservationPermit(false);
        setDecisionPermit(false);
        setPortable(portable);
      }} /> Seçili oyuncunun yalnız bu rota boyunca taşınmasına izin ver
    </label>
    {withObservations&&<>
      {withClues?<p>Her dilime tek ipucu yaz. İpucunu tüm yerel eşiklerden en az 80 cm uzağa koy.
        Eski metin ve kişi otomatik aktarılmaz; aynı içeriği istiyorsan burada yeniden seç.</p>:<p>Her mekâna 1–3 gözlem ekle. Nesneleri birbirinden en az {PROJECT_OBSERVATION_LIMITS.separationCm} cm,
        eşiklerden {PROJECT_OBSERVATION_LIMITS.gateCm} cm uzağa koy.
        Mekân seçimini değiştirmek, artık aynı dilimde olmayan gözlem taslağını kaldırır.</p>}
      {!rooms.length&&<p>{withDiamond?"Gözlemler için önce ayrımı, iki dalı ve birleşimi tam olarak eşleştir."
        :"Gözlemler için önce birbirini izleyen tam mekân dilimlerini seç."}</p>}
      {rooms.map((room,i)=><section key={room.key}>
        {diamondNote&&<PriorDiamondStop old={diamondNote.stops[i]} site={room} index={i} />}
        {clueNote&&<section aria-label={`${i+1}. önceki ipucu`}>
          <h6>Önceki ipucu · Salt okunur</h6>
          <PriorCluePoint old={clueNote.clues[i]} site={room.side} />
          <p>{clueNote.clues[i].metin}</p>
          {clueNote.clues[i].karakter&&<p>Önceki kişi: <code>{clueNote.clues[i].karakter}</code></p>}
        </section>}
        <ObservationFields oneClue={withClues} proof={proof} room={room} stage={i+1} player={draft.actor}
          rows={groups[room.key]??[blankObservation()]} update={change=>updateObservations(room,change)} />
        {withDecisions&&<DecisionFields room={room} stage={i+1} value={decisions[room.key]??blankDecision()}
          update={(field,value)=>updateDecision(room,field,value)} />}
        {withBranches&&<BranchFields room={room} stage={i+1} earlier={rooms.slice(0,withDiamond?Math.min(i,1):i)}
          portalChoice={withDiamond&&i===0} value={branches[room.key]??blankBranch()}
          update={(field,value)=>updateBranch(room,field,value)} />}
      </section>)}
      <label className="story-passage-permit">
        <input type="checkbox" checked={observationPermit} disabled={!rooms.length} onChange={event=>{
          invalidateReceipt();
          setObservationPermit(event.currentTarget.checked);
        }} /> {withClues?"Yeni ipuçlarının yalnız bu dilimlere, gösterilen sırayla eklenmesine izin ver":"Bu gözlemlerin yalnız onaylı dilimlere, gösterilen sırayla eklenmesine izin ver"}
      </label>
    </>}
    {diamondNote&&<DiamondAlignment note={diamondNote} draft={draft} rooms={rooms}
      choices={rooms[0]?branches[rooms[0].key]:undefined} confirmed={alignment}
      change={next=>{invalidateReceipt();setAlignment(next);setPortable(false);setObservationPermit(false);setDecisionPermit(false);}} />}
    {withDecisions&&<label className="story-passage-permit">
      <input type="checkbox" checked={decisionPermit} disabled={!rooms.length} onChange={event=>{
        invalidateReceipt();
        setDecisionPermit(event.currentTarget.checked);
      }} /> Bu mekân kararlarını ve iki yanıtını yerel rota dosyasına eklemeye izin ver
    </label>}
    {withBranches&&<label className="story-passage-permit">
      <input type="checkbox" checked={decisionPermit} disabled={!rooms.length} onChange={event=>{
        invalidateReceipt();
        setDecisionPermit(event.currentTarget.checked);
      }} /> Seçim sonuçlarını ve gösterilen geçmiş dayanaklarını yerel dosyaya eklemeye izin ver
    </label>}
    <div className="story-passage-actions">
      <button className="astral-pill" disabled={busy} type="button" onClick={()=>void review()}>
        {busy?"Rota izi hesaplanıyor…":withClues?"İpuçlu rotayı incele":withDiamond?"Ayrım rotasını incele":withBranches?"Sonuç rotasını incele":withDecisions?"Karar rotasını incele":withObservations?"Gözlem rotasını incele":"Rotayı incele"}</button>
      <button className="astral-pill" type="button" onClick={()=>update(emptyDraft,"Rota taslağını temizleme")}>Rota taslağını temizle</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {accepted&&<section aria-label={withDiamond?"İncelenen ayrım rotası":withBranches?"İncelenen sonuç rotası":withDecisions?"İncelenen karar rotası":withObservations?"İncelenen gözlem rotası":"İncelenen paket rotası"}
      tabIndex={-1} ref={result} className="story-passage-receipt">
      <h6>{withClues?"İpuçlu rota dosyası hazır · Sürüm 3":withDiamond?"Ayrım rotası dosyası hazır · Sürüm 7":withBranches?"Sonuç rotası dosyası hazır · Sürüm 6":withDecisions?"Karar rotası dosyası hazır · Sürüm 5":withObservations?"Gözlem rotası dosyası hazır · Sürüm 4":"Rota dosyası hazır · Sürüm 2"}</h6>
      <p>Taşınacak oyuncu: {accepted.verified.actorLabel} (<code>{accepted.verified.plan.oyuncu.kimlik}</code>).
        Kaynak paketler ve asıl Godot projesi değişmez.</p>
      <ol aria-label="Onaylanan sıralı geçitler">
        {accepted.verified.edges.map((edge,index)=>{
          const link=accepted.verified.plan.baglantilar[index];
          return <li key={link.kimlik}>
            <strong>{index+1}. geçit{withDiamond?" · "+DIAMOND_EDGE_ROLES[index]:""}:</strong> {edge.sourceLabel} (<code>{link.cikis.mekan}</code>) →
            {" "}{edge.destinationLabel} (<code>{link.varis.mekan}</code>).
            {" "}{link.cikis.ad} ({link.cikis.x_cm}, {link.cikis.derinlik_cm} cm) → {link.varis.ad} ({link.varis.x_cm}, {link.varis.derinlik_cm} cm).
            {edge.stagingDistance!==undefined&&` Önceki varıştan ${edge.stagingDistance.toLocaleString("tr-TR",{maximumFractionDigits:1})} cm uzakta.`}
          </li>;
        })}
      </ol>
      {"clueRooms" in accepted.verified&&<ol aria-label="Onaylanan sıralı mekân ipuçları">
        {accepted.verified.plan.ipuclari.map(clue=><li key={clue.paket+"-"+clue.mekan}>
          Paket {clue.paket} · <code>{clue.mekan}</code> · {clue.ad} ({clue.x_cm}, {clue.derinlik_cm} cm).
          {" "}{clue.metin} {clue.karakter&&<> Bağlı kişi: <code>{clue.karakter}</code>.</>}
        </li>)}
      </ol>}
      {observedReceipt&&<ol aria-label="Onaylanan sıralı mekân gözlemleri">
        {observedReceipt.plan.ipuclari.map((group,i)=><li key={observedReceipt.rooms[i].key}>
          <strong>{observedReceipt.rooms[i].label}</strong>
          <ol>{group.gozlemler.map((obs,j)=><li key={j}>
            {OBSERVATION_STYLES[obs.tur]} · {obs.ad} ({obs.x_cm}, {obs.derinlik_cm} cm).
            {obs.karakter&&<> Bağlı kişi: <code>{obs.karakter}</code>.</>}{" "}{obs.metin}
          </li>)}</ol>
          {"karar" in group&&(withBranches?<BranchReview choice={group.karar as ProjectBranch} />
            :<DecisionReview decision={group.karar as ProjectDecision} />)}
        </li>)}
      </ol>}
      <dl className="aura-stage-receipt">
        <dt>Değişmeyen Godot teslim izi</dt><dd><code>{workspaceSha}</code></dd>
        <dt>Yeni rota dosyasının izi</dt><dd><code data-story-route-digest>{accepted.sha256}</code></dd>
      </dl>
      <p>Yerel <code>story_project_connector.py</code> aracında <code>goster</code> ile girdileri denetle.
        Deneme kopyası üretmek istersen <code>uret</code> ve yeni bir çıktı klasörü kullan.</p>
      <dl className="story-passage-cli">
        <dt>Değişmeyen kaynak klasörü</dt><dd><code>--calisma PROJE</code></dd>
        <dt>Önceden saklanan proje makbuzu</dt><dd><code>--teslim-onayi {workspaceSha}</code></dd>
        <dt>İndirilen rota taslağı</dt><dd><code>--plan {filename}</code></dd>
        <dt>Yalnız deneme kopyası üretirken</dt>
        <dd><code>--onay {accepted.sha256} --cikti YENI_KLASOR</code></dd>
      </dl>
      <p>İndirmek bir dosya hazırlar. Godot çalışmaz, dosya gönderilmez ve yürünebilirlik doğrulanmış sayılmaz.</p>
      <button className="astral-pill" type="button" onClick={()=>save(accepted,filename)}>{withClues?"İncelenen ipuçlu rotayı indir":withDiamond?"İncelenen ayrım rotasını indir":withBranches?"İncelenen sonuç rotasını indir":withDecisions?"İncelenen karar rotasını indir":withObservations?"İncelenen gözlem rotasını indir":"İncelenen rotayı indir"}</button>
    </section>}
  </section>;
}
