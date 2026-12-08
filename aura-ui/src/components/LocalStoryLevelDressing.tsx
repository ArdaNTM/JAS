import {useEffect,useRef,useState} from "react";
import {readExactLevelJson,type Level} from "../spatial/storyLevelDraft";

const corners={kuzeybati:"Kuzeybatı",kuzeydogu:"Kuzeydoğu",guneybati:"Güneybatı",guneydogu:"Güneydoğu"};
const props={bank:"Bank",raf:"Raf","calisma-masasi":"Çalışma masası","saklama-dolabi":"Saklama dolabı"};
const finishes={ahsap:"Ahşap",boyalimetal:"Boyalı metal",seramik:"Seramik"};
const tones={sicak:"Sıcak",dogal:"Doğal",serin:"Serin"};
const turns={0:"0°",90:"90°",180:"180°",270:"270°"};
type Prop={oda:string;kose:keyof typeof corners;tur:keyof typeof props;yon:number;renk:string;yuzey:keyof typeof finishes};
type Lamp={oda:string;ton:keyof typeof tones;guc:number};
type Plan={surum:1;mekan_sha256:string;esya:Prop[];islar:Lamp[]};
type Row=Record<string,unknown>;
const valid=(value:unknown,keys:string):value is Row=>!!value&&typeof value==="object"&&!Array.isArray(value)&&
  Object.keys(value).sort().join(" ")===keys;
const option=<T extends object>(list:T,value:unknown):value is Extract<keyof T,string>=>typeof value==="string"&&Object.hasOwn(list,value);
const count=(value:unknown,lo:number,hi:number):value is number=>typeof value==="number"&&Number.isInteger(value)&&lo<=value&&value<=hi;
export function validateDressing(value:unknown,level:Level,sha:string):Plan{
  const invalid=()=>new Error("Döşeme biçimi, eşya veya ışık ayarları geçersiz.");
  if(!valid(value,"esya islar mekan_sha256 surum")||value.surum!==1)throw invalid();
  if(!/^[a-f0-9]{64}$/.test(sha)||value.mekan_sha256!==sha)throw Error("Döşeme başka bir mekân dosyasına bağlı.");
  const {esya,islar}=value;
  if(!Array.isArray(esya)||!Array.isArray(islar)||esya.length>32||islar.length>16||esya.length+islar.length===0)throw invalid();
  const rooms=new Set(level.odalar.map(room=>room.id)),occupied=new Set<string>(),lit=new Set<string>();
  const known=(room:unknown):room is string=>typeof room==="string"&&rooms.has(room);
  return {surum:1,mekan_sha256:sha,esya:esya.map((row:unknown)=>{
    if(!valid(row,"kose oda renk tur yon yuzey")||!known(row.oda)||!option(corners,row.kose)||
      !option(props,row.tur)||!option(finishes,row.yuzey)||typeof row.yon!=="number"||!Object.hasOwn(turns,row.yon)||
      typeof row.renk!=="string"||!/^#[0-9A-F]{6}$/.test(row.renk))throw invalid();
    const id=row.oda+":"+row.kose;
    if(occupied.has(id))throw Error("Bir köşede yalnız bir eşya olabilir.");
    occupied.add(id);
    return {oda:row.oda,kose:row.kose,tur:row.tur,yon:row.yon,renk:row.renk,yuzey:row.yuzey};
  }),islar:islar.map((row:unknown)=>{
    if(!valid(row,"guc oda ton")||!known(row.oda)||!option(tones,row.ton)||!count(row.guc,40,180))throw invalid();
    if(lit.has(row.oda))throw Error("Bir odada yalnız bir tavan ışığı olabilir.");
    lit.add(row.oda);
    return {oda:row.oda,ton:row.ton,guc:row.guc};
  })};
}
function options(values:Readonly<Record<string,string>>){
  return Object.entries(values).map(([key,label])=><option key={key} value={key}>{label}</option>);
}
type Receipt={bytes:Uint8Array<ArrayBuffer>;sha:string};
export default function LocalStoryLevelDressing({level,levelSha}:{level:Level;levelSha:string}){
  const [open,setOpen]=useState(false),[room,setRoom]=useState(level.baslangic),[corner,setCorner]=useState<Prop["kose"]>("kuzeybati");
  const [plan,setPlan]=useState<Plan>({surum:1,mekan_sha256:levelSha,esya:[],islar:[]});
  const [receipt,setReceipt]=useState<Receipt|null>(null),[status,setStatus]=useState("");
  const input=useRef<HTMLInputElement>(null), epoch=useRef(0), url=useRef("");
  const prop=plan.esya.find(item=>item.oda===room&&item.kose===corner), lamp=plan.islar.find(item=>item.oda===room);
  function clean(){if(url.current)URL.revokeObjectURL(url.current);url.current="";}
  useEffect(()=>()=>{epoch.current++;clean();},[]);
  function invalidate(){clean();setReceipt(null);setStatus("");return ++epoch.current;}
  function change(updated:Plan){invalidate();setPlan(updated);}
  function editProp(value:Partial<Prop>|null){
    const keep=plan.esya.filter(item=>item!==prop);
    if(value&&keep.length<32)keep.push({...prop,oda:room,kose:corner,tur:prop?.tur??"bank",yon:prop?.yon??0,
      renk:prop?.renk??"#8A4F32",yuzey:prop?.yuzey??"ahsap",...value});
    change({...plan,esya:keep});
  }
  function editLamp(value:Partial<Lamp>|null){
    const keep=plan.islar.filter(item=>item!==lamp);
    if(value)keep.push({oda:room,ton:lamp?.ton??"dogal",guc:lamp?.guc??100,...value});
    change({...plan,islar:keep});
  }
  function error(ticket:number,detail:unknown){if(ticket===epoch.current)setStatus(detail instanceof Error?detail.message:"Döşeme incelenemedi.");}
  async function load(file:File){
    const ticket=invalidate();
    try{
      if(file.size<1||file.size>16384)throw Error("Döşeme dosyası boş veya 16 KiB sınırını aşıyor.");
      const next=validateDressing(readExactLevelJson(await file.arrayBuffer(),16384),level,levelSha);
      if(ticket!==epoch.current)return;
      setPlan(next);
      setStatus("Yerel döşeme açıldı. Üretim yapılmadı.");
    }catch(detail){error(ticket,detail);}
  }
  async function review(){
    const ticket=invalidate();
    try{
      const data=validateDressing(plan,level,levelSha);
      const bytes=new TextEncoder().encode(JSON.stringify(data,null,2)+"\n");
      if(!crypto.subtle)throw Error("Dosya izi için güvenli bir AURA oturumu gerekli.");
      const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
      if(ticket!==epoch.current)return;
      setReceipt({bytes,sha});setStatus("Döşeme izi hesaplandı. İndirme, üretim onayı değildir.");
    }catch(detail){error(ticket,detail);}
  }
  function save(){
    if(!receipt)return;
    clean();
    url.current=URL.createObjectURL(new Blob([receipt.bytes],{type:"application/json"}));
    const a=document.createElement("a");a.href=url.current;a.download="oyku-dosemesi.json";a.click();
  }
  return <section aria-label="Oda döşeme atölyesi" className="aura-level-controls">
    <button className="astral-pill" type="button" aria-expanded={open} onClick={()=>{invalidate();setOpen(!open);}}>
      {open?"Döşeme atölyesini kapat":"Döşeme atölyesini aç"}
    </button>
    {open&&<>
      <p>Eşyalar odanın köşelerine yerleşir; ortadaki yürüyüş hattı açık kalır. Bu plan, yukarıda incelenen mekân dosyasına bağlıdır.</p>
      <label>Oda <select aria-label="Oda" value={room} onChange={event=>setRoom(event.target.value)}>{level.odalar.map(row=><option key={row.id}>{row.id}</option>)}</select></label>
      <label>Köşe <select aria-label="Köşe" value={corner} onChange={event=>setCorner(event.target.value as Prop["kose"])}>{options(corners)}</select></label>
      <fieldset><legend>Eşya</legend>
        {!prop?<button className="astral-pill" type="button" disabled={plan.esya.length>=32} onClick={()=>editProp({})}>Köşeye eşya ekle</button>:<>
          <label>Biçim <select aria-label="Biçim" value={prop.tur} onChange={event=>editProp({tur:event.target.value as Prop["tur"]})}>{options(props)}</select></label>
          <label>Yön <select aria-label="Yön" value={prop.yon} onChange={event=>editProp({yon:Number(event.target.value)})}>{options(turns)}</select></label>
          <label>Yüzey <select aria-label="Yüzey" value={prop.yuzey} onChange={event=>editProp({yuzey:event.target.value as Prop["yuzey"]})}>{options(finishes)}</select></label>
          <label>Eşya rengi <input aria-label="Eşya rengi" type="color" value={prop.renk} onChange={event=>editProp({renk:event.target.value.toUpperCase()})}/></label>
          <button type="button" className="astral-pill" onClick={()=>editProp(null)}>Eşyayı kaldır</button>
        </>}
      </fieldset>
      <fieldset><legend>Tavan ışığı</legend>
        {!lamp?<button type="button" className="astral-pill" onClick={()=>editLamp({})}>Odaya ışık ekle</button>:<>
          <label>Ton <select aria-label="Ton" value={lamp.ton} onChange={event=>editLamp({ton:event.target.value as Lamp["ton"]})}>{options(tones)}</select></label>
          <label>Güç <input aria-label="Güç" type="range" min={40} max={180} value={lamp.guc} onChange={event=>editLamp({guc:Number(event.target.value)})}/> {lamp.guc}</label>
          <button type="button" className="astral-pill" onClick={()=>editLamp(null)}>Işığı kaldır</button>
        </>}
      </fieldset>
      <p>{plan.esya.length} eşya · {plan.islar.length} ışık</p>
      <div className="aura-level-actions">
        <button type="button" className="astral-pill" onClick={()=>input.current?.click()}>Döşeme dosyası aç</button>
        <input type="file" accept=".json,application/json" hidden ref={input} aria-label="Döşeme dosyası aç" onChange={event=>{
          const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)void load(file);
        }}/>
        <button type="button" className="astral-pill" onClick={()=>void review()}>Döşemeyi incele</button>
        <button type="button" className="astral-pill" disabled={!receipt} onClick={save}>İncelenen döşemeyi indir</button>
      </div>
      <p role="status">{status}</p>
      {receipt&&<dl className="aura-level-digests"><dt>Döşeme izi (SHA-256)</dt><dd>{receipt.sha}</dd></dl>}
    </>}
  </section>;
}
