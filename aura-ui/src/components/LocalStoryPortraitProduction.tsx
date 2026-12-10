import {useEffect,useId,useRef,useState} from "react";
import LocalReceiptPortraitMesh from "./LocalReceiptPortraitMesh";
import LocalPortraitCopyCheck from "./LocalPortraitCopyCheck";
import LocalSingleCharacterArtifactReview from "./LocalSingleCharacterArtifactReview";
import {LocalPortraitReopenExport,LocalPortraitReopenImport} from "./LocalPortraitReopenPacket";
import {matchesPortraitReopenSelection,matchesPortraitReopenProof,type PortraitReopenPacket} from "../spatial/storyPortraitReopen";
import {
  attachPortraitReview,readCompletedPortraitProduction,makePortraitProductionSelection,readPortraitProductionReview,requestPortraitProductionReview,
  runApprovedPortraitProduction,validPortraitApprovalId,validPortraitOutputName,
  PORTRAIT_PRODUCTION_OPTIONS,PORTRAIT_PRODUCTION_OPTION_LABELS,
  type ExactPortraitApprovalStatus,type PortraitProductionProof,type PortraitProductionReview,type PortraitProductionSelection,
  type PortraitProductionChoice,type PortraitProductionOption,
} from "../spatial/storyPortraitProduction";

type Props=Readonly<{source:ArrayBuffer;plan:ArrayBuffer;storySha:string;planSha:string;actor:string;label:string;
  initialOptions:PortraitProductionChoice}>;
type FixedProps=Readonly<{fixed:PortraitProductionSelection;label:string;
  onProof:(selection:PortraitProductionSelection,proof:PortraitProductionProof)=>void}>;

export function ReviewedRosterPortraitProduction(props:FixedProps){
  return <section className="aura-portrait-review" aria-label="İzinli yerel portre üretimi">
    <h5>Tek iş için ayrı yetkili onayı</h5>
    <ProductionEditor {...props}/>
  </section>;
}

const optionNotes:Readonly<Record<PortraitProductionOption,string>>={
  iris:"İrise renk ve yüzey ayrıntıları ekler.",
  bakis:"Düzenlenebilir yatay bakış denetimi ekler.",
  kas:"Tek başına temel düzenlenebilir kaşları kullanır. Yüz işçiliği de seçilirse kaşlar o yüze uyarlanır.",
  "goz-acikligi":"Gözleri ayrı ayrı daha açık veya kısık ayarlamayı sağlar.",
  yuz:"Daha ayrıntılı yüz biçimi ve malzeme işçiliği ekler.",
};
const approvalDetails:Readonly<Record<ExactPortraitApprovalStatus,string>>={
  bekliyor:"Yetkili inceleme bekleniyor.",onayli:"Ayrı yetkili onayı doğrulandı.",
  reddedildi:"Yetkili inceleme isteği reddetti.",suresi_doldu:"Bu inceleme onayının süresi doldu.",
  kullanildi:"Bu tek kullanımlık onay tüketildi.",geri_alindi:"Yetkili kişi onayı geri aldı.",
};
const failure=(reason:unknown)=>reason instanceof Error?reason.message:"Yerel AURA bağlantısı kullanılamıyor.";

export default function LocalStoryPortraitProduction(props:Props){
  const [expanded,setExpanded]=useState(false);
  return <section className="aura-portrait-review" aria-label="İzinli yerel portre üretimi">
    <h5>İzinli yerel üretim</h5>
    <p>Tek seçili özgün portre ve ona bağlı mekân. Yalnız ayrı yapılandırılmış yerel Linux üreticisiyle, yetkili incelemeyle çalışır.</p>
    <button className="astral-pill" type="button" aria-expanded={expanded} onClick={()=>setExpanded(old=>!old)}>
      {expanded?"Yerel üretim seçimini kapat":"İzinli üretim seçimini aç"}
    </button>
    <LocalSingleCharacterArtifactReview key={props.actor+":"+props.storySha}
      actor={props.actor} label={props.label} storySha={props.storySha}/>
    {expanded&&<ProductionEditor {...props}/>}
  </section>;
}
function ProductionEditor(props:Props|FixedProps){
  const fixed="fixed" in props?props.fixed:undefined;
  const {label}=props;
  const [job,setJob]=useState(fixed?.job??"");
  const [mode,setMode]=useState<"explicit"|"legacy">("explicit");
  const [options,setOptions]=useState<PortraitProductionChoice>("fixed" in props?props.fixed.options??[]:props.initialOptions);
  const modeName=useId(), optionHelp=useId();
  const firstMode=useRef<HTMLInputElement>(null);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [selection,setSelection]=useState<PortraitProductionSelection|null>(fixed??null);
  const [review,setReview]=useState<PortraitProductionReview|null>(null);
  const [priorId,setPriorId]=useState("");
  const [reopenPacket,setReopenPacket]=useState<PortraitReopenPacket|null>(null);
  const [approvalState,setApprovalState]=useState<ExactPortraitApprovalStatus|null>(null);
  const [proof,setProof]=useState<PortraitProductionProof|null>(null);
  const [observedCopies,setObservedCopies]=useState<PortraitProductionProof|null>(null);
  const [reopenMismatch,setReopenMismatch]=useState(false);
  const [restoredProof,setRestoredProof]=useState(false);
  const [uncertainProduction,setUncertainProduction]=useState(false);
  const [intent,setIntent]=useState(false);
  const revision=useRef(0);
  const ongoing=useRef<AbortController|null>(null);
  const digestPanel=useRef<HTMLElement|null>(null);
  const selectionPanel=useRef<HTMLElement|null>(null);
  const reviewPanel=useRef<HTMLElement|null>(null);
  const reviewTrigger=useRef<HTMLButtonElement|null>(null);
  const pendingFocus=useRef<{trigger:HTMLButtonElement;panel:"selection"|"review"|"proof"|"reviewTrigger"}|null>(null);

  function invalidate(){
    pendingFocus.current=null;
    revision.current++;
    ongoing.current?.abort();
    ongoing.current=null;
    setBusy("");setError("");setSelection(fixed??null);setReview(null);setPriorId("");setReopenPacket(null);setApprovalState(null);setProof(null);setObservedCopies(null);setReopenMismatch(false);setRestoredProof(false);setUncertainProduction(false);setIntent(false);
  }

  useEffect(()=>()=>{revision.current++;ongoing.current?.abort();},[]);

  useEffect(()=>{
    const next=pendingFocus.current;
    if(!next)return;
    const target=next.panel==="selection"?selectionPanel.current:next.panel==="review"?reviewPanel.current:
      next.panel==="reviewTrigger"?reviewTrigger.current:digestPanel.current;
    if(!target)return;
    pendingFocus.current=null;
    // Chromium can discard focus when the trigger is disabled or removed.
    // Do not move focus if the user has chosen another control while waiting.
    if(document.activeElement===next.trigger||document.activeElement===document.body)target.focus();
  },[selection,review,proof]);

  async function prepare(trigger:HTMLButtonElement){
    if("fixed" in props)return;
    const returnFocus=document.activeElement===trigger;
    invalidate();
    const version=revision.current;
    setBusy("Seçilen üretim izleri hesaplanıyor…");
    try{
      const next=await makePortraitProductionSelection(props.source,props.plan,props.storySha,props.planSha,props.actor,job,mode==="explicit"?options:undefined);
      if(version===revision.current){
        if(returnFocus)pendingFocus.current={trigger,panel:"selection"};
        setSelection(next);
      }
    }catch(reason){if(version===revision.current)setError(failure(reason));}
    finally{if(version===revision.current)setBusy("");}
  }

  async function act(phase:"review"|"reattach"|"status"|"produce"|"receipt"|"recover",trigger?:HTMLButtonElement){
    const returnFocus=trigger&&document.activeElement===trigger?trigger:null;
    const input=selection, approved=review;
    if(!input||busy||proof||((phase==="review"||phase==="reattach")&&review)
      ||(phase==="reattach"&&!validPortraitApprovalId(priorId))||(phase==="status"&&!approved)
      ||(phase==="receipt"&&(!approved||approvalState!=="kullanildi"))
      ||(phase==="recover"&&(!approved||!uncertainProduction))
      ||(phase==="produce"&&(!approved||!intent||approvalState!=="onayli"||reopenPacket!==null)))return;
    ongoing.current?.abort();
    const controller=new AbortController();
    ongoing.current=controller;
    const version=++revision.current;
    setError("");
    setBusy(phase==="review"?"Yerel inceleme isteniyor…":(phase==="status"||phase==="reattach")?"Bu kesin yerel onay kontrol ediliyor…"
      :phase==="recover"?"Bu kesin üretimin sonucu yeniden inceleniyor…":phase==="receipt"?"Yayımlanmış yerel paket yeniden doğrulanıyor…":"Yerel paketi üretmeye çalışıyor…");
    setIntent(false);
    if(phase!=="review"&&phase!=="receipt")setApprovalState(null);
    try{
      if(phase==="review"){
        const received=await requestPortraitProductionReview(input,controller.signal);
        if(version===revision.current){
          if(returnFocus)pendingFocus.current={trigger:returnFocus,panel:"review"};
          setReview(received);setReopenPacket(null);setPriorId("");setApprovalState("bekliyor");
        }
      }else if(phase==="reattach"){
        if(reopenPacket&&(!matchesPortraitReopenSelection(reopenPacket,input)||reopenPacket.inceleme_kimligi!==priorId)){
          throw Error("Yerel yeniden açma dosyası bu kesin seçime ait değil.");
        }
        const previous=attachPortraitReview(input,priorId);
        const current=await readPortraitProductionReview(previous,controller.signal);
        if(reopenPacket&&current!=="kullanildi")throw Error(
          "Yeniden açma dosyası yalnız tamamlanmış bir üretimin makbuzu için kullanılabilir. Yeni üretim açılmadı.");
        if(version===revision.current){
          if(returnFocus)pendingFocus.current={trigger:returnFocus,panel:"review"};
          setReview(previous);
          setApprovalState(current);
          setPriorId("");
        }
      }else if(phase==="status"&&approved){
        const current=await readPortraitProductionReview(approved,controller.signal);
        if(version===revision.current){
          setApprovalState(current);
          if(current!=="kullanildi")setUncertainProduction(false);
        }
      }else if((phase==="receipt"||phase==="recover")&&approved){
        if(phase==="recover"){
          const current=await readPortraitProductionReview(approved,controller.signal);
          if(version!==revision.current)return;
          setApprovalState(current);
          if(current!=="kullanildi"){
            setUncertainProduction(false);
            return;
          }
        }
        const completed=await readCompletedPortraitProduction(approved,controller.signal);
        if(version!==revision.current)return;
        if(reopenPacket&&!matchesPortraitReopenProof(reopenPacket,approved,completed)){
          setReopenMismatch(true);
          throw Error("Doğrulanan yerel makbuz bu dosyada beklenen bildirim veya önizleme iziyle eşleşmiyor.");
        }
        setReopenMismatch(false);
        if(version===revision.current){
          if(returnFocus)pendingFocus.current={trigger:returnFocus,panel:"proof"};
          setUncertainProduction(false);setRestoredProof(true);setProof(completed);
          if("fixed" in props)props.onProof(input,completed);
        }
      }else if(phase==="produce"&&approved){
        const completed=await runApprovedPortraitProduction(approved,controller.signal);
        if(version===revision.current){
          if(returnFocus)pendingFocus.current={trigger:returnFocus,panel:"proof"};
          setProof(completed);
          if("fixed" in props)props.onProof(input,completed);
        }
      }
    }catch(reason){
      if(version===revision.current){
        if(phase==="produce")setUncertainProduction(true);
        setError(failure(reason));
      }
    }
    finally{if(version===revision.current){setBusy("");ongoing.current=null;}}
  }

  function clearExpiredReview(trigger:HTMLButtonElement){
    if(busy||proof||!selection||!review||approvalState!=="suresi_doldu"||uncertainProduction)return;
    // Keep only the exact staged input. Never turn expiry into a new request
    // or carry a previous decision or production intent to the next review.
    pendingFocus.current=document.activeElement===trigger?{trigger,panel:"reviewTrigger"}:null;
    setReview(null);setApprovalState(null);setPriorId("");setReopenPacket(null);setIntent(false);setError("");
  }

  function dropMismatchedReopen(trigger:HTMLButtonElement){
    if(busy||proof||!reopenMismatch||!reopenPacket||!review||approvalState!=="kullanildi")return;
    // Keep the staged input but drop both the advisory file and its attached
    // reference. No request runs until the user expressly selects another ID.
    pendingFocus.current=document.activeElement===trigger?{trigger,panel:"reviewTrigger"}:null;
    setReview(null);setApprovalState(null);setPriorId("");setReopenPacket(null);
    setReopenMismatch(false);setIntent(false);setError("");
  }

  function editOptions() {
    invalidate();
    // The enabled control is available on the following paint; never leave
    // focus on the edit button that was removed with the staged selection.
    requestAnimationFrame(()=>firstMode.current?.focus());
  }

  return <div className="story-passage-editor">
    <p>{label} seçili. Bu ayarlar yalnız bu yerel üretim isteğine aittir; portre taslağına yazılmaz.
      Veri bu cihazdaki AURA çekirdeğine gider; internete veya başka bir hesaba gönderilmez.</p>
    {!fixed&&<><fieldset className="aura-portrait-fields" disabled={Boolean(busy)||Boolean(selection)}>
      <legend>Üretim tarifi</legend>
      <label><input type="radio" ref={firstMode} name={modeName} checked={mode==="explicit"}
        onChange={()=>setMode("explicit")}/> Ayrıntıları tek tek seç</label>
      <label><input type="radio" name={modeName} checked={mode==="legacy"}
        onChange={()=>setMode("legacy")}/> Önceki sabit tarifi kullan</label>
      {mode==="legacy"&&<p>Önceki sabit tarif yüz işçiliği ve ifade kontrolleri ekler. Bağlamak istediğin incelemenin
        bu tarif, aynı yerel üretici sürümü, aynı dosyalar, karakter ve çıktı adıyla açılmış olması gerekir.</p>}
    </fieldset>
    {mode==="explicit"&&<fieldset className="aura-portrait-fields" disabled={Boolean(busy)||Boolean(selection)}
      aria-describedby={optionHelp}>
      <legend>Bu portre için üretim ayrıntıları</legend>
      <p id={optionHelp}>Başlangıçta yalnız seçili karakterin taslağındaki ayrıntılar işaretli. Hiçbiri seçilmezse temel portre üretilir.</p>
      {PORTRAIT_PRODUCTION_OPTIONS.map(option=><div key={option}>
        <label><input type="checkbox" checked={options.includes(option)} aria-describedby={`${optionHelp}-${option}`}
          onChange={event=>{
            const checked=event.currentTarget.checked;
            setOptions(current=>PORTRAIT_PRODUCTION_OPTIONS.filter(value=>value===option?checked:current.includes(value)));
          }}/> {PORTRAIT_PRODUCTION_OPTION_LABELS[option]}</label>
        <p id={`${optionHelp}-${option}`}>{optionNotes[option]}</p>
      </div>)}
    </fieldset>}
    <label className="aura-stage-field">Yerel çıktı klasörünün kısa adı
      <input type="text" autoComplete="off" maxLength={48} value={job} disabled={Boolean(busy)}
        aria-invalid={Boolean(job)&&!validPortraitOutputName(job)}
        onChange={event=>{invalidate();setJob(event.currentTarget.value);}} />
      <small>Yol yazma. Örnek: jale-portre. Var olan çıktının üstüne yazılmaz.</small>
    </label>
    <button type="button" className="astral-pill" disabled={Boolean(busy)||Boolean(selection)||!validPortraitOutputName(job)}
      onClick={event=>void prepare(event.currentTarget)}>Yalnız seçili portreyi üretim için incele</button></>}
    {selection&&<section ref={selectionPanel} tabIndex={-1} aria-label="İzin bekleyen üretim seçimi">
      <dl className="aura-stage-receipt">
        <dt>Karakter ve mekân</dt><dd>{selection.actor} · {selection.room}</dd>
        <dt>Yerel çıktı adı</dt><dd>{selection.job}</dd>
        <dt>Tam öykü izi (SHA-256)</dt><dd><code>{selection.storySha}</code></dd>
        <dt>Yalnız seçili portre izi (SHA-256)</dt><dd><code>{selection.portraitSha}</code></dd>
        <dt>İncelemeye bağlanan üretim ayrıntıları</dt><dd><ChoiceSummary options={selection.options}/></dd>
      </dl>
      {fixed?<p>İş sırasındaki çıktı adı ve ayrıntılar kilitli. Başka seçim için bu işi bırak.</p>:
        <button type="button" className="astral-pill" disabled={Boolean(busy)}
          onClick={editOptions}>Üretim ayrıntılarını değiştir</button>}
      {!review&&<>
        <button ref={reviewTrigger} type="button" className="astral-pill" disabled={Boolean(busy)}
          onClick={event=>void act("review",event.currentTarget)}>Ayrı yetkili inceleme iste</button>
        <LocalPortraitReopenImport selection={selection} disabled={Boolean(busy)}
          onSelect={packet=>{setError("");setReopenPacket(packet);setPriorId(packet.inceleme_kimligi);}}/>
        <label className="aura-stage-field">Önceki yerel inceleme kimliği
          <input type="text" autoComplete="off" maxLength={64} value={priorId} disabled={Boolean(busy)}
            aria-invalid={Boolean(priorId)&&!validPortraitApprovalId(priorId)}
            onChange={event=>{setError("");setReopenPacket(null);setPriorId(event.currentTarget.value);}} />
          <small>Yalnız bu kaynaklara, karaktere ve aynı çıktı adına ait bir kimliği bağlayabilirsin.</small>
        </label>
        <button type="button" className="astral-pill" disabled={Boolean(busy)||!validPortraitApprovalId(priorId)}
          onClick={event=>void act("reattach",event.currentTarget)}>Önceki incelemeyi bu kesin seçime bağla</button>
        {reopenPacket&&<p role="status">Bu kimlik yalnız eski makbuzu doğrulamak için seçildi; üretim başlatamaz.</p>}
      </>}
    </section>}
    {review&&<section ref={reviewPanel} tabIndex={-1} aria-label="Yerel üretim onay durumu">
      {!proof&&<>
        <p>İstek kaydedildi. Bu ekran onay vermez. Yetkili inceleyen kişi, aşağıdaki kimliğe bağlı kaynakları ve çıktıyı ayrıca onaylamalı.</p>
        <dl className="aura-stage-receipt"><dt>İnceleme kimliği</dt><dd><code>{review.approval}</code></dd></dl>
        <button type="button" className="astral-pill" disabled={Boolean(busy)}
          onClick={()=>void act("status")}>Bu incelemenin durumunu kontrol et</button>
        {approvalState&&<p role="status">{approvalDetails[approvalState]}</p>}
        {approvalState==="suresi_doldu"&&!uncertainProduction&&
          <button type="button" className="astral-pill" disabled={Boolean(busy)}
            onClick={event=>clearExpiredReview(event.currentTarget)}>Süresi dolan incelemeyi bırak, seçimi koru</button>}
        <label><input type="checkbox" checked={intent} disabled={Boolean(busy)||approvalState!=="onayli"||reopenPacket!==null}
          onChange={event=>setIntent(event.currentTarget.checked)} />
          Onaylı bu seçimi yerelde üret
        </label>
        <button type="button" className="astral-pill" disabled={Boolean(busy)||!intent||approvalState!=="onayli"||reopenPacket!==null}
          onClick={event=>void act("produce",event.currentTarget)}>Onaylı yerel üretimi dene</button>
        {approvalState==="kullanildi"&&!uncertainProduction&&<button type="button" className="astral-pill" disabled={Boolean(busy)}
          onClick={event=>void act("receipt",event.currentTarget)}>Var olan yerel makbuzu doğrula</button>}
        {reopenMismatch&&<button type="button" className="astral-pill" disabled={Boolean(busy)}
          onClick={event=>dropMismatchedReopen(event.currentTarget)}>Eşleşmeyen dosyayı bırak, seçimi koru</button>}
        {uncertainProduction&&<div role="group" aria-label="Yanıtı alınamayan üretim">
          <p>Üretimin son yanıtı doğrulanamadı. İş tamamlanmış olabilir; aynı işi yeniden başlatmadan sonucunu kontrol edebilirsin.</p>
          <button type="button" className="astral-pill" disabled={Boolean(busy)}
            onClick={event=>void act("recover",event.currentTarget)}>Bu üretimin sonucunu yeniden doğrula</button>
        </div>}
        <p>Üretim başladıktan sonra ekranı kapatmak işi durdurmayabilir. Yanıt kaybolduysa aynı incelemeyi bağla ve makbuzu doğrula; üretim tekrar başlatılmaz.</p>
      </>}
      <button type="button" className="astral-pill" disabled={Boolean(busy)}
        onClick={invalidate}>Bu ekrandaki üretim seçimini bırak</button>
    </section>}
    {proof&&<section ref={digestPanel} tabIndex={-1} aria-label="Doğrulanan yerel üretim makbuzu">
      <h6>Düzenlenebilir yerel paket hazır</h6>
      <p>{restoredProof?`${job} adlı mevcut yerel paket tekrar doğrulandı; yeni üretim yapılmadı.`
        :`Yetkili çalışanın ayarladığı yerel dizinde ${job} adlı yeni paket oluşturuldu.`} Varlıklar tarayıcıdan sunulmaz.</p>
      <dl className="aura-stage-receipt"><dt>Paket bildirimi izi</dt><dd><code>{proof.manifest}</code></dd>
        <dt>Makbuzdaki üretim ayrıntıları</dt><dd><ChoiceSummary options={proof.options}/></dd>
      </dl>
      <ul>{[...proof.files.keys()].map(name=><li key={name}><code>{name}</code></li>)}</ul>
      <LocalPortraitCopyCheck key={proof.manifest} proof={proof} onObservation={setObservedCopies}/>
      {review&&observedCopies===proof&&<LocalReceiptPortraitMesh selection={review.selection} proof={proof}/>}

      {review&&<details>
        <summary>Bu makbuzu daha sonra yeniden aç</summary>
        <p>Aynı öyküyü ve portre taslağını aç. Aşağıdaki karakter, çıktı adı ve makbuzdaki üretim ayrıntılarıyla seçimi hazırla.
          Bu kimliği Önceki yerel inceleme kimliği alanına gir. İncelemeyi bağladıktan sonra var olan yerel makbuzu doğrula.</p>
        <dl className="aura-stage-receipt">
          <dt>İncelemeye bağlı karakter ve mekân</dt><dd>{review.selection.actor} · {review.selection.room}</dd>
          <dt>Aynı yerel çıktı adı</dt><dd><code>{review.selection.job}</code></dd>
          <dt>Yerel inceleme kimliği</dt><dd><code>{review.approval}</code></dd>
        </dl>
        <p>Bu bilgiler yalnız bu makbuzu tanımlar; yeni onay vermez veya üretim başlatmaz.</p>
        <LocalPortraitReopenExport review={review} proof={proof} copiesObserved={observedCopies===proof}/>
      </details>}
    </section>}
    {busy&&<p role="status">{busy}</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}

function ChoiceSummary({options}:{options?:PortraitProductionChoice}) {
  if(options===undefined)return <>Önceki sabit üretim tarifi</>;
  if(!options.length)return <>Temel portre, ek ayrıntı yok</>;
  return <>{options.map(option=>PORTRAIT_PRODUCTION_OPTION_LABELS[option]).join(", ")}</>;
}
