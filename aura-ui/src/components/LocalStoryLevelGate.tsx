import LocalStoryLevelInterlock from "./LocalStoryLevelInterlock";
import {useState} from "react";
import {SWING_WIDTH_MAX,doorKey,elevationOf,riseBetween,type Door,type InterlockDraft,type Level,type Room,type SwingDraft} from "../spatial/storyLevelDraft";

export default function LocalStoryLevelGate({level,door,a,b,update,updateLocks}:{
  level:Level;door:Door;a:Room;b:Room;update:(gates:readonly SwingDraft[])=>void;updateLocks:(locks:readonly InterlockDraft[])=>void;
}){
  const [open,setOpen]=useState(false);
  const gates=level.kanatlar??[];
  const identity=doorKey(door.a,door.b);
  const existing=gates.find(gate=>doorKey(gate.a,gate.b)===identity);
  const others=gates.filter(gate=>gate!==existing);
  const eligible=(room:Room)=>!others.some(gate=>gate.acilis===room.id)&&
    !level.gecitler.some(link=>{
      const peer=link.a===room.id?link.b:link.b===room.id?link.a:"";
      const other=level.odalar.find(r=>r.id===peer);
      return other&&elevationOf(other)>elevationOf(room);
    });
  const targets=[a,b].filter(eligible), valid=riseBetween(a,b)===0&&door.genislik_cm<=SWING_WIDTH_MAX;
  const [selected,setSelected]=useState("");
  const toward=targets.some(r=>r.id===selected)?selected:targets[0]?.id;
  function put(changes:Partial<SwingDraft>|null){
    if(!changes){update(others);return;}
    const direction=changes.acilis??existing?.acilis??toward;
    if(!valid||!direction||!targets.some(r=>r.id===direction))return;
    update([...others,{a:door.a,b:door.b,acilis:direction,yuzey:existing?.yuzey??"ahsap",...changes}]);
  }
  return <section aria-label={b.id+" hareketli kapısı"}>
    <button className="astral-pill" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"Kapı kanadı tasarımını kapat":"Kapı kanadı tasarımını aç"}
    </button>
    {open&&<>
      {(!valid||!targets.length)&&<p>Kanat için aynı kotta 95–130 cm geçit ve boş açılış alanı gerekir.</p>}
      {valid&&targets.length>0&&<label>Açıldığı oda <select aria-label="Kapının açıldığı oda"
        value={existing?.acilis??toward} onChange={event=>existing?put({acilis:event.target.value}):setSelected(event.target.value)}>
        {existing&&!targets.some(r=>r.id===existing.acilis)&&<option value={existing.acilis}>{existing.acilis} (uygun değil)</option>}
        {targets.map(room=><option key={room.id} value={room.id}>{room.id}</option>)}
      </select></label>}
      {!existing?<button className="astral-pill" type="button" disabled={!valid||!toward||gates.length>=12} onClick={()=>put({})}>Hareketli kapı ekle</button>:
        <>
          <label>Kanat yüzeyi <select aria-label="Kapı kanadı yüzeyi" value={existing.yuzey}
            disabled={!valid||!targets.some(r=>r.id===existing.acilis)}
            onChange={event=>put({yuzey:event.target.value as SwingDraft["yuzey"]})}>
            <option value="ahsap">Ahşap</option><option value="boyalimetal">Boyalı metal</option>
          </select></label>
          <button type="button" className="astral-pill" onClick={()=>put(null)}>Kapı kanadını kaldır</button>
          <LocalStoryLevelInterlock level={level} gate={existing} update={updateLocks}/>
        </>}
    </>}
  </section>;
}
