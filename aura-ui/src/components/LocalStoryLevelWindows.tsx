import {useState} from "react";
import {WALLS,wallIsExterior,type Glazing,type Level,type Room,type Wall,type WindowDraft} from "../spatial/storyLevelDraft";

const sideKeys=Object.keys(WALLS) as Wall[];
export default function LocalStoryLevelWindows({room,level,update,status,invalidate}:{
  room:Room;level:Level;update:(windows:readonly WindowDraft[])=>void;status:(message:string)=>void;invalidate:()=>void;
}){
  const [open,setOpen]=useState(false);
  const [choice,select]=useState<Wall>("dogu");
  const exterior=sideKeys.filter(side=>wallIsExterior(level,room,side));
  const windows=level.pencereler??[];
  const actualSide=exterior.includes(choice)?choice:exterior[0];
  const window=windows.find(item=>item.oda===room.id&&item.cephe===actualSide);
  function put(changes:Partial<WindowDraft>|null){
    if(!actualSide)return;
    const remaining=windows.filter(item=>item!==window);
    if(changes)remaining.push({oda:room.id,cephe:actualSide,genislik_cm:window?.genislik_cm??110,
      denizlik_cm:window?.denizlik_cm??90,yukseklik_cm:window?.yukseklik_cm??90,cam:window?.cam??"saydam",...changes});
    update(remaining);
  }
  return <section aria-label="Dış cephe pencereleri">
    <button className="astral-pill" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"Pencere tasarımını kapat":"Pencere tasarımını aç"}
    </button>
    {open&&<>
      <p>Bu odada {windows.filter(item=>item.oda===room.id).length} pencere var. Açıklığın altındaki dış duvar yerinde kalır.</p>
      {!actualSide?<p>Bu odanın boş dış duvarı yok.</p>:<>
        <label>Dış duvar <select aria-label="Dış duvar" value={actualSide} onChange={event=>select(event.target.value as Wall)}>
          {exterior.map(side=><option key={side} value={side}>{WALLS[side][2]}</option>)}
        </select></label>
        {!window?<button type="button" className="astral-pill" disabled={windows.length>=32} onClick={()=>put({})}>Bu duvara pencere ekle</button>:
        <fieldset><legend>Pencere açıklığı</legend>
          <label>Net genişlik (cm)<input type="number" aria-label="Pencere net genişliği" min={70} max={160}
            key={actualSide+":"+window.genislik_cm} defaultValue={window.genislik_cm} onInput={invalidate}
            onBlur={event=>{
              const value=event.currentTarget.valueAsNumber;
              if(!Number.isInteger(value)||value<70||value>160){
                event.currentTarget.value=String(window.genislik_cm);status("Pencere net genişliğini 70–160 cm arasında yaz.");return;
              }
              if(value!==window.genislik_cm)put({genislik_cm:value});
            }}/></label>
          <label>Denizlik kotu <select aria-label="Denizlik kotu" value={window.denizlik_cm}
            onChange={event=>put({denizlik_cm:Number(event.target.value) as WindowDraft["denizlik_cm"]})}>
            {[90,110,130].map(value=><option key={value} value={value}>{value} cm</option>)}
          </select></label>
          <label>Net yükseklik <select aria-label="Pencere net yüksekliği" value={window.yukseklik_cm}
            onChange={event=>put({yukseklik_cm:Number(event.target.value) as WindowDraft["yukseklik_cm"]})}>
            {[60,90].map(value=><option key={value} value={value}>{value} cm</option>)}
          </select></label>
          <label>Cam <select aria-label="Pencere camı" value={window.cam} onChange={event=>put({cam:event.target.value as Glazing})}>
            <option value="saydam">Saydam cam</option><option value="acik">Açık açıklık</option>
          </select></label>
          <button type="button" className="astral-pill" onClick={()=>put(null)}>Pencereyi kaldır</button>
        </fieldset>}
      </>}
    </>}
  </section>;
}
