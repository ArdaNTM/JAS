import { useEffect, useRef, useState } from "react";
import type { CheckedStoryProject } from "../spatial/storyProjectPackages";
import {
  editPassage, emptyProjectPassage, inspectProjectPassage, integerWithin, makePassageReceipt, passageActors,
  passageBatch, PROJECT_PASSAGE_BOUNDS, PROJECT_PASSAGE_FILE, PROJECT_ROUTE_FILE, PROJECT_ROUTE_LIMITS,
  changeRouteLength, editRouteEdge, emptyProjectRoute, inspectProjectRoute, makeRouteReceipt, pickRouteActor,
  blankObservation, inspectProjectObservations, makeObservationReceipt, observationRooms, pruneObservations,
  OBSERVATION_STYLES, PROJECT_OBSERVATION_FILE, PROJECT_OBSERVATION_LIMITS,
  type ObservationDraft, type ObservationGroups, type ObservationRoom, type ProjectObservationReceipt,
  type PassageReceipt, type PassageSide, type ProjectPassageDraft, type ProjectRouteDraft, type ProjectRouteReceipt,
} from "../spatial/storyProjectPassage";

type Props=Readonly<{ proof: CheckedStoryProject; workspaceSha: string }>;
const sides = {exit:"Çıkış",arrival:"Varış"} as const;
const { xMin,xMax,depthMin,depthMax }=PROJECT_PASSAGE_BOUNDS;

export default function LocalStoryProjectPassage({proof,workspaceSha}:Props) {
  const [mode,setMode]=useState<"passage"|"route"|"observations"|null>(null);
  return <section className="story-project-passage" aria-label="Paketler arası geçit taslağı">
    <h5>Paketler arası geçit</h5>
    <p>Asıl Godot teslim izi eşleşti. Tek geçit, sıralı rota veya seyri yerel gözlemlerle ilerleyen bir rota hazırlayabilirsin.</p>
    <div className="story-passage-actions">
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
    </div>
    {mode&&<p>Bu taslağı kapatmak veya diğer tasarıma geçmek, taslağı ve dosya onayını bırakır.</p>}
    {mode==="passage"&&<PassageEditor proof={proof} workspaceSha={workspaceSha} />}
    {mode==="route"&&<RouteEditor key="route" proof={proof} workspaceSha={workspaceSha} />}
    {mode==="observations"&&<RouteEditor key={workspaceSha} proof={proof} workspaceSha={workspaceSha} withObservations />}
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


function ObservationFields({proof,room,stage,rows,player,update}:{
  proof:CheckedStoryProject; room:ObservationRoom; stage:number; rows:readonly ObservationDraft[]; player:string;
  update:(change:(old:readonly ObservationDraft[])=>readonly ObservationDraft[])=>void;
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
    <p>İlk nesneyi inceleyince sıradaki açılır. Mekânın bütün gözlemleri bitmeden sonraki eşik açılmaz.</p>
    {rows.map((row,index)=>{
      const display=`${stage}. mekân · ${index+1}. gözlem`;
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
        <label className="aura-stage-field">{display} nesnesi
          <select aria-label={`${display} nesnesi`} value={row.style} onChange={event=>edit(index,"style",event.currentTarget.value)}>
            <option value="">Nesne türü seç</option>
            {Object.entries(OBSERVATION_STYLES).map(([name,label])=><option value={name} key={name}>{label}</option>)}
          </select>
        </label>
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
        <div className="story-passage-actions">
          <button type="button" className="astral-pill" disabled={index===0}
            aria-label={`${display} önceye taşı`} onClick={()=>move(index,-1)}>Önceye taşı</button>
          <button type="button" className="astral-pill" disabled={index===rows.length-1}
            aria-label={`${display} sonraya taşı`} onClick={()=>move(index,1)}>Sonraya taşı</button>
          <button type="button" className="astral-pill" disabled={rows.length===1}
            aria-label={`${display} çıkar`} onClick={()=>update(old=>old.filter((_,j)=>j!==index))}>Çıkar</button>
        </div>
      </fieldset>;
    })}
    <button type="button" className="astral-pill" disabled={rows.length>=limits.stations}
      onClick={()=>update(old=>[...old,blankObservation()])}>{stage}. mekâna gözlem ekle</button>
  </section>;
}

function RouteEditor({proof,workspaceSha,withObservations=false}:Props&{withObservations?:boolean}) {
  const [draft,setDraft]=useState<ProjectRouteDraft>(emptyProjectRoute);
  const [accepted,setAccepted]=useState<ProjectRouteReceipt|ProjectObservationReceipt|null>(null);
  const [groups,setGroups]=useState<ObservationGroups>({});
  const [observationPermit,setObservationPermit]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const heading=useRef<HTMLHeadingElement|null>(null);
  const result=useRef<HTMLElement|null>(null);
  const revision=useRef(0);
  const {minEdges,maxEdges,stagingCm}=PROJECT_ROUTE_LIMITS;
  const actors=passageActors(proof,draft.edges[0].exit);
  const picked=actors.find(person=>person.id===draft.actor);
  const selected=draft.edges.every(edge=>edge.exit.room&&edge.arrival.room);
  const rooms=withObservations?observationRooms(proof,draft):[];
  const filename=withObservations?PROJECT_OBSERVATION_FILE:PROJECT_ROUTE_FILE;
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
  function update(patch:(old:ProjectRouteDraft)=>ProjectRouteDraft) {
    invalidateReceipt();
    const next=patch(draft);
    if(withObservations) {
      setObservationPermit(false);
      setGroups(old=>pruneObservations(old,proof,next));
    }
    setDraft(next);
  }
  function updateObservations(room:ObservationRoom,change:(old:readonly ObservationDraft[])=>readonly ObservationDraft[]) {
    invalidateReceipt();
    setObservationPermit(false);
    setGroups(old=>({...old,[room.key]:change(old[room.key]??[blankObservation()])}));
  }
  async function review() {
    const current=++revision.current;
    setBusy(true);
    setError("");
    setAccepted(null);
    try {
      const sealed=withObservations?await makeObservationReceipt(inspectProjectObservations(
        proof,workspaceSha,draft,groups,observationPermit)):
        await makeRouteReceipt(inspectProjectRoute(proof,workspaceSha,draft));
      if(revision.current===current)setAccepted(sealed);
    } catch (reason) {
      if(revision.current===current)setError(reason instanceof Error?reason.message:"Paket rotası incelenemedi.");
    } finally { if(revision.current===current)setBusy(false); }
  }
  const change=(index:number,side:"exit"|"arrival"):Update=>
    (field,value)=>update(old=>editRouteEdge(old,index,{side,field,value}));
  return <section className="story-passage-editor" aria-label={withObservations?"Gözlem rotası taslağı":"Sıralı paket rotası taslağı"}>
    <h6 tabIndex={-1} ref={heading}>{withObservations?"Gözlem rotası · Sürüm 4":"Sıralı paket rotası · Sürüm 2"}</h6>
    {withObservations&&<p>Bu ekran 3B oyunu çalıştırmaz. Yerel Godot rotasında ilk mekândan sona kadar
      hangi fiziksel nesnelerin hangi sırayla inceleneceğini yazıp ayrı bir dosya hazırlarsın.</p>}
    <p>{minEdges}–{maxEdges} tek yönlü geçit seç. Her geçidin iki dilimini, işaret adını ve konumunu kendin gir.
      Aynı adlı mekânlar birleşmez; sonraki çıkış tam önceki varış diliminde olmalı.</p>
    <p>Ara dilimdeki varış ve sonraki çıkış işaretleri en az {stagingCm} cm ayrı olmalı.
      Bir dilime geri dönülmez. Zemini ve çarpışmayı ancak ayrı Godot kopyasında doğrulayabilirsin.</p>
    <p role="status">{draft.edges.length} geçit taslağı. {withObservations
      ?"Rota değişikliği taşıma iznini kaldırır; her düzenleme önceki dosya onayını kaldırır."
      :"Her değişiklik taşıma iznini ve önceki dosya onayını kaldırır."}</p>
    {draft.edges.map((edge,index)=>{
      const previous=draft.edges[index-1]?.arrival;
      const previousBatch=previous&&passageBatch(proof,previous.package);
      const previousRoom=previousBatch?.story.locations.find(room=>room.id===previous.room);
      return <section key={index} aria-label={`${index+1}. geçit taslağı`}>
        <h6>{index+1}. geçit</h6>
        {index>0&&<p>{previousBatch&&previousRoom
          ? `Bu çıkışı seçmen gereken dilim: ${previousRoom.label} · Paket ${previousBatch.number} · ${previousRoom.id}.`
          : "Önce önceki varışın paketini ve mekânını seç; burada hiçbir dilim otomatik doldurulmaz."}</p>}
        <div className="story-passage-ends">
          <SideFields step={index+1} name="exit" side={edge.exit} otherPackage="" proof={proof} changed={change(index,"exit")} />
          <SideFields step={index+1} name="arrival" side={edge.arrival} otherPackage={edge.exit.package} proof={proof} changed={change(index,"arrival")} />
        </div>
      </section>;
    })}
    <div className="story-passage-actions">
      <button className="astral-pill" type="button" disabled={draft.edges.length>=maxEdges}
        onClick={()=>update(old=>changeRouteLength(old,"append"))}>Rotaya geçit ekle</button>
      <button className="astral-pill" type="button" disabled={draft.edges.length<=minEdges}
        onClick={()=>update(old=>changeRouteLength(old,"remove-last"))}>Son geçidi çıkar</button>
    </div>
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
        update(old=>({...old,portable}));
      }} /> Seçili oyuncunun yalnız bu rota boyunca taşınmasına izin ver
    </label>
    {withObservations&&<>
      <p>Her mekâna 1–3 gözlem ekle. Nesneleri birbirinden en az {PROJECT_OBSERVATION_LIMITS.separationCm} cm,
        eşiklerden {PROJECT_OBSERVATION_LIMITS.gateCm} cm uzağa koy.
        Mekân seçimini değiştirmek, artık aynı dilimde olmayan gözlem taslağını kaldırır.</p>
      {!rooms.length&&<p>Gözlemler için önce birbirini izleyen tam mekân dilimlerini seç.</p>}
      {rooms.map((room,i)=><ObservationFields key={room.key} proof={proof} room={room} stage={i+1} player={draft.actor}
        rows={groups[room.key]??[blankObservation()]} update={change=>updateObservations(room,change)} />)}
      <label className="story-passage-permit">
        <input type="checkbox" checked={observationPermit} disabled={!rooms.length} onChange={event=>{
          invalidateReceipt();
          setObservationPermit(event.currentTarget.checked);
        }} /> Bu gözlemlerin yalnız onaylı dilimlere, gösterilen sırayla eklenmesine izin ver
      </label>
    </>}
    <div className="story-passage-actions">
      <button className="astral-pill" disabled={busy} type="button" onClick={()=>void review()}>
        {busy?"Rota izi hesaplanıyor…":withObservations?"Gözlem rotasını incele":"Rotayı incele"}</button>
      <button className="astral-pill" type="button" onClick={()=>update(emptyProjectRoute)}>Rota taslağını temizle</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {accepted&&<section aria-label={withObservations?"İncelenen gözlem rotası":"İncelenen paket rotası"} tabIndex={-1} ref={result} className="story-passage-receipt">
      <h6>{withObservations?"Gözlem rotası dosyası hazır · Sürüm 4":"Rota dosyası hazır · Sürüm 2"}</h6>
      <p>Taşınacak oyuncu: {accepted.verified.actorLabel} (<code>{accepted.verified.plan.oyuncu.kimlik}</code>).
        Kaynak paketler ve asıl Godot projesi değişmez.</p>
      <ol aria-label="Onaylanan sıralı geçitler">
        {accepted.verified.edges.map((edge,index)=>{
          const link=accepted.verified.plan.baglantilar[index];
          return <li key={link.kimlik}>
            <strong>{index+1}. geçit:</strong> {edge.sourceLabel} (<code>{link.cikis.mekan}</code>) →
            {" "}{edge.destinationLabel} (<code>{link.varis.mekan}</code>).
            {" "}{link.cikis.ad} ({link.cikis.x_cm}, {link.cikis.derinlik_cm} cm) → {link.varis.ad} ({link.varis.x_cm}, {link.varis.derinlik_cm} cm).
            {edge.stagingDistance!==undefined&&` Önceki varıştan ${edge.stagingDistance.toLocaleString("tr-TR",{maximumFractionDigits:1})} cm uzakta.`}
          </li>;
        })}
      </ol>
      {observedReceipt&&<ol aria-label="Onaylanan sıralı mekân gözlemleri">
        {observedReceipt.plan.ipuclari.map((group,i)=><li key={observedReceipt.rooms[i].key}>
          <strong>{observedReceipt.rooms[i].label}</strong>
          <ol>{group.gozlemler.map((obs,j)=><li key={j}>
            {OBSERVATION_STYLES[obs.tur]} · {obs.ad} ({obs.x_cm}, {obs.derinlik_cm} cm).
            {obs.karakter&&<> Bağlı kişi: <code>{obs.karakter}</code>.</>}{" "}{obs.metin}
          </li>)}</ol>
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
      <button className="astral-pill" type="button" onClick={()=>save(accepted,filename)}>{withObservations?"İncelenen gözlem rotasını indir":"İncelenen rotayı indir"}</button>
    </section>}
  </section>;
}
