import {useEffect,useId,useRef,useState} from "react";
import type {CheckedStoryProject} from "../spatial/storyProjectPackages";
import type {ReviewedRoomObservations} from "../spatial/storyProjectLedgerDecor";
import {
  LIGHT_BOUNDS,LIGHTS_PER_ROOM,LIGHTING_FILE,LIGHTING_ROOMS,LIGHTING_ROUTE_BYTES,
  blankRoomLight,exportLightingDecor,inspectLightingRoute,validLightingRouteStamp,
  type LightComparison,type LightDraft,type LightingReceipt,type LightingSelection,
} from "../spatial/storyProjectLightingDecor";
import "./localStoryLightingDecor.css";

const angleFieldLabels={
  x:"Yatay yer",depth:"Derinlik",height:"Yükseklik",range:"Menzil",
} as const;
const fieldOrder=["x","depth","height","range"] as const;
const phaseFields=[
  {label:"Gözlemden önce",color:"beforeColor",power:"beforePower"},
  {label:"Gözlemden sonra",color:"afterColor",power:"afterPower"},
] as const;
const role=(packet:number,scene:string)=>packet+":"+scene;
const errorText=(reason:unknown,fallback:string)=>reason instanceof Error?reason.message:fallback;

function LightForm({item,index,update,remove}:{item:LightDraft;index:number;
  update:(field:keyof LightDraft,value:string)=>void;remove?:()=>void}) {
  return <fieldset className="story-passage-end">
    <legend>{index+1}. ışık</legend>
    <div className="story-lighting-fields">
      <label className="aura-stage-field">Işık kimliği
        <input value={item.id} type="text" maxLength={20} autoComplete="off" spellCheck={false}
          onChange={event=>update("id",event.currentTarget.value)} />
      </label>
      {fieldOrder.map(field=><label key={field} className="aura-stage-field">{angleFieldLabels[field]} (cm)
        <input type="number" min={LIGHT_BOUNDS[field][0]} max={LIGHT_BOUNDS[field][1]} step={1} value={item[field]}
          onChange={event=>update(field,event.currentTarget.value)} />
      </label>)}
    </div>
    <div className="story-lighting-phases">{phaseFields.map(phase=><fieldset key={phase.label} className="story-passage-end">
      <legend>{phase.label}</legend>
      <label className="aura-stage-field">Renk
        <input type="color" value={item[phase.color]}
          onChange={event=>update(phase.color,event.currentTarget.value)} />
        <small>{item[phase.color]}</small>
      </label>
      <label className="aura-stage-field">Güç (Blender W)
        <input type="number" min={LIGHT_BOUNDS.power[0]} max={LIGHT_BOUNDS.power[1]} step={1} value={item[phase.power]}
          onChange={event=>update(phase.power,event.currentTarget.value)} />
      </label>
    </fieldset>)}</div>
    {remove&&<button type="button" className="astral-pill" onClick={remove}>Bu ışığı çıkar</button>}
  </fieldset>;
}

function FloorLighting({lights,stage}:{lights:readonly LightComparison[];stage:"once"|"sonra"}) {
  const title=stage==="once"?"Gözlemden önce ışık yerleri":"Gözlemden sonra ışık yerleri";
  return <figure className="story-passage-sketch story-lighting-plate">
    <svg viewBox="0 0 310 105" role="img" aria-label={title}>
      <rect x="12" y="12" width="286" height="81" rx="8" fill="Canvas" stroke="currentColor"/>
      <path d="M155 12v81 M12 52h286" fill="none" stroke="currentColor" strokeDasharray="4 5"/>
      {lights.map((light,i)=>{
        const x=12+(light.x_cm-LIGHT_BOUNDS.x[0])*286/(LIGHT_BOUNDS.x[1]-LIGHT_BOUNDS.x[0]);
        const y=12+(light.derinlik_cm-LIGHT_BOUNDS.depth[0])*81/(LIGHT_BOUNDS.depth[1]-LIGHT_BOUNDS.depth[0]);
        const radius=7+light[stage].guc/15;
        return <g key={light.id}>
          <title>{i+1}. ışık · {light[stage].renk} · {light[stage].guc} Blender W</title>
          <circle cx={x} cy={y} r={radius} fill={light[stage].renk} stroke="currentColor"/>
          <text x={x} y={y+4} textAnchor="middle" fill="#121922" fontSize="11">{i+1}</text>
        </g>;
      })}
    </svg>
    <figcaption>{title}. Nokta büyüklüğü güç değerini gösterir; gerçek ışık veya parlaklık ölçümü değildir.</figcaption>
  </figure>;
}

export default function LocalStoryLightingDecor({proof,workspaceSha}:Readonly<{proof:CheckedStoryProject;workspaceSha:string}>) {
  const [picked,setPicked]=useState<File|null>(null),[stamp,setStamp]=useState("");
  const [basis,setBasis]=useState<ReviewedRoomObservations|null>(null);
  const [choices,setChoices]=useState<LightingSelection[]>([]);
  const [allow,setAllow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [result,setResult]=useState<LightingReceipt|null>(null);
  const generation=useRef(0), target=useRef<HTMLElement>(null), hint=useId();
  useEffect(()=>()=>{generation.current++;},[]);
  useEffect(()=>{if(result)target.current?.focus({preventScroll:true});},[result]);

  function invalidate(clearBasis=false){
    generation.current++;setAllow(false);setResult(null);setBusy(false);setError("");
    if(clearBasis){setBasis(null);setChoices([]);}
  }
  async function checkRoute(){
    if(!picked||!validLightingRouteStamp(stamp))return;
    if(picked.size<1||picked.size>LIGHTING_ROUTE_BYTES){setError("Sınır içinde bir yerel rota dosyası seç.");return;}
    const current=++generation.current;
    setBasis(null);setChoices([]);setAllow(false);setResult(null);setBusy(true);setError("");
    try {
      const bytes=await picked.arrayBuffer();
      if(bytes.byteLength!==picked.size)throw Error("Rota dosyası okunurken boyutu değişti.");
      const ready=await inspectLightingRoute(bytes,proof,workspaceSha,stamp);
      if(generation.current===current)setBasis(ready);
    } catch(reason){if(generation.current===current)setError(errorText(reason,"Yerel rota okunamadı."));}
    finally{if(generation.current===current)setBusy(false);}
  }
  const slots=basis?.slots??[];
  const byKey=new Map(slots.map(slot=>[slot.key,slot]));
  const scenes=[...new Map(slots.map(slot=>[role(slot.paket,slot.mekan),slot])).keys()];
  function chooseScene(key:string,slot:string){
    invalidate();
    setChoices(old=>{
      const current=old.findIndex(row=>{const n=byKey.get(row.slot);return n&&role(n.paket,n.mekan)===key;});
      if(!slot)return old.filter((_,index)=>index!==current);
      if(current<0)return old.length<LIGHTING_ROOMS?[...old,{slot,lights:[blankRoomLight(1)]}]:old;
      // Changing the trigger cannot silently carry the previous lighting/job permission.
      return old.map((entry,index)=>index===current?{slot,lights:[blankRoomLight(1)]}:entry);
    });
  }
  function updateLights(slot:string,edit:(old:readonly LightDraft[])=>readonly LightDraft[]){
    invalidate();
    setChoices(old=>old.map(row=>row.slot===slot?{...row,lights:edit(row.lights)}:row));
  }
  async function review(){
    if(!basis||!allow||!choices.length)return;
    const current=++generation.current;
    setResult(null);setBusy(true);setError("");
    try {
      const exact=await exportLightingDecor(basis,choices);
      if(generation.current===current)setResult(exact);
    } catch(reason){if(generation.current===current)setError(errorText(reason,"Yerel ışık taslağı hazırlanamadı."));}
    finally{if(generation.current===current)setBusy(false);}
  }
  function download(){
    if(!result||!allow)return;
    const address=URL.createObjectURL(new Blob([result.bytes],{type:"application/json"}));
    const a=document.createElement("a");a.href=address;a.download=LIGHTING_FILE;a.click();
    setTimeout(()=>URL.revokeObjectURL(address),1000);
  }
  return <section className="story-passage-editor" aria-label="Yerel sahne ışığı">
    <h6>Bir gözlemle değişen sahne ışığı</h6>
    <p>Bu Godot tesliminde onaylı, gözlem içeren bir rota seç. Her mekânda yalnız bir kayıtlı gözlem ışığı değiştirebilir. Konum aynı kalır; renk veya güç değişir.</p>
    <label className="aura-stage-field">Sahne ışığının onaylı rota dosyası
      <input type="file" accept=".json,application/json" onChange={event=>{invalidate(true);setPicked(event.currentTarget.files?.[0]??null);}} />
    </label>
    <label className="aura-stage-field">Sahne ışığının saklanan rota izi
      <input value={stamp} type="text" autoComplete="off" spellCheck={false} aria-describedby={hint} maxLength={70}
        onChange={event=>{invalidate(true);setStamp(event.currentTarget.value);}} />
      <small id={hint}>Önceki rota incelemesindeki 64 karakterlik SHA-256 izi.</small>
    </label>
    <button className="astral-pill" type="button" disabled={busy||!picked||!validLightingRouteStamp(stamp)}
      onClick={()=>void checkRoute()}>Işık için rota dosyasını doğrula</button>
    {basis&&<section aria-label="Doğrulanan ışık mekânları">
      <p role="status">Rota izi eşleşti; {scenes.length} mekânda mevcut gözlemler doğrulandı.</p>
      <p>{choices.length} / {LIGHTING_ROOMS} seçili mekân. Her mekânda en fazla iki ışık.</p>
      {scenes.map(key=>{
        const observations=slots.filter(slot=>role(slot.paket,slot.mekan)===key);
        const first=observations[0], row=choices.find(choice=>observations.some(item=>item.key===choice.slot));
        return <fieldset key={key} className="story-passage-end">
          <legend>{first.paket}. paket · {first.place}</legend>
          <label className="aura-stage-field">Işığı değiştiren gözlem
            <select value={row?.slot??""} disabled={!row&&choices.length>=LIGHTING_ROOMS}
              onChange={event=>chooseScene(key,event.currentTarget.value)}>
              <option value="">Bu mekâna ışık ekleme</option>
              {observations.map(slot=><option key={slot.key} value={slot.key}>{slot.gozlem}. {slot.name}</option>)}
            </select>
          </label>
          {row?.lights.map((light,i)=><LightForm key={i} item={light} index={i}
            update={(field,value)=>updateLights(row.slot,old=>old.map((item,n)=>n===i?{...item,[field]:value}:item))}
            remove={row.lights.length>1?()=>updateLights(row.slot,old=>old.filter((_,n)=>n!==i)):undefined} />)}
          {row&&row.lights.length<LIGHTS_PER_ROOM&&<button type="button" className="astral-pill"
            onClick={()=>updateLights(row.slot,old=>[...old,blankRoomLight(2)])}>İkinci ışığı ekle</button>}
        </fieldset>;
      })}
      {choices.length>0&&<label className="story-passage-permit">
        <input type="checkbox" checked={allow} onChange={event=>{invalidate();setAllow(event.currentTarget.checked);}} />
        Seçili ışıkları yalnız bu rota ve gözlemler için ayrı taslağa ekle
      </label>}
      <button className="astral-pill" type="button" disabled={!choices.length||!allow||busy} onClick={()=>void review()}>Önce ve sonra ışıklarını incele</button>
    </section>}
    {error&&<p role="alert">{error}</p>}
    {result&&<section ref={target} tabIndex={-1} aria-label="İncelenen sahne ışığı" className="story-passage-receipt">
      <h6>Yerel ışık karşılaştırması hazır</h6>
      {result.rooms.map(({slot,lights})=><section key={slot.key} aria-label={slot.paket+". paket ışık karşılaştırması"}>
        <p>{slot.place} · {slot.gozlem}. gözlem: {slot.name}</p>
        <div className="story-lighting-phases"><FloorLighting stage="once" lights={lights}/><FloorLighting stage="sonra" lights={lights}/></div>
        <ul>{lights.map(light=><li key={light.id}>{light.id}: {light.once.renk}, {light.once.guc} W → {light.sonra.renk}, {light.sonra.guc} W.
          Sabit yer: {light.x_cm}, {light.derinlik_cm}, {light.yukseklik_cm} cm.</li>)}</ul>
      </section>)}
      <dl className="aura-stage-receipt">
        <dt>Değişmeyen teslim izi</dt><dd><code>{basis?.workspace}</code></dd>
        <dt>Değişmeyen rota izi</dt><dd><code>{basis?.sha}</code></dd>
        <dt>Yerel ışık inceleme izi</dt><dd><code data-story-lighting-digest>{result.sha}</code></dd>
      </dl>
      <p>Tarayıcı Blender ve Godot başlatmaz. Ayrı yeni yerel çıktı üretmek için rota onayına ek olarak <code>--sahne-isigi {LIGHTING_FILE} --isik-onayi {result.sha}</code> kullan.</p>
      <button className="astral-pill" type="button" onClick={download}>Sahne ışığı taslağını indir</button>
    </section>}
  </section>;
}
