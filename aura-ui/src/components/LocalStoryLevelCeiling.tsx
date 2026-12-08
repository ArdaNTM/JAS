import {useState} from "react";
import {CEILING_OPENINGS,type CeilingDraft,type Level,type Room} from "../spatial/storyLevelDraft";

export default function LocalStoryLevelCeiling({room,level,update}:{
  room:Room;level:Level;update:(ceilings:readonly CeilingDraft[])=>void;
}){
  const [open,setOpen]=useState(false);
  const ceiling=level.tavanlar?.find(item=>item.oda===room.id);
  function put(changes:Partial<CeilingDraft>|null){
    const others=(level.tavanlar??[]).filter(item=>item.oda!==room.id);
    if(changes)others.push({oda:room.id,aciklik_cm:ceiling?.aciklik_cm??0,yuzey:ceiling?.yuzey??"siva",...changes});
    update(others);
  }
  return <section aria-label="Oda tavanı ve tepe açıklığı">
    <button className="astral-pill" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"Tavan tasarımını kapat":"Tavan tasarımını aç"}
    </button>
    {open&&<>
      <p>Tavan odanın zemininden 2,75 m yukarıda. İstersen merkezde kare bir tepe açıklığı bırak.</p>
      {!ceiling?<button className="astral-pill" type="button" onClick={()=>put({})}>Odaya tavan ekle</button>:
        <fieldset><legend>Tavan levhaları</legend>
          <label>Tepe açıklığı <select aria-label="Tepe açıklığı" value={ceiling.aciklik_cm}
            onChange={event=>put({aciklik_cm:Number(event.target.value)})}>
            {CEILING_OPENINGS.map(size=><option key={size} value={size}>{size?size+" × "+size+" cm":"Kapalı"}</option>)}
          </select></label>
          <label>Tavan yüzeyi <select aria-label="Tavan yüzeyi" value={ceiling.yuzey}
            onChange={event=>put({yuzey:event.target.value as CeilingDraft["yuzey"]})}>
            <option value="siva">Sıva</option><option value="ahsap">Ahşap</option>
          </select></label>
          <button type="button" className="astral-pill" onClick={()=>put(null)}>Tavanı kaldır</button>
        </fieldset>}
    </>}
  </section>;
}
