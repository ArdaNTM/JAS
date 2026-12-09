import {useEffect,useRef,useState} from "react";
import {validRosterDigest} from "../spatial/storyPortraitRoster";
import {PORTRAIT_PRODUCTION_OPTION_LABELS} from "../spatial/storyPortraitProduction";
import {
  createProjectVolume,findProjectRoles,inspectProjectVolume,openProjectGroup,previewProjectGroups,stageProjectGroup,
  PROJECT_FILE,PROJECT_PACKAGE_LIMIT,
  type ProjectDraftPackage,type ProjectGroup,type ProjectLaunch,type ProjectVolume,
} from "../spatial/storyPortraitRosterProject";

type LocalProject=Awaited<ReturnType<typeof createProjectVolume>>;
const issue=(reason:unknown)=>reason instanceof Error?reason.message:"Yerel portre proje dizini okunamadı.";

export default function LocalStoryPortraitRosterProject({hidden,onLaunch}:{
  hidden:boolean;onLaunch:(launch:ProjectLaunch)=>void;
}){
  const [mode,setMode]=useState<"build"|"load">("build");
  const [volume,setVolume]=useState<ProjectVolume|null>(null);
  const [prepared,setPrepared]=useState<LocalProject|null>(null);
  return <section hidden={hidden} aria-label="Portre proje paketleri">
    <h5>Portre proje paketleri</h5>
    {volume?<div>
      {prepared&&<ProjectDownload artifact={prepared}/>}
      <OpenedVolume key={volume.digest} volume={volume} onLaunch={onLaunch}/>
      <button className="astral-pill" type="button" onClick={()=>{setVolume(null);setPrepared(null);}}>Proje cildini kapat</button>
    </div>:<>
      <p>Her iş sırası en fazla 25 rol içerir. Özgün rol kimlikleri ve çıktı adlarıyla birden fazla paketi bir ciltte düzenle.
        Bu, bir toplu üretim komutu değildir; her rol ayrı onaylanır.</p>
      <div className="aura-portrait-actions">
        <button className="astral-pill" type="button" aria-pressed={mode==="build"} onClick={()=>setMode("build")}>
          Yeni proje cildi hazırla</button>
        <button className="astral-pill" type="button" aria-pressed={mode==="load"} onClick={()=>setMode("load")}>
          Proje cildi dosyası aç</button>
      </div>
      {mode==="build"?<ProjectBuilder finish={loaded=>{setPrepared(loaded);setVolume(loaded.volume);}}/>:
        <ReadProject finish={setVolume}/>}
    </>}
  </section>;
}

function ShaField({name,pin,change}:{name:string;pin:string;change:(value:string)=>void}){
  return <label>{name}
    <input type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={64}
      value={pin} aria-invalid={Boolean(pin)&&!validRosterDigest(pin)} onChange={event=>change(event.currentTarget.value)}/>
  </label>;
}

function JsonPick({name,change}:{name:string;change:(file:File|null)=>void}){
  return <label>{name}
    <input type="file" accept=".json,application/json" onChange={event=>change(event.currentTarget.files?.[0]??null)}/>
  </label>;
}

function ProjectBuilder({finish}:{finish:(loaded:LocalProject)=>void}){
  const [packages,setPackages]=useState<readonly ProjectDraftPackage[]>([]);
  const [key,setKey]=useState(0),[slug,setSlug]=useState(""),[pin,setPin]=useState("");
  const [manifest,setManifest]=useState<File|null>(null),[story,setStory]=useState<File|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const inputRef=useRef<HTMLInputElement>(null),submitRef=useRef<HTMLButtonElement>(null),request=useRef<AbortController|null>(null);
  // A prepared download is owned by the mounted volume, not by an async
  // staging controller abandoned when this builder is unmounted.
  const finalizing=useRef<AbortController|null>(null), handedOff=useRef(false);
  useEffect(()=>()=>{request.current?.abort();if(!handedOff.current)finalizing.current?.abort();},[]);
  const total=packages.reduce((n,entry)=>n+entry.roster.roles.length,0);

  function resetPick(){
    setManifest(null);setStory(null);setPin("");setSlug("");setKey(old=>old+1);
  }
  async function add(){
    if(!manifest||!story||!validRosterDigest(pin)||!slug||busy||packages.length>=PROJECT_PACKAGE_LIMIT)return;
    const controller=new AbortController();
    request.current?.abort();request.current=controller;
    setBusy(true);setError("");
    try{
      const addition=await stageProjectGroup(slug,manifest,pin,story,controller.signal);
      const next=[...packages,addition];
      previewProjectGroups(next); // Bad aliases never enter even a draft list.
      if(!controller.signal.aborted){
        setPackages(next);resetPick();
        requestAnimationFrame(()=>inputRef.current?.focus());
      }
    }catch(reason){if(!controller.signal.aborted)setError(issue(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  async function assemble(){
    if(!packages.length||busy)return;
    const controller=new AbortController();
    finalizing.current?.abort();finalizing.current=controller;
    setBusy(true);setError("");
    try{
      const result=await createProjectVolume(packages,controller.signal);
      if(!controller.signal.aborted){handedOff.current=true;finish(result);}
    }catch(reason){if(!controller.signal.aborted)setError(issue(reason));}
    finally{if(!controller.signal.aborted&&!handedOff.current)setBusy(false);}
  }

  return <div>
    <p>Her ekleme için ilk iş sırasının JSON dosyasını, hazırlarken kaydettiğin izini
      ve aynı paketteki tam öyküyü seç. Bu ekranda portre dosyaları okunmaz.</p>
    <p role="status">{packages.length} paket · {total} ayrı rol hazırlandı.</p>
    {!!packages.length&&<ol aria-label="Cilde eklenecek iş sıraları">
      {packages.map(item=><li key={item.id}>
        <strong>{item.id}</strong> · {item.roster.title} · {item.roster.roles.length} rol
        {" "}<button className="astral-pill" type="button" disabled={busy} onClick={()=>{
          setError("");setPackages(all=>all.filter(pack=>pack.id!==item.id));
          requestAnimationFrame(()=>(inputRef.current??submitRef.current)?.focus());
        }}>{item.id} paketini listeden çıkar</button>
      </li>)}
    </ol>}
    {packages.length<PROJECT_PACKAGE_LIMIT?<fieldset className="aura-portrait-fields" key={key} disabled={busy}>
      <legend>Bir özgün iş sırası paketi ekle</legend>
      <label>Paketin kalıcı kısa adı
        <input ref={inputRef} type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={32}
          value={slug} onChange={event=>{setError("");setSlug(event.currentTarget.value);}}/>
      </label>
      <JsonPick name="Pakete eklenecek ilk iş sırası" change={next=>{setError("");setManifest(next);}}/>
      <ShaField name="Eklenecek iş sırasının SHA-256 izi" pin={pin} change={next=>{setError("");setPin(next);}}/>
      <JsonPick name="Pakete eklenecek tam öykü" change={next=>{setError("");setStory(next);}}/>
      <button className="astral-pill" type="button" disabled={!story||!manifest||!validRosterDigest(pin)||!slug}
        onClick={()=>void add()}>Yalnız bu paketi cilt taslağına ekle</button>
    </fieldset>:<p>Bu ciltte 16 paket var. Diğer paketler için ayrı bir proje cildi oluşturabilirsin.</p>}
    <button ref={submitRef} className="astral-pill" type="button" disabled={busy||!packages.length}
      onClick={()=>void assemble()}>Paketleri tek yerel proje dizininde hazırla</button>
    {busy&&<p role="status">Yerel proje kaynakları denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

function ReadProject({finish}:{finish:(volume:ProjectVolume)=>void}){
  const [file,setFile]=useState<File|null>(null),[pin,setPin]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function read(){
    if(!file||!validRosterDigest(pin)||busy)return;
    const controller=new AbortController();
    pending.current?.abort();pending.current=controller;
    setBusy(true);setError("");
    try{
      const result=await inspectProjectVolume(file,pin,controller.signal);
      if(!controller.signal.aborted)finish(result);
    }catch(reason){if(!controller.signal.aborted)setError(issue(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <div>
    <fieldset className="aura-portrait-fields" disabled={busy}>
      <legend>Kaydedilen yerel proje dizini</legend>
      <JsonPick name="Yerel proje cildi dosyası" change={next=>{setError("");setFile(next);}}/>
      <ShaField name="Proje cildinin beklenen SHA-256 izi" pin={pin} change={next=>{setError("");setPin(next);}}/>
      <button className="astral-pill" type="button" disabled={!file||!validRosterDigest(pin)}
        onClick={()=>void read()}>Yalnız bu cihazda proje dizinini doğrula</button>
    </fieldset>
    {busy&&<p role="status">Proje cildinin izi denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

function ProjectDownload({artifact}:{artifact:LocalProject}){
  const [url,setUrl]=useState("");
  useEffect(()=>{
    const next=URL.createObjectURL(artifact.download());
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[artifact]);
  return <div>
    <p>Kaydettiğin proje dizini yalnız paket ve rol izlerini içerir. Açarken ilk iş sırası ve öykü dosyalarını yeniden seçersin.
      Dosya yolları, onaylar ve model dosyaları kaydedilmez.</p>
    {url&&<a className="astral-pill" href={url} download={PROJECT_FILE}>Yerel proje cildini indir</a>}
  </div>;
}

function OpenedVolume({volume,onLaunch}:{volume:ProjectVolume;onLaunch:(launch:ProjectLaunch)=>void}){
  const [group,setGroup]=useState<ProjectGroup|null>(null);
  const [query,setQuery]=useState("");
  const heading=useRef<HTMLHeadingElement>(null),returnTo=useRef<HTMLButtonElement|null>(null);
  const hits=findProjectRoles(volume,query);
  function open(event:React.MouseEvent<HTMLButtonElement>,pack:ProjectGroup){
    returnTo.current=event.currentTarget;
    setGroup(pack);
  }
  function close(){
    const opener=returnTo.current;
    returnTo.current=null;
    setGroup(null);
    // Both destinations live outside the closing panel. Restoring focus
    // now avoids leaving it on the disappearing button until another frame.
    // Searching while the panel is open can unmount its original opener.
    const target=opener?.isConnected?opener:heading.current;
    if(target?.isConnected)target.focus();
  }
  useEffect(()=>{heading.current?.focus();},[]);
  return <div>
    <h6 tabIndex={-1} ref={heading}>Açık proje cildi · {volume.document.paketler.length} paket · {volume.roleCount} rol</h6>
    <p>Bu bir kaynak dizini; onay, teslim veya çalıştırma durumu değildir. Bir paket seçmeden öykü, portre veya teslim okunmaz.</p>
    <dl className="aura-stage-receipt">
      <dt>Proje cildinin SHA-256 izi</dt><dd data-roster-project-digest="volume"><code>{volume.digest}</code></dd>
    </dl>
    <label>Proje cildinde rol veya çıktı ara
      <input type="search" autoComplete="off" maxLength={70} value={query} onChange={event=>setQuery(event.currentTarget.value)}/>
    </label>
    {!!query.trim()&&<div>
      <p role="status">{hits.length} rol bulundu. Bir sonuç yalnız o rolün paketini seçer; üretim veya onay açılmaz.</p>
      {!!hits.length&&<ol aria-label="Ciltte bulunan roller" className="aura-roster-roles">
        {hits.map(hit=><li className="aura-roster-role" key={hit.role.karakter}>
          <code>{hit.role.karakter}</code> · {hit.packageId} · İş {hit.order}
          <button type="button" className="astral-pill"
            onClick={event=>{
              const pack=volume.document.paketler.find(item=>item.paket===hit.packageId);
              if(pack)open(event,pack);
            }}>{hit.role.karakter} rolünün paketini seç</button>
        </li>)}
      </ol>}
    </div>}
    <ol aria-label="Proje cildindeki iş sırası paketleri" className="aura-roster-roles">
      {volume.document.paketler.map(item=><li key={item.paket} className="aura-roster-role">
        <strong>{item.paket}</strong> · {item.roller.length} rol
        <details><summary>{item.paket} paketinin özgün rol kimlikleri</summary>
          <ol aria-label={item.paket+" özgün rol kimlikleri"}>
            {item.roller.map(role=><li key={role.karakter}>
              <code>{role.karakter}</code> · {role.mekan} · <code>{role.cikti_adi}</code>
              {" · "}{role.secenekler.length?role.secenekler.map(option=>PORTRAIT_PRODUCTION_OPTION_LABELS[option]).join(", "):"Temel portre"}
            </li>)}
          </ol>
        </details>
        <button className="astral-pill" type="button" aria-pressed={group?.paket===item.paket}
          onClick={event=>open(event,item)}>{item.paket} paketini seç</button>
      </li>)}
    </ol>
    {group&&<ProjectPackage key={group.paket} volume={volume} group={group} onLaunch={onLaunch} close={close}/>}
  </div>;
}

function ProjectPackage({volume,group,onLaunch,close}:{
  volume:ProjectVolume;group:ProjectGroup;onLaunch:(launch:ProjectLaunch)=>void;close:()=>void;
}){
  const [manifest,setManifest]=useState<File|null>(null),[story,setStory]=useState<File|null>(null);
  const [useRemainder,setUseRemainder]=useState(false),[remaining,setRemaining]=useState<File|null>(null);
  const [pin,setPin]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const request=useRef<AbortController|null>(null),title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{title.current?.focus();return ()=>request.current?.abort();},[]);
  async function open(){
    if(!manifest||!story||busy||(useRemainder&&(!remaining||!validRosterDigest(pin))))return;
    const controller=new AbortController();
    request.current?.abort();request.current=controller;
    setBusy(true);setError("");
    try{
      const restored=await openProjectGroup(volume,group.paket,manifest,story,
        useRemainder&&remaining?{manifest:remaining,digest:pin}:null,controller.signal);
      if(!controller.signal.aborted)onLaunch(restored);
    }catch(reason){if(!controller.signal.aborted)setError(issue(reason));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <section aria-label="Seçilen proje paketini bağla">
    <h6 tabIndex={-1} ref={title}>{group.paket} · Yalnız bu paketin yerel kaynakları</h6>
    <p>İlk iş sırası, ciltteki tam iziyle eşleşmelidir. Henüz hiçbir portre veya üretim onayı açılmaz.</p>
    <fieldset className="aura-portrait-fields" disabled={busy}>
      <legend>Seçilen paketin doğrulanacak kaynakları</legend>
      <JsonPick name="Seçilen ilk iş sırası dosyası" change={next=>{setError("");setManifest(next);}}/>
      <JsonPick name="Seçilen paketin tam öykü dosyası" change={next=>{setError("");setStory(next);}}/>
      <label><input type="checkbox" checked={useRemainder} onChange={event=>{
        setError("");setRemaining(null);setPin("");setUseRemainder(event.currentTarget.checked);
      }}/> Bu paketin kalan işlerini aç</label>
      {useRemainder&&<>
        <p>Yerel doğrulayıcının ürettiği kalan iş sırasını ve kaydettiğin izini seç.
          Görünmeyen bir rolün teslim edildiği varsayılmaz; önceki onaylar içe aktarılmaz.</p>
        <JsonPick name="Yalnız bu paketin kalan iş sırası dosyası" change={next=>{setError("");setRemaining(next);}}/>
        <ShaField name="Kalan iş sırasının beklenen SHA-256 izi" pin={pin} change={next=>{setError("");setPin(next);}}/>
      </>}
      <button className="astral-pill" type="button" disabled={!manifest||!story||(useRemainder&&(!remaining||!validRosterDigest(pin)))}
        onClick={()=>void open()}>Yalnız seçilen proje paketini incele</button>
    </fieldset>
    <button className="astral-pill" type="button" onClick={close}>Bu paket seçimini bırak</button>
    {busy&&<p role="status">Seçilen paketin özgün ve kalan kaynakları denetleniyor…</p>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
