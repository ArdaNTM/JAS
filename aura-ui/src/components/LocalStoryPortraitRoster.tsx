import {useEffect,useId,useRef,useState} from "react";
import {
  inspectRoster, inspectRosterReport, makeRosterDeliveryLedger, pinRosterDelivery,
  ROSTER_DELIVERIES_NAME, ROSTER_NAME, ROSTER_STORY_NAME, validRosterDigest,
  type ReviewedRoster, type RosterReceiptPin, type RosterReport, type RosterRole,
} from "../spatial/storyPortraitRoster";
import {PORTRAIT_PRODUCTION_OPTION_LABELS,type PortraitProductionProof,type PortraitProductionSelection} from "../spatial/storyPortraitProduction";
import {ReviewedRosterPortraitProduction} from "./LocalStoryPortraitProduction";
import LocalStoryPortraitRosterAuthoring,{type SessionRoster} from "./LocalStoryPortraitRosterAuthoring";

import LocalStoryPortraitRosterProject from "./LocalStoryPortraitRosterProject";
import type {ProjectLaunch} from "../spatial/storyPortraitRosterProject";

type Verified=Awaited<ReturnType<typeof inspectRoster>>;
type Work=Readonly<{role:RosterRole;selection:PortraitProductionSelection}>;
const failure=(reason:unknown)=>reason instanceof Error?reason.message:"Seçilen yerel dosya incelenemedi.";

export default function LocalStoryPortraitRoster() {
  const [open,setOpen]=useState(false);
  return <section className="aura-portrait-review" aria-label="Yerel portre iş sırası">
    <h5>Yerel portre iş sırası</h5>
    <p>Bir öykünün incelenmiş portrelerini aç. Her seferinde yalnız seçtiğin karakter için ayrı izin istenir.</p>
    <button className="astral-pill" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"Portre iş sırasını kapat":"Portre iş sırasını aç"}</button>
    {open&&<RosterWorkspace/>}
  </section>;
}

function RosterWorkspace(){
  const [mode,setMode]=useState<"read"|"write"|"project">("read");
  const [session,setSession]=useState<SessionRoster|null>(null);
  const reviewReturn=useRef<HTMLButtonElement>(null);
  const projectReturn=useRef<HTMLButtonElement>(null);
  const [project,setProject]=useState<ProjectLaunch|null>(null);
  function closeReview(){
    setSession(null);
    requestAnimationFrame(()=>reviewReturn.current?.focus());
  }
  return <div>
    {!session&&!project&&<div className="aura-portrait-actions">
      <button className="astral-pill" type="button" aria-pressed={mode==="read"}
        onClick={()=>setMode("read")}>Var olan iş sırasını aç</button>
      <button className="astral-pill" type="button" aria-pressed={mode==="write"} ref={reviewReturn}
        onClick={()=>setMode("write")}>Yeni iş sırası hazırla</button>
      <button className="astral-pill" type="button" aria-pressed={mode==="project"} ref={projectReturn}
        onClick={()=>setMode("project")}>Birden çok portre paketiyle çalış</button>
    </div>}
    {mode==="read"?<RosterEditor/>:mode==="project"?<>
      <LocalStoryPortraitRosterProject hidden={Boolean(project)} onLaunch={setProject}/>
      {project&&<section aria-label="Ciltten açılan tek portre paketi">
        <p><strong>{project.id}</strong> · Açık iş sırası: {project.openedCount}/{project.originalCount} rol.
          Bu sayılar teslim veya onay durumu değildir.</p>
        <ReviewedRosterPanel verified={project.verified} clear={()=>{setProject(null);requestAnimationFrame(()=>projectReturn.current?.focus());}}
          clearCaption="Proje paketleri listesine dön"/>
      </section>}
    </>:<>
      {/* While reviewing, keep only the current authored snapshot alive
          locally; its controller owns revocation when leaving the author. */}
      <div hidden={Boolean(session)}>
        <LocalStoryPortraitRosterAuthoring openDraft={setSession}/>
      </div>
      {session&&<ReviewedRosterPanel verified={session.verified} localPortrait={session.portrait}
        clear={closeReview} clearCaption="İş sırasının hazırlandığı ekrana dön"/>}
    </>}
  </div>;
}

function RosterEditor(){
  const [document,setDocument]=useState<File|null>(null), [story,setStory]=useState<File|null>(null);
  const [pin,setPin]=useState(""), [result,setResult]=useState<Verified|null>(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const inputRef=useRef<HTMLInputElement>(null);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);

  function clear(){
    request.current?.abort();request.current=null;
    setResult(null);setBusy(false);setError("");setPin("");setStory(null);setDocument(null);
    requestAnimationFrame(()=>inputRef.current?.focus());
  }

  async function check(){
    if(!document||!story||!validRosterDigest(pin)||busy)return;
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    setError("");setBusy(true);
    try{
      const answer=await inspectRoster(document,pin,story,controller.signal);
      if(!controller.signal.aborted)setResult(answer);
    }catch(reason){if(!controller.signal.aborted)setError(failure(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }

  if(result)return <ReviewedRosterPanel verified={result} clear={clear} clearCaption="Açık iş sırasını bırak"/>;

  return <div>
    <p>İş sırası dosyasını, hazırlarken bir kenara aldığın SHA-256 izini ve aynı paketteki tam öyküyü seç.
      Burada klasör açılmaz, başka hiçbir dosya okunmaz ve internete veri gitmez.</p>
    <fieldset className="aura-portrait-fields" disabled={busy}>
      <legend>İncelenecek yerel kaynaklar</legend>
      <label>Yerel iş sırası dosyası ({ROSTER_NAME})
        <input ref={inputRef} type="file" accept=".json,application/json" onChange={event=>{
          setError("");setDocument(event.currentTarget.files?.[0]??null);
        }}/></label>
      <label>İş sırasının beklenen SHA-256 izi
        <input type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={64}
          value={pin} aria-invalid={Boolean(pin)&&!validRosterDigest(pin)} onChange={event=>{setError("");setPin(event.currentTarget.value);}}/></label>
      <label>İş sırasındaki tam öykü dosyası ({ROSTER_STORY_NAME})
        <input type="file" accept=".json,application/json" onChange={event=>{setError("");setStory(event.currentTarget.files?.[0]??null);}}/></label>
    </fieldset>
    <button className="astral-pill" type="button" disabled={busy||!document||!story||!validRosterDigest(pin)}
      onClick={()=>void check()}>İş sırasını yalnız bu cihazda doğrula</button>
    {busy&&<p role="status">Yerel dosya izleri karşılaştırılıyor…</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

function ReviewedRosterPanel({verified:result,clear,clearCaption,localPortrait}:{
  verified:Verified;clear:()=>void;clearCaption:string;localPortrait?:(actor:string)=>File;
}){
  const headingRef=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{headingRef.current?.focus();},[]);
  return <div>
    <h6 tabIndex={-1} ref={headingRef}>{result.roster.kind==="kalan"?"Kalan portre işleri":"İncelenen portre işleri"} · {result.roster.title}</h6>
    <p>{result.roster.roles.length} rol. Dosyalar bu cihazda incelendi; ağ isteği, izin isteği veya üretim yapılmadı.</p>
    {result.roster.kind==="kalan"&&<p>Yalnız kalan dosyanın içindeki karakterler burada görünür.
      Listede olmayan bir karakterin teslim edildiği bu dosyadan çıkarılamaz.</p>}
    <details>
      <summary>İş sırasının ve kaynaklarının izleri</summary>
      <dl className="aura-stage-receipt">
        <dt>İş sırası</dt><dd><code>{result.roster.digest}</code></dd>
        <dt>Tam öykü</dt><dd><code>{result.roster.storyDigest}</code></dd>
        {result.roster.original&&<><dt>İlk iş sırası</dt><dd><code>{result.roster.original}</code></dd>
          <dt>Bağlı teslim seçimi</dt><dd><code>{result.roster.selectedReceipts}</code></dd></>}
      </dl>
    </details>
    <button className="astral-pill" type="button" onClick={clear}>{clearCaption}</button>
    <RoleActions key={result.roster.digest} verified={result} localPortrait={localPortrait}/>
  </div>;

}

function RoleActions({verified,localPortrait}:{verified:Verified;localPortrait?:(actor:string)=>File}){
  const {roster}=verified;
  const [role,setRole]=useState<RosterRole|null>(null), [work,setWork]=useState<Work|null>(null);
  const [picked,setPicked]=useState<File|null>(null), [status,setStatus]=useState<RosterReport|null>(null);
  const [receipts,setReceipts]=useState<readonly RosterReceiptPin[]>([]);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const picker=useRef<HTMLInputElement>(null), readyButton=useRef<HTMLButtonElement>(null),heading=useRef<HTMLHeadingElement>(null);
  const request=useRef<AbortController|null>(null), button=useRef<HTMLButtonElement|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{if(work)heading.current?.focus();else if(role)(picker.current??readyButton.current)?.focus();},[role,work]);

  function choose(next:RosterRole|null){
    request.current?.abort();request.current=null;
    setError("");setBusy(false);setPicked(null);setWork(null);setRole(next);
    if(!next)requestAnimationFrame(()=>button.current?.focus());
  }

  async function prepare(){
    if(!role||(!picked&&!localPortrait)||busy)return;
    const controller=new AbortController();
    request.current?.abort();request.current=controller;
    setError("");setBusy(true);
    try{
      const source=picked??localPortrait?.(role.actor);
      if(!source)throw Error("Önce bu karakterin özgün portre dosyasını seç.");
      const selection=await verified.prepare(role.actor,source,controller.signal);
      if(!controller.signal.aborted)setWork({role,selection});
    }catch(reason){if(!controller.signal.aborted)setError(failure(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }

  function remember(selection:PortraitProductionSelection,proof:PortraitProductionProof){
    const pinned=pinRosterDelivery(roster,selection,proof);
    setReceipts(old=>[...old.filter(row=>row.actor!==pinned.actor),pinned]);
  }

  return <>
    <RosterDelivery roster={roster} result={status} setResult={setStatus}/>
    {receipts.length>0&&<DeliveryLedger roster={roster} receipts={receipts}/>}
    <ol aria-label="Bu iş sırasındaki roller" className="aura-roster-roles">
      {roster.roles.map(item=>{
        const local=status?.roles.find(row=>row.actor===item.actor);
        const checked=local?.state==="dosyalar_eslesti";
        const session=receipts.find(row=>row.actor===item.actor);
        return <li className="aura-roster-role" key={item.actor}>
          <div><strong>{item.name}</strong> · <span>{item.room}</span></div>
          <p>Çıktı: <code>{item.job}</code> · {item.options.length
            ?item.options.map(option=>PORTRAIT_PRODUCTION_OPTION_LABELS[option]).join(", ")
            :"Temel portre, ek ayrıntı yok"}</p>
          <p>{checked?"Seçilen rapora göre yerel dosyalar eşleşti.":local?"Raporda bu role ait teslim seçilmemiş.":"Bu role ait teslim raporu açılmadı."}</p>
          {session&&<p>Bu oturumda yetkili üretim makbuzu doğrulandı.</p>}
          {checked&&<details><summary>{item.name} için teslim izleri</summary>
            <dl className="aura-stage-receipt">
              <dt>Doğrulanan dosya sayısı</dt><dd>{local.files}</dd>
              <dt>Yerel makbuz izi</dt><dd><code>{local.receipt}</code></dd>
              <dt>Paket bildirimi izi</dt><dd><code>{local.manifest}</code></dd>
            </dl>
          </details>}
          <button type="button" className="astral-pill" aria-pressed={role?.actor===item.actor}
            onClick={event=>{
              button.current=event.currentTarget;
              if(role?.actor!==item.actor)choose(item);
            }}>{item.name} için yalnız bu işi seç</button>
        </li>;
      })}
    </ol>
    {role&&<section aria-label="İş sırasından seçilen tek rol" key={role.actor}>
      <div className="aura-portrait-actions">
        <button className="astral-pill" type="button" onClick={()=>choose(null)}>Seçilen karakteri bırak</button>
      </div>
      {work?<><h6 ref={heading} tabIndex={-1}>{work.role.name} için kesin yerel seçim hazır</h6>
        <ReviewedRosterPortraitProduction fixed={work.selection} label={work.role.name} onProof={remember}/></>:
        <>
          <h6>{role.name} için {role.filename}</h6>
          {localPortrait?<p>Bu tek portre, biraz önce hazırladığın doğrulanmış yerel iş sırasından gelir.
            Hazırlama düğmesi yalnız bu dosyanın izini denetler; izin istemez.</p>:<>
            <p>Yalnız bu karaktere ait dosyayı seç. Önce dosya izi karşılaştırılır. Bu adımda izin istenmez.</p>
            <label>Seçilen tek karakterin portre dosyası
              <input ref={picker} type="file" accept=".json,application/json" disabled={busy} onChange={event=>{
                setError("");setPicked(event.currentTarget.files?.[0]??null);
              }}/></label>
          </>}
          <button ref={readyButton} className="astral-pill" type="button" disabled={(!picked&&!localPortrait)||busy}
            onClick={()=>void prepare()}>Yalnız bu portreyi yerelde hazırla</button>
        </>}
      {busy&&<p role="status">Tek karakterin dosya izi denetleniyor…</p>}
      {error&&<p role="alert">{error}</p>}
    </section>}
  </>;
}

function RosterDelivery({roster,result,setResult}:{
  roster:ReviewedRoster;result:RosterReport|null;setResult:(value:RosterReport|null)=>void;
}){
  const [open,setOpen]=useState(false), [file,setFile]=useState<File|null>(null);
  const [pin,setPin]=useState(""), [busy,setBusy]=useState(false), [error,setError]=useState("");
  const request=useRef<AbortController|null>(null), button=useRef<HTMLButtonElement>(null);
  const help=useId();
  useEffect(()=>()=>request.current?.abort(),[]);
  function reset(){
    request.current?.abort();request.current=null;
    setFile(null);setPin("");setError("");setBusy(false);setResult(null);setOpen(false);
  }
  async function check(){
    if(!file||!validRosterDigest(pin)||busy)return;
    const controller=new AbortController();
    request.current?.abort();request.current=controller;
    setError("");setBusy(true);
    try{
      const report=await inspectRosterReport(file,pin,roster,controller.signal);
      if(!controller.signal.aborted)setResult(report);
    }catch(reason){if(!controller.signal.aborted)setError(failure(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <section aria-label="Yerel teslim raporu">
    <button ref={button} className="astral-pill" type="button" aria-expanded={open} onClick={()=>open?reset():setOpen(true)}>
      {open?"Teslim raporunu bırak":"Yalnız yerel teslim raporu aç"}</button>
    {open&&<div>
      <p id={help}>Yerel doğrulayıcının bu tam iş sırası için yazdığı teslim raporunu ve ayrı kaydettiğin izini seç.
        Bu ekran makbuz dosyalarına bakmaz, izin durumunu değiştirmez ve üretim başlatmaz.</p>
      {result?<p role="status">Bu iş sırasına bağlı {result.roles.filter(item=>item.state==="dosyalar_eslesti").length} teslim kaydı okundu.</p>:
        <fieldset className="aura-portrait-fields" disabled={busy} aria-describedby={help}>
          <legend>İsteğe bağlı teslim bilgisi</legend>
          <label>Doğrulanmış yerel teslim raporu dosyası
            <input type="file" accept=".json,application/json" onChange={event=>{
              setError("");setFile(event.currentTarget.files?.[0]??null);
            }}/></label>
          <label>Teslim raporunun beklenen SHA-256 izi
            <input type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={64}
              value={pin} aria-invalid={Boolean(pin)&&!validRosterDigest(pin)}
              onChange={event=>{setError("");setPin(event.currentTarget.value);}}/></label>
          <button className="astral-pill" type="button" disabled={!file||!validRosterDigest(pin)}
            onClick={()=>void check()}>Teslim raporunu yalnız yerelde oku</button>
        </fieldset>}
      {busy&&<p role="status">Teslim raporunun izi karşılaştırılıyor…</p>}
      {error&&<p role="alert">{error}</p>}
    </div>}
  </section>;
}

function DeliveryLedger({roster,receipts}:{roster:ReviewedRoster;receipts:readonly RosterReceiptPin[]}){
  const [selected,setSelected]=useState<ReadonlySet<string>>(()=>new Set());
  const [encoded,setEncoded]=useState<Awaited<ReturnType<typeof makeRosterDeliveryLedger>>|null>(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const request=useRef<AbortController|null>(null);
  const [link,setLink]=useState("");
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{
    if(!encoded){setLink("");return;}
    const url=URL.createObjectURL(new Blob([encoded.bytes],{type:"application/json"}));
    setLink(url);
    return ()=>URL.revokeObjectURL(url);
  },[encoded]);

  function invalidate(){
    request.current?.abort();request.current=null;
    setEncoded(null);setLink("");setBusy(false);setError("");
  }
  function toggle(actor:string,checked:boolean){
    invalidate();
    setSelected(current=>{
      const next=new Set(current);
      if(checked)next.add(actor);else next.delete(actor);
      return next;
    });
  }
  async function prepare(){
    if(!selected.size||busy||encoded)return;
    const controller=new AbortController();
    request.current?.abort();request.current=controller;
    setError("");setBusy(true);
    try{
      const data=await makeRosterDeliveryLedger(roster,receipts,selected,controller.signal);
      if(!controller.signal.aborted)setEncoded(data);
    }catch(reason){if(!controller.signal.aborted)setError(failure(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <section aria-label="Bu oturumdaki teslim seçimi">
    <h6>Doğrulanan makbuzlardan teslim seçimi hazırla</h6>
    <p>İşaretlediğin kayıtlar ve izleri dışında hiçbir şey dosyaya girmez. Onay kimliği veya model dosyası eklenmez.
      Kalan işleri ayırmadan önce yerel doğrulayıcı makbuz ve paket dosyalarını yeniden kontrol eder.</p>
    <fieldset className="aura-portrait-fields">
      <legend>Bu oturumdaki yerel makbuzlar</legend>
      {roster.roles.flatMap(item=>receipts.some(row=>row.actor===item.actor)?[
        <label key={item.actor}><input type="checkbox" checked={selected.has(item.actor)}
          onChange={event=>toggle(item.actor,event.currentTarget.checked)}/> {item.name} makbuzunu ekle</label>,
      ]:[])}
    </fieldset>
    <button className="astral-pill" type="button" disabled={!selected.size||busy||Boolean(encoded)}
      onClick={()=>void prepare()}>Yalnız seçili makbuzların dosyasını hazırla</button>
    {encoded&&<div>
      <dl className="aura-stage-receipt"><dt>Teslim seçiminin SHA-256 izi</dt><dd><code>{encoded.digest}</code></dd></dl>
      {link&&<a className="astral-pill" href={link} download={ROSTER_DELIVERIES_NAME}>Teslim seçimini indir</a>}
    </div>}
    {busy&&<p role="status">Teslim seçiminin izi hesaplanıyor…</p>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
