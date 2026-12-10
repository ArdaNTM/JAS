import {useContext,useEffect,useRef,useState} from "react";
import {DrawerImageVisibility} from "./drawerImageVisibility";
import {readPortraitStory,STORY_CAST_BATCH,STORY_LIMIT,type CostumeStory} from "../spatial/storyCostumeDraft";
import {
  BROW_NAMES,FACE_NAMES,HAIR_NAMES,LOCK_COUNTS,PART_NAMES,PORTRAIT_LIMIT,PORTRAIT_OPTIONS_LIMIT,TEXTURE_NAMES,VOLUMES,
  decodePortraitPlan,decodePortraitOptionsDraft,fillMissingPortraits,eligibleDetailedIrisActors,eligibleFaceCraftActors,eligiblePortraitActors,irisTooLight,makePortraitReceipt,migratePortraits,seedPortrait,type PortraitPlan,type PortraitRow,type PortraitOptionSelection,
} from "../spatial/storyPortraitDraft";
import { PortraitBrowSketch } from "./PortraitBrowSketch";
import LocalStoryPortraitSheetReview from "./LocalStoryPortraitSheetReview";
import LocalStoryPortraitMouthDocket from "./LocalStoryPortraitMouthDocket";
import LocalStoryPortraitMouthFollowup from "./LocalStoryPortraitMouthFollowup";
import PortraitFaceCraftRoster from "./PortraitFaceCraftRoster";
import { PortraitLidSketch } from "./PortraitLidSketch";
import LocalStoryPortraitProduction from "./LocalStoryPortraitProduction";
import LocalStoryPortraitRoster from "./LocalStoryPortraitRoster";
import { authoringPortraitOptions } from "../spatial/storyPortraitProduction";
import "./localStoryPortraitAuthoring.css";

const empty=():PortraitPlan=>({surum:2,portreler:[]});
type StudioDraft=Readonly<{plan:PortraitPlan}>&PortraitOptionSelection;
type History={current:StudioDraft;undo:StudioDraft[];redo:StudioDraft[]};
const noOptions=():PortraitOptionSelection=>({irisActors:[],gazeActors:[],browActors:[],lidActors:[],faceActors:[]});
const fresh=():History=>({current:{plan:empty(),...noOptions()},undo:[],redo:[]});
type Receipt=Awaited<ReturnType<typeof makePortraitReceipt>>;
const message=(error:unknown)=>error instanceof Error?error.message:"Yerel portre dosyası açılamadı.";

export default function LocalStoryPortraitAuthoring({blocked=false}:{blocked?:boolean}){
  const visible=useContext(DrawerImageVisibility)&&!blocked;
  const [open,setOpen]=useState(false);
  useEffect(()=>{if(!visible)setOpen(false);},[visible]);
  return <section className="astral-card" aria-label="Öykü portre atölyesi">
    <h3>Öykü portre atölyesi</h3>
    <p>Karakterin yüzünü ve saçını tasarla. Yalnız cihazındaki taslak düzenlenir; üretim ayrı yerel onay gerektirir.</p>
    <button className="astral-pill" type="button" disabled={!visible} aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"Portre atölyesini kapat":"Portre atölyesini aç"}
    </button>
    {visible&&open&&<PortraitStudio/>}
  </section>;
}

function PortraitStudio(){
  const [story,setStory]=useState<CostumeStory|null>(null);
  const [state,setState]=useState(fresh);
  const [actor,setActor]=useState("");
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [upgrade,setUpgrade]=useState(false);
  const [fillReview,setFillReview]=useState(false);
  const [receipt,setReceipt]=useState<Receipt|null>(null);
  const source=useRef<ArrayBuffer|null>(null), request=useRef(0), objectURL=useRef("");
  const {plan:current,irisActors,gazeActors,browActors,lidActors,faceActors}=state.current;
  const choices={irisActors,gazeActors,browActors,lidActors,faceActors};
  const map=new Map(current.portreler.map(row=>[row.karakter,row]));
  const person=story?.cast.find(row=>row.id===actor);
  const selected=map.get(actor);
  const missing=story?.cast.filter(candidate=>!map.has(candidate.id))??[];
  function clean(){if(objectURL.current)URL.revokeObjectURL(objectURL.current);objectURL.current="";}
  function invalidate(){clean();setReceipt(null);setBusy(false);setStatus("");setUpgrade(false);setFillReview(false);return ++request.current;}
  useEffect(()=>()=>{request.current++;clean();},[]);
  function commit(value:PortraitPlan,chosen:PortraitOptionSelection=choices){
    invalidate();
    setState(old=>({current:{plan:value,irisActors:eligibleDetailedIrisActors(value,chosen.irisActors),
      gazeActors:eligiblePortraitActors(value,chosen.gazeActors),
      browActors:eligiblePortraitActors(value,chosen.browActors),
      lidActors:eligiblePortraitActors(value,chosen.lidActors),
      faceActors:eligibleFaceCraftActors(value,chosen.faceActors)},undo:[...old.undo.slice(-19),old.current],redo:[]}));
  }
  function toggleNativeFeature(kind:"gazeActors"|"irisActors"|"browActors"|"lidActors",checked:boolean){
    if(!selected||(kind==="irisActors"&&current.surum!==2))return;
    const id=selected.karakter,previous=state.current[kind];
    const chosen=checked?[...new Set([...previous,id])]:previous.filter(value=>value!==id);
    commit(current,{...choices,[kind]:chosen});
  }
  function change(patch:Partial<PortraitRow>){
    if(selected)commit({...current,portreler:current.portreler.map(row=>row===selected?{...row,...patch}:row)});
  }
  function recall(reverse:boolean){
    invalidate();
    setState(old=>{
      const from=reverse?old.undo:old.redo;
      if(!from.length)return old;
      const current=from[from.length-1];
      return reverse?{current,undo:old.undo.slice(0,-1),redo:[...old.redo.slice(-19),old.current]}:
        {current,undo:[...old.undo.slice(-19),old.current],redo:old.redo.slice(0,-1)};
    });
  }
  async function fileBytes(file:File,max:number){
    if(!file.size||file.size>max)throw Error("Dosya boş veya boyut sınırını aşıyor.");
    return file.arrayBuffer();
  }
  async function openStory(file:File){
    const ticket=invalidate();
    setBusy(true);setStory(null);setState(fresh());setActor("");source.current=null;
    try{
      const data=await fileBytes(file,STORY_LIMIT),preview=readPortraitStory(data);
      if(ticket!==request.current)return;
      source.current=data;setStory(preview);setActor(preview.cast[0].id);
      setStatus(preview.cast.length+" öykü karakteri bulundu.");
    }catch(error){if(ticket===request.current)setStatus(message(error));}
    finally{if(ticket===request.current)setBusy(false);}
  }
  async function openPortraits(file:File){
    if(!story)return;
    const ticket=invalidate();setBusy(true);
    try{
      const draft=decodePortraitPlan(await fileBytes(file,PORTRAIT_LIMIT),story);
      if(ticket!==request.current)return;
      commit(draft,noOptions());setActor(draft.portreler[0].karakter);setStatus("Portre taslağı açıldı. İndirmeden önce tekrar incele.");
    }catch(error){if(ticket===request.current)setStatus(message(error));}
    finally{if(ticket===request.current)setBusy(false);}
  }
  async function review(){
    if(!story||!source.current)return;
    const ticket=invalidate();setBusy(true);
    try{
      const next=await makePortraitReceipt(current,story,source.current,irisActors,gazeActors,browActors,lidActors,faceActors);
      if(ticket!==request.current)return;
      setReceipt(next);setStatus(next.optionsSha
        ? "Plan ve ayrı üretim seçenekleri hazır. İndirme, Blender üretimi için onay değildir."
        : "İki dosya izi hazır. İndirme, Blender üretimi için onay değildir.");
    }catch(error){if(ticket===request.current)setStatus(message(error));}
    finally{if(ticket===request.current)setBusy(false);}
  }
  async function openOptions(file:File){
    const original=receipt;
    if(!original||!story)return;
    const ticket=++request.current;
    setBusy(true);setStatus("");
    try{
      const draft=decodePortraitOptionsDraft(await fileBytes(file,PORTRAIT_OPTIONS_LIMIT),current,original);
      if(ticket!==request.current)return;
      commit(current,draft);
      setStatus("Üretim seçenekleri taslağa açıldı. Yeni dosya izini almadan önce yeniden incele.");
    }catch(error){if(ticket===request.current)setStatus(message(error));}
    finally{if(ticket===request.current)setBusy(false);}
  }
  function save(which:"plan"|"options"){
    const bytes=which==="plan"?receipt?.bytes:receipt?.optionsBytes;
    if(!bytes)return;
    clean();
    objectURL.current=URL.createObjectURL(new Blob([bytes],{type:"application/json"}));
    const a=document.createElement("a");a.href=objectURL.current;
    a.download=which==="plan"?"oyku-portreleri.json":"portre-uretim-secenekleri.json";
    a.click();
  }
  return <div className="aura-portrait">
    <div className="aura-portrait-actions">
      <Pick caption="Portre öyküsü dosyası seç" action={openStory} disabled={busy}/>
      <Pick caption="Portre taslağı aç" action={openPortraits} disabled={!story||busy}/>
    </div>
    <LocalStoryPortraitRoster />
    <LocalStoryPortraitMouthDocket />
    <LocalStoryPortraitMouthFollowup />
    {!story?<p role="status">{busy?"Yerel öykü inceleniyor…":status||"Henüz öykü seçilmedi."}</p>:<>
      <h4>{story.title}</h4>
      <p>{current.portreler.length}/{story.cast.length} portre · {current.surum===1?"Sürüm 1, temel portre":"Sürüm 2, ayrıntılı saç"}</p>
      {story.cast.length>STORY_CAST_BATCH&&<p>
        Öyküdeki bütün karakterler seçilebilir. Bu geniş kadroyu topluca doldurmak yerine bir karakter seçip portresini hazırla.
      </p>}
      {missing.length>0&&story.cast.length<=STORY_CAST_BATCH&&<section aria-label="Eksik portre taslakları" className="aura-portrait-batch">
        <p>Bu yerel pakette {missing.length} portre taslağı eksik. Daha büyük kadroları ayrı inceleme paketleriyle tamamlayabilirsin.</p>
        <button type="button" className="astral-pill" disabled={busy} aria-expanded={fillReview}
          onClick={()=>setFillReview(!fillReview)}>Eksik portreleri gözden geçir</button>
        {fillReview&&<div>
          <p>Yalnız aşağıdaki özgün karakterler için farklı başlangıç taslakları yazılır. Var olan yüz/saç seçimleri ve üretim izinleri aynı kalır.</p>
          <ul aria-label="Bu paketteki eksik portreler">
            {missing.map(person=><li key={person.id}>{person.name} · {person.location}</li>)}
          </ul>
          <div className="aura-portrait-actions">
            <button type="button" className="astral-pill" disabled={busy} onClick={()=>{
              const count=missing.length;
              try {commit(fillMissingPortraits(current,story));setStatus(count+" yeni taslak eklendi. Henüz model üretilmedi.");}
              catch(reason){setStatus(message(reason));}
            }}>Yalnız eksik portreleri taslağa ekle</button>
            <button type="button" className="astral-pill" onClick={()=>setFillReview(false)}>Portre eklemekten vazgeç</button>
          </div>
        </div>}
      </section>}

      <label>Öykü karakteri <select aria-label="Öykü karakteri" value={actor} onChange={event=>setActor(event.target.value)} disabled={busy}>
        {story.cast.map(item=><option key={item.id} value={item.id}>{item.name}{map.has(item.id)?" · Düzenlendi":""}</option>)}
      </select></label>
      {person&&<section aria-label="Seçilen karakterin portresi">
        <h5>{person.name}</h5><p>{person.role} · {person.location}</p>
        {!selected?<>{current.portreler.length>=STORY_CAST_BATCH&&<p role="note">
          Bu taslak paketi dolu. İndirip sakladıktan sonra taslaktan bir portre çıkar; öyküdeki kadro değişmez.
        </p>}
        <button className="astral-pill" type="button" disabled={busy||current.portreler.length>=STORY_CAST_BATCH} onClick={()=>
          commit({...current,portreler:[...current.portreler,seedPortrait(person,current.surum)]})}>Bu karaktere portre ekle</button></>:
          <>
            <figure className="aura-portrait-visual"><HairPreview profile={selected}/><figcaption>Saç ve renk şeması; üretilmiş 3B model değil.</figcaption></figure>
            <fieldset className="aura-portrait-fields" disabled={busy}><legend>Portre ve saç ayarları</legend>
              <Field title="Yüz biçimi" values={FACE_NAMES} value={selected.yuz} onChange={yuz=>change({yuz})}/>
              <Field title="Saç kesimi" values={HAIR_NAMES} value={selected.sac} onChange={sac=>change({sac})}/>
              <Field title="Kaş biçimi" values={BROW_NAMES} value={selected.kas} onChange={kas=>change({kas})}/>
              <label>Saç rengi <input type="color" aria-label="Saç rengi" value={selected.sac_rengi} onChange={event=>change({sac_rengi:event.target.value.toUpperCase()})}/></label>
              <label>İris rengi <input type="color" aria-label="İris rengi" value={selected.iris_rengi} onChange={event=>change({iris_rengi:event.target.value.toUpperCase()})}/></label>
              {irisTooLight(selected.iris_rengi)&&<p role="note">Daha koyu bir iris rengi seç; göz bebeği belirgin kalmalı.</p>}
              <label className="aura-portrait-iris-choice">
                <input type="checkbox" checked={gazeActors.includes(actor)} onChange={event=>toggleNativeFeature("gazeActors",event.target.checked)}
                  aria-describedby="aura-gaze-help"/> Düzenlenebilir yatay bakış
              </label>
              <p id="aura-gaze-help">Yerel modelde sağa ve sola bakış denetimi ekler. Göz kapama ayrı kalır; buradaki çizim hareket etmez.</p>
              <label className="aura-portrait-iris-choice">
                <input type="checkbox" checked={browActors.includes(actor)} onChange={event=>toggleNativeFeature("browActors",event.target.checked)}
                  aria-describedby="aura-brows-help"/> Düzenlenebilir kaş mimikleri
              </label>
              <p id="aura-brows-help">Yerel modelde her kaşa ayrı çatma ve kavis denetimi ekler. Model nötr açılır.</p>
              <label className="aura-portrait-iris-choice">
                <input type="checkbox" checked={lidActors.includes(actor)} onChange={event=>toggleNativeFeature("lidActors",event.target.checked)}
                  aria-describedby="aura-lids-help"/> Düzenlenebilir göz açıklığı
              </label>
              <p id="aura-lids-help">Yerel modelde iki gözü ayrı ayrı kısma veya geniş açma denetimi ekler. Bakış yönü ve göz kapama ayrı kalır.</p>
              {current.surum===2&&<>
                <label className="aura-portrait-iris-choice">
                  <input type="checkbox" checked={irisActors.includes(actor)} onChange={event=>toggleNativeFeature("irisActors",event.target.checked)}
                    aria-describedby="aura-detailed-iris-help"/> Ayrıntılı iris üretim seçeneği
                </label>
                <p id="aura-detailed-iris-help">Yerel 3B üretimde bu karakterin irisine renk damarları ekler; önizleme şeması değişmez.</p>
                <Field title="Saç dokusu" values={TEXTURE_NAMES} value={selected.sac_dokusu??"duz"} onChange={sac_dokusu=>change({sac_dokusu})}/>
                <Field title="Saç ayrımı" values={PART_NAMES} value={selected.sac_ayrimi??"orta"} onChange={sac_ayrimi=>change({sac_ayrimi})}/>
                <label>Saç hacmi <select aria-label="Saç hacmi" value={selected.sac_hacmi??105} onChange={event=>
                  change({sac_hacmi:Number(event.target.value) as PortraitRow["sac_hacmi"]})}>
                  {VOLUMES.map(volume=><option key={volume} value={volume}>{volume}</option>)}
                </select></label>
              </>}
            </fieldset>
            {browActors.includes(actor)&&<PortraitBrowSketch key={`brow-${actor}`} style={selected.kas}
              hair={selected.sac_rengi} iris={selected.iris_rengi}/>}
            {lidActors.includes(actor)&&<PortraitLidSketch key={`lid-${actor}`} iris={selected.iris_rengi}/>}
            <button type="button" className="astral-pill" disabled={busy} onClick={()=>commit({...current,
              portreler:current.portreler.filter(row=>row.karakter!==actor)})}>Bu portreyi taslaktan kaldır</button>
          </>}
      </section>}
      {person&&source.current&&<LocalStoryPortraitSheetReview key={actor} actor={actor} source={source.current}/>}
      {current.surum===1&&<div className="aura-portrait-actions">
        <button type="button" className="astral-pill" disabled={busy} onClick={()=>setUpgrade(!upgrade)}>Ayrıntılı saç planına geçir</button>
        {upgrade&&<div role="group" aria-label="Sürüm geçişi onayı">
          <p>Bu taslaktaki {current.portreler.length} portreye düz doku, orta ayrım ve 105 hacim eklenir. Yüz ve renkler korunur.</p>
          <button type="button" className="astral-pill" onClick={()=>commit(migratePortraits(current))}>Sürüm 2 taslağına geç</button>{" "}
          <button type="button" className="astral-pill" onClick={()=>setUpgrade(false)}>Vazgeç</button>
        </div>}
      </div>}
      <PortraitFaceCraftRoster key={story.title} plan={current} story={story} selected={faceActors}
        focused={actor} change={next=>commit(current,{...choices,faceActors:next})} disabled={busy}/>
      <div className="aura-portrait-review">
        <h5>Üretim dosyasını incele</h5>
        {!!current.portreler.length&&<ul>{story.cast.flatMap(item=>{
          const row=map.get(item.id);
          return row?[<li key={item.id}>{item.name} · {HAIR_NAMES[row.sac]}{
            row.sac_dokusu&&row.sac_ayrimi?` · ${TEXTURE_NAMES[row.sac_dokusu]}, ${PART_NAMES[row.sac_ayrimi].toLowerCase()} ayrım, ${row.sac_hacmi} hacim, ${LOCK_COUNTS[row.sac_dokusu]} tutam`:""
          }{irisActors.includes(item.id)?" · Ayrıntılı iris":""}{gazeActors.includes(item.id)?" · Düzenlenebilir yatay bakış":""}{
            browActors.includes(item.id)?" · Düzenlenebilir kaş mimikleri":""
          }{lidActors.includes(item.id)?" · Düzenlenebilir göz açıklığı":""}{faceActors.includes(item.id)?" · Yüz işçiliği":""}</li>]:[];
        })}</ul>}
        <div className="aura-portrait-actions">
          <button className="astral-pill" type="button" disabled={!state.undo.length||busy} onClick={()=>recall(true)}>Geri al</button>
          <button className="astral-pill" type="button" disabled={!state.redo.length||busy} onClick={()=>recall(false)}>Yinele</button>
          <button className="astral-pill" type="button" disabled={!current.portreler.length||busy} onClick={()=>void review()}>Portre planını incele</button>
          <button className="astral-pill" type="button" disabled={!receipt||busy} onClick={()=>save("plan")}>İncelenen portre planını indir</button>
          <Pick caption="Yerel üretim seçeneklerini taslağa aç" action={openOptions} disabled={!receipt||busy}/>
        </div>
        <p role="status">{busy?"Yerel portre inceleniyor…":status}</p>
        {receipt&&<dl className="aura-portrait-digests"><dt>Öykü izi (SHA-256)</dt><dd data-portrait="story">{receipt.storySha}</dd>
          <dt>Portre izi (SHA-256)</dt><dd data-portrait="plan">{receipt.planSha}</dd></dl>}
        {receipt&&source.current&&selected&&person&&current.surum===2&&<LocalStoryPortraitProduction
          key={receipt.storySha+":"+receipt.planSha+":"+actor} source={source.current} plan={receipt.bytes.buffer}
          storySha={receipt.storySha} planSha={receipt.planSha} actor={actor} label={person.name}
          initialOptions={authoringPortraitOptions(actor,choices)}/>}
        {receipt&&(receipt.irisOptions||receipt.gazeOptions||receipt.browOptions||receipt.lidOptions||receipt.faceOptions.length>0)&&<div className="aura-portrait-native-options">
          {receipt.irisOptions&&<label>Yerel üretim için iris seçenekleri
            <textarea readOnly value={receipt.irisOptions} rows={2}/>
          </label>}
          {receipt.gazeOptions&&<label>Yerel üretim için bakış seçenekleri
            <textarea readOnly value={receipt.gazeOptions} rows={2}/>
          </label>}
          {receipt.browOptions&&<label>Yerel üretim için kaş seçenekleri
            <textarea readOnly value={receipt.browOptions} rows={2}/>
          </label>}
          {receipt.lidOptions&&<label>Yerel üretim için göz açıklığı seçenekleri
            <textarea readOnly value={receipt.lidOptions} rows={2}/>
          </label>}
          {receipt.faceOptions.length>0&&<p>Yüz işçiliği için Sürüm 3 seçenek dosyasını ve aşağıdaki onay izini birlikte kullan.
            Bu seçimler yalnız listedeki karakterleri kapsar.</p>}
          {receipt.optionsSha&&<>
            <dl className="aura-portrait-digests"><dt>Üretim seçenekleri izi (SHA-256)</dt>
              <dd data-portrait="options">{receipt.optionsSha}</dd></dl>
            <button type="button" className="astral-pill" disabled={busy} onClick={()=>save("options")}>Üretim seçeneklerini ayrı indir</button>
          </>}
          <p>Bu seçimler portre JSON’una yazılmaz. Yerel üretimde seçenek dosyasını ve ayrı onay izini ya da yukarıdaki tek tek seçenekleri kullan. Buradan üretim başlamaz.</p>
        </div>}
      </div>
    </>}
  </div>;
}

function Pick({caption,action,disabled}:{caption:string;action:(file:File)=>void|Promise<void>;disabled:boolean}){
  const input=useRef<HTMLInputElement>(null);
  return <>
    <button type="button" className="astral-pill" disabled={disabled} onClick={()=>input.current?.click()}>{caption}</button>
    <input type="file" accept=".json,application/json" hidden ref={input} aria-label={caption} onChange={event=>{
      const file=event.target.files?.[0];event.target.value="";if(file)void action(file);
    }}/>
  </>;
}

function Field<K extends string>({title,values,value,onChange}:{title:string;values:Record<K,string>;value:K;onChange:(value:K)=>void}){
  return <label>{title} <select aria-label={title} value={value} onChange={event=>onChange(event.target.value as K)}>
    {Object.entries(values).map(([id,label])=><option key={id} value={id}>{String(label)}</option>)}
  </select></label>;
}

const paths:Record<PortraitRow["sac"],string>={
  "duz-kisa":"M24 64C15 26 37 15 64 16c34 0 46 21 41 48L89 54l-14-20-20 1-13 18z",
  "yana-taranmis":"M19 66C16 39 22 17 58 16c39-4 55 18 47 54l-13-19-12-10-25 1-21 17z",
  katli:"M20 111C13 66 11 20 57 16c40-8 58 17 52 96L91 97l-2-34-14-27-26 8-11 17-3 40z",
};

function HairPreview({profile}:{profile:PortraitRow}){
  const x=profile.sac_ayrimi==="sol"?47:profile.sac_ayrimi==="sag"?79:64;
  const wave=profile.sac_dokusu==="kivircik"?9:profile.sac_dokusu==="dalgali"?4:0;
  const crown=(profile.sac_hacmi??105)/105;
  return <svg viewBox="0 0 128 134" role="img" aria-label="Saç silueti ve renk şeması">
    <path d="M37 67C37 31 88 31 91 67c1 24-9 44-27 50-17-4-28-26-27-50z" fill="#aa8f83"/>
    <path d={paths[profile.sac]} fill={profile.sac_rengi} transform={`translate(0 ${52*(1-crown)}) scale(1 ${crown})`}/>
    {[-24,-12,0,12,24].map(offset=><path key={offset} d={`M${x+offset*.55} 24q${offset+wave} 12 ${offset+2} 32`}
      stroke="#f1d4c8" strokeWidth="1.25" fill="none" opacity={profile.sac_dokusu ? .08+.018*wave : .13}/>)}
    <circle cx="53" cy="73" r="4" fill={profile.iris_rengi}/><circle cx="77" cy="73" r="4" fill={profile.iris_rengi}/>
  </svg>;
}
