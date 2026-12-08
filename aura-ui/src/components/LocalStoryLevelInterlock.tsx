import {useState} from "react";
import {WALLS,doorKey,panelWallFree,type Level,type InterlockDraft,type SwingDraft,type Wall} from "../spatial/storyLevelDraft";

export default function LocalStoryLevelInterlock({level,gate,update}:{
  level:Level;gate:SwingDraft;update:(locks:readonly InterlockDraft[])=>void;
}){
  const [open,setOpen]=useState(false);
  const locks=level.kilitler??[];
  const lock=locks.find(row=>doorKey(row.a,row.b)===doorKey(gate.a,gate.b));
  const others=locks.filter(row=>row!==lock);
  const [preferred,prefer]=useState("");
  const [choice,choose]=useState<Wall>("guney");
  const validSides=(id:string)=>{
    const room=level.odalar.find(item=>item.id===id);
    return room?(Object.keys(WALLS) as Wall[]).filter(side=>panelWallFree(level,room,side)&&
      !others.some(item=>item.kumanda_oda===id&&item.cephe===side)):[];
  };
  const rooms=level.odalar.filter(room=>validSides(room.id).length>0);
  const room=lock?.kumanda_oda??(rooms.some(row=>row.id===preferred)?preferred:rooms[0]?.id??"");
  const sides=validSides(room);
  const wall=lock?.cephe??(sides.includes(choice)?choice:sides[0]);
  function save(nextRoom:string,nextWall:Wall){
    if(!validSides(nextRoom).includes(nextWall))return;
    update([...others,{a:gate.a,b:gate.b,kumanda_oda:nextRoom,cephe:nextWall}]);
  }
  return <section aria-label="Kapı kilidi ve duvar kumandası">
    <button className="astral-pill" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"Kilit kumandasını kapat":"Kilit kumandasını düzenle"}
    </button>
    {open&&<>
      <p>Kapı başlangıçta kilitli. Oyuncu bu duvar kumandasına ulaşıp G tuşuna basınca açılabilir.</p>
      {!rooms.length&&!lock?<p>Yerleştirmek için geçitsiz, penceresiz bir duvar gerekli.</p>:<>
        <label>Kumanda odası <select aria-label="Kumanda odası" value={room} onChange={event=>{
          const next=event.target.value;const walls=validSides(next);if(!walls.length)return;
          if(lock)save(next,walls.includes(lock.cephe)?lock.cephe:walls[0]);else prefer(next);
        }}>
          {lock&&!rooms.some(item=>item.id===room)&&<option value={room}>{room} (uygun değil)</option>}
          {rooms.map(item=><option key={item.id} value={item.id}>{item.id}</option>)}
        </select></label>
        <label>Kumanda duvarı <select aria-label="Kumanda duvarı" value={wall??""} onChange={event=>{
          const next=event.target.value as Wall;if(lock)save(room,next);else choose(next);
        }}>
          {lock&&wall&&!sides.includes(wall)&&<option value={wall}>{WALLS[wall][2]} (uygun değil)</option>}
          {sides.map(side=><option key={side} value={side}>{WALLS[side][2]}</option>)}
        </select></label>
        {lock?<button type="button" className="astral-pill" onClick={()=>update(others)}>Kapı kilidini kaldır</button>:
          <button type="button" className="astral-pill" disabled={!wall||locks.length>=8}
            onClick={()=>{if(wall)save(room,wall);}}>Kapıyı bu kumandaya bağla</button>}
      </>}
    </>}
  </section>;
}
