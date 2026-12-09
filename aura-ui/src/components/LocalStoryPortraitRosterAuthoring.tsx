import {useEffect,useId,useRef,useState} from "react";
import {
  defaultRosterChoice,inspectRosterAuthoring,rosterChoiceWarnings,
  ROSTER_ARCHIVE_NAME,ROSTER_JOB_SELECTION_NAME,
  type AuthoredRoster,type WorkCatalog,type WorkCatalogActor,type WorkChoice,
} from "../spatial/storyPortraitRosterAuthoring";
import {PORTRAIT_PRODUCTION_OPTIONS,PORTRAIT_PRODUCTION_OPTION_LABELS} from "../spatial/storyPortraitProduction";

export type SessionRoster=Awaited<ReturnType<AuthoredRoster["open"]>>;
type Checked=Awaited<ReturnType<typeof inspectRosterAuthoring>>;
const failure=(reason:unknown)=>reason instanceof Error?reason.message:"Yeni yerel iş sırası hazırlanamadı.";

export default function LocalStoryPortraitRosterAuthoring({openDraft}:{openDraft:(result:SessionRoster)=>void}){
  const [story,setStory]=useState<File|null>(null),[portraits,setPortraits]=useState<File|null>(null);
  const [checked,setChecked]=useState<Checked|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const inputRef=useRef<HTMLInputElement>(null),request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);

  function clear(){
    request.current?.abort();request.current=null;
    setStory(null);setPortraits(null);setChecked(null);setBusy(false);setError("");
    requestAnimationFrame(()=>inputRef.current?.focus());
  }
  async function check(){
    if(!story||!portraits||busy)return;
    const controller=new AbortController();
    request.current?.abort();request.current=controller;
    setBusy(true);setError("");
    try{
      const answer=await inspectRosterAuthoring(story,portraits,controller.signal);
      if(!controller.signal.aborted)setChecked(answer);
    }catch(reason){if(!controller.signal.aborted)setError(failure(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <section aria-label="Yeni yerel portre iş sırası">
    {checked?<RosterChoiceEditor checked={checked} changeSources={clear} openDraft={openDraft}/>:
      <>
        <p>Bu öyküyü ve sürüm 2 portre taslağını yalnız bu cihazda aç. Sonra hangi karakterlerin iş sırasına gireceğini seç.
          Bu ekrandan henüz inceleme istenmez ve Blender çalışmaz.</p>
        <fieldset className="aura-portrait-fields" disabled={busy}>
          <legend>Yeni iş sırasının yerel kaynakları</legend>
          <label>Yeni iş sırası için öykü dosyası
            <input ref={inputRef} type="file" accept=".json,application/json" onChange={event=>{
              setError("");setStory(event.currentTarget.files?.[0]??null);
            }}/></label>
          <label>Yeni iş sırası için sürüm 2 portre taslağı
            <input type="file" accept=".json,application/json" onChange={event=>{
              setError("");setPortraits(event.currentTarget.files?.[0]??null);
            }}/></label>
        </fieldset>
        <button className="astral-pill" type="button" disabled={busy||!story||!portraits}
          onClick={()=>void check()}>Kaynakları yalnız bu cihazda incele</button>
        {busy&&<p role="status">Tam öykü ve portre taslağı yerelde inceleniyor…</p>}
        {error&&<p role="alert">{error}</p>}
      </>}
  </section>;
}

function RosterChoiceEditor({checked,changeSources,openDraft}:{
  checked:Checked;changeSources:()=>void;openDraft:(result:SessionRoster)=>void;
}){
  const {catalog}=checked;
  const [choices,setChoices]=useState<readonly WorkChoice[]>([]);
  const [draft,setDraft]=useState<AuthoredRoster|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const request=useRef<AbortController|null>(null),opening=useRef<AbortController|null>(null);
  const heading=useRef<HTMLHeadingElement>(null),choicesHeading=useRef<HTMLHeadingElement>(null);
  const returnFocus=useRef<HTMLHeadingElement>(null);
  const warnings=rosterChoiceWarnings(catalog,choices);
  const readyCount=catalog.actors.filter(actor=>actor.ready).length;

  useEffect(()=>{heading.current?.focus();},[]);
  useEffect(()=>{if(draft)returnFocus.current?.focus();},[draft]);
  useEffect(()=>()=>{request.current?.abort();opening.current?.abort();},[]);

  function edit(next:readonly WorkChoice[]){
    request.current?.abort();opening.current?.abort();
    request.current=null;opening.current=null;
    setDraft(null);setBusy(false);setError("");setChoices(next);
  }
  function include(actor:WorkCatalogActor,picked:boolean){
    if(!actor.ready||picked===choices.some(item=>item.actor===actor.id))return;
    if(picked)edit([...choices,defaultRosterChoice(actor)]);
    else edit(choices.filter(item=>item.actor!==actor.id));
  }
  function change(actor:string,patch:Partial<Pick<WorkChoice,"job"|"options">>){
    edit(choices.map(entry=>entry.actor===actor?{...entry,...patch}:entry));
  }
  function reorder(actor:string,offset:-1|1){
    const from=choices.findIndex(entry=>entry.actor===actor),to=from+offset;
    if(from<0||to<0||to>=choices.length)return;
    const next=[...choices];
    [next[from],next[to]]=[next[to],next[from]];
    edit(next);
  }

  async function compile(){
    if(busy||draft||!choices.length||warnings.size)return;
    const controller=new AbortController();
    request.current?.abort();request.current=controller;
    setError("");setBusy(true);
    try{
      const next=await checked.compile(choices,controller.signal);
      if(!controller.signal.aborted)setDraft(next);
    }catch(reason){if(!controller.signal.aborted)setError(failure(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }

  async function review(){
    if(!draft||busy)return;
    const controller=new AbortController();
    opening.current?.abort();opening.current=controller;
    setError("");setBusy(true);
    try{
      const next=await draft.open(controller.signal);
      if(!controller.signal.aborted&&opening.current===controller)openDraft(next);
    }catch(reason){if(!controller.signal.aborted)setError(failure(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }

  return <div>
    <h6 tabIndex={-1} ref={heading}>{catalog.title} · Yeni portre iş sırası</h6>
    <p>{catalog.actors.length} karakterden {readyCount} tanesinin yerel üretim için sürüm 2 portresi var.
      Hazır portresi olmayanlar listede kalır, ama iş sırasına eklenmez.</p>
    <details><summary>İncelenen iki özgün kaynağın izleri</summary>
      <dl className="aura-stage-receipt">
        <dt>Tam öykü SHA-256</dt><dd><code>{catalog.storyDigest}</code></dd>
        <dt>Tam portre taslağı SHA-256</dt><dd><code>{catalog.portraitDigest}</code></dd>
      </dl>
    </details>
    <button className="astral-pill" type="button" disabled={busy} onClick={changeSources}>Kaynakları bırak ve yeniden seç</button>

    {draft?<section aria-label="Hazırlanan yerel iş sırası">
      <h6 tabIndex={-1} ref={returnFocus}>Yeni iş sırası dosyaları hazır</h6>
      <p>{draft.manifest.isler.length} rol hazırlandı. Henüz hiçbir portre üretilmedi veya yetkili onayı istenmedi.</p>
      <ol aria-label="Hazırlanan işlerin sırası">
        {draft.manifest.isler.map(item=><li key={item.karakter}>
          <strong>{catalog.actors.find(actor=>actor.id===item.karakter)?.name}</strong> · {item.mekan} · <code>{item.cikti_adi}</code>
          {" · "}{item.secenekler.length?item.secenekler.map(option=>PORTRAIT_PRODUCTION_OPTION_LABELS[option]).join(", "):"Temel portre"}
        </li>)}
      </ol>
      <dl className="aura-stage-receipt">
        <dt>İş sırasının SHA-256 izi</dt><dd data-roster-digest="manifest"><code>{draft.manifestDigest}</code></dd>
        <dt>Özgün iş seçiminin SHA-256 izi</dt><dd data-roster-digest="selection"><code>{draft.selectionDigest}</code></dd>
      </dl>
      <p>ZIP’i boş bir yerel klasöre çıkar. Arşivde tam öykü ve yalnız seçtiğin karakterlerin portre dosyaları vardır.
        Özgün toplu portre dosyası, Blender çıktısı ve onay kimliği arşive girmez. Yerel denetim için iki izi sakla.</p>
      <RosterDownloads draft={draft}/>
      <div className="aura-portrait-actions">
        <button className="astral-pill" type="button" disabled={busy} onClick={()=>void review()}>Hazırlanan iş sırasını incele</button>
        <button className="astral-pill" type="button" disabled={busy} onClick={()=>{
          edit(choices);
          requestAnimationFrame(()=>choicesHeading.current?.focus());
        }}>Rol seçimlerini değiştir</button>
      </div>
    </section>:<>
      <CharacterPicks catalog={catalog} choices={choices} include={include} busy={busy}/>
      <h6 tabIndex={-1} ref={choicesHeading}>İş sırası ve üretim ayrıntıları</h6>
      {!choices.length&&<p role="status">Henüz portre işi seçilmedi.</p>}
      <p>{choices.length} portre işi seçili. Sıra değiştirilebilir. Her rolün ayrıntıları birbirinden bağımsızdır.</p>
      <ol aria-label="Düzenlenen portre işlerinin sırası" className="aura-roster-roles">
        {choices.map((item,index)=><ChoiceCard key={item.actor} item={item} index={index} max={choices.length}
          actor={catalog.actors.find(actor=>actor.id===item.actor)!} warning={warnings.get(item.actor)}
          busy={busy} change={patch=>change(item.actor,patch)} move={offset=>reorder(item.actor,offset)}/>)}
      </ol>
      <button className="astral-pill" type="button" disabled={busy||!choices.length||Boolean(warnings.size)}
        onClick={()=>void compile()}>Yalnız seçili portrelerin iş sırasını hazırla</button>
    </>}
    {busy&&<p role="status">İş sırası yalnız bu cihazda hazırlanıyor…</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

function CharacterPicks({catalog,choices,include,busy}:{
  catalog:WorkCatalog;choices:readonly WorkChoice[];include:(actor:WorkCatalogActor,picked:boolean)=>void;busy:boolean;
}){
  const [query,setQuery]=useState("");
  const needle=normalize(query);
  const filtered=catalog.actors.filter(item=>
    [item.name,item.id,item.roomName,item.role].some(value=>normalize(value).includes(needle)));
  const selected=new Set(choices.map(item=>item.actor));
  return <fieldset className="aura-portrait-fields aura-roster-author-picks" disabled={busy}>
    <legend>İş sırasına eklenecek karakterler</legend>
    {catalog.actors.length>8&&<label>Ad, rol veya mekânda ara
      <input type="search" autoComplete="off" maxLength={70} value={query} onChange={event=>setQuery(event.target.value)}/>
    </label>}
    <p role="status">{filtered.length} karakter gösteriliyor. Arama, seçtiğin işleri değiştirmez.</p>
    <div className="aura-roster-roles">
      {filtered.map(actor=><div key={actor.id} className="aura-roster-role">
        <label><input type="checkbox" disabled={!actor.ready} checked={selected.has(actor.id)}
          onChange={event=>include(actor,event.target.checked)}/> {actor.name} iş sırasına eklensin</label>
        <p>{actor.role} · {actor.roomName}</p>
        {!actor.ready&&<p>Bu rolün uyumlu sürüm 2 portresi bulunamadı.</p>}
      </div>)}
    </div>
  </fieldset>;
}

const normalize=(text:string)=>text.normalize("NFKC").trim().toLocaleLowerCase("tr");

function ChoiceCard({item,actor,index,max,warning,busy,change,move}:{
  item:WorkChoice;actor:WorkCatalogActor;index:number;max:number;warning?:string;busy:boolean;
  change:(patch:Partial<Pick<WorkChoice,"job"|"options">>)=>void;move:(offset:-1|1)=>void;
}){
  const help=useId();
  return <li className="aura-roster-role">
    <fieldset className="aura-portrait-fields" disabled={busy}>
      <legend>{actor.name} · İş {index+1}</legend>
      <label>{actor.name} için çıktı kısa adı
        <input type="text" autoComplete="off" spellCheck={false} autoCapitalize="off" maxLength={48}
          value={item.job} aria-invalid={Boolean(warning)} aria-describedby={warning?help:undefined}
          onChange={event=>change({job:event.target.value})}/></label>
      {warning&&<p id={help}>{warning}</p>}
      <p>{item.options.length?"Bu işe yalnız seçili ayrıntılar girer.":"Ek ayrıntı seçilmedi: temel portre."}</p>
      {PORTRAIT_PRODUCTION_OPTIONS.map(option=><label key={option}>
        <input type="checkbox" checked={item.options.includes(option)} onChange={event=>{
          const checked=event.currentTarget.checked;
          change({options:PORTRAIT_PRODUCTION_OPTIONS.filter(value=>value===option?checked:item.options.includes(value))});
        }}/> {PORTRAIT_PRODUCTION_OPTION_LABELS[option]}
      </label>)}
      <div className="aura-portrait-actions">
        <button className="astral-pill" type="button" disabled={index===0} onClick={()=>move(-1)}>{actor.name} sırasını öne al</button>
        <button className="astral-pill" type="button" disabled={index===max-1} onClick={()=>move(1)}>{actor.name} sırasını sona yaklaştır</button>
      </div>
    </fieldset>
  </li>;
}

function RosterDownloads({draft}:{draft:AuthoredRoster}){
  const [links,setLinks]=useState<Readonly<{zip:string;selection:string}>|null>(null);
  useEffect(()=>{
    const zip=URL.createObjectURL(draft.archiveFile()),selection=URL.createObjectURL(draft.selectionFile());
    setLinks({zip,selection});
    return ()=>{URL.revokeObjectURL(zip);URL.revokeObjectURL(selection);};
  },[draft]);
  if(!links)return null;
  return <div className="aura-portrait-actions">
    <a className="astral-pill" href={links.zip} download={ROSTER_ARCHIVE_NAME}>İş sırasını ZIP olarak indir</a>
    <a className="astral-pill" href={links.selection} download={ROSTER_JOB_SELECTION_NAME}>Özgün iş seçimi dosyasını indir</a>
  </div>;
}
