import {useId,useState} from "react";
import type {CostumeActor,CostumeStory} from "../spatial/storyCostumeDraft";
import {eligibleFaceCraftActors,type PortraitPlan} from "../spatial/storyPortraitDraft";

type RosterAction=Readonly<{mode:"add"|"remove";ids:readonly string[]}>;
const lookup=(value:string)=>value.normalize("NFC").trim().toLocaleLowerCase("tr-TR");

export default function PortraitFaceCraftRoster({plan,story,selected,focused,change,disabled}:{
  plan:PortraitPlan; story:CostumeStory; selected:readonly string[]; focused:string;
  change:(next:readonly string[])=>void; disabled:boolean;
}){
  const [open,setOpen]=useState(false);
  const [filter,setFilter]=useState("");
  const [pending,setPending]=useState<RosterAction|null>(null);
  const namesId=useId();
  const descriptionId=useId();
  if(plan.surum!==2||!plan.portreler.length)return null;
  const planned=new Set(plan.portreler.map(row=>row.karakter));
  const chosen=new Set(eligibleFaceCraftActors(plan,selected));
  const authored=story.cast.filter(person=>planned.has(person.id));
  const needle=lookup(filter);
  const matching=authored.filter(person=>[person.name,person.id,person.role,person.location]
    .some(field=>lookup(field).includes(needle)));
  const candidate=(mode:RosterAction["mode"])=>matching
    .filter(person=>mode==="add"?!chosen.has(person.id):chosen.has(person.id)).map(person=>person.id);
  const added=candidate("add"), removed=candidate("remove");
  const pendingValid=pending!==null&&pending.ids.length>0&&
    pending.ids.join("\0")===candidate(pending.mode).join("\0");
  const grouped=new Map<string,CostumeActor[]>();
  for(const person of matching){
    const same=grouped.get(person.location)??[];
    same.push(person);grouped.set(person.location,same);
  }
  function chooseOne(actor:string,checked:boolean){
    if(!planned.has(actor))return;
    setPending(null);
    if(checked)chosen.add(actor);else chosen.delete(actor);
    change(eligibleFaceCraftActors(plan,[...chosen]));
  }
  function editVisible(mode:RosterAction["mode"]){
    const ids=candidate(mode);
    if(ids.length)setPending({mode,ids});
  }
  function applyVisible(){
    if(!pendingValid||!pending)return;
    for(const id of pending.ids){
      if(pending.mode==="add")chosen.add(id);else chosen.delete(id);
    }
    setPending(null);
    change(eligibleFaceCraftActors(plan,[...chosen]));
  }
  return <section className="aura-portrait-crafted" aria-label="Kadro için ayrıntılı yüz işçiliği">
    <h5>Ayrıntılı yüz işçiliği</h5>
    <p id={descriptionId}>Ten, burun ve kulak ayrıntısı yalnız seçilen özgün portrelere eklenir. Bu seçim üretim başlatmaz ya da başka bir karaktere izin vermez.</p>
    <button className="astral-pill" type="button" disabled={disabled} aria-expanded={open} aria-controls={namesId}
      onClick={()=>{setPending(null);setOpen(!open);}}>{open?"Yüz işçiliği listesini kapat":"Yüz işçiliği için karakter seç"}</button>
    <p role="status">{chosen.size} / {authored.length} portre seçildi.</p>
    {open&&<div id={namesId} className="aura-portrait-crafted-choices">
      <label>Portre kadrosunda ara
        <input aria-label="Portre kadrosunda ara" disabled={disabled} type="search" maxLength={70} value={filter}
          onChange={event=>{setPending(null);setFilter(event.currentTarget.value);}} />
      </label>
      {needle&&<p>{matching.length?matching.length+" portre bulundu.":"Aramanla eşleşen portre yok."}</p>}
      <div className="aura-portrait-actions">
        <button type="button" className="astral-pill" disabled={disabled||!added.length}
          onClick={()=>editVisible("add")}>Gösterilenlerden {added.length} portreyi ekle</button>
        <button type="button" className="astral-pill" disabled={disabled||!removed.length}
          onClick={()=>editVisible("remove")}>Gösterilenlerden {removed.length} portreyi çıkar</button>
      </div>
      {pending&&<div role="group" aria-label="Toplu yüz işçiliği taslak onayı" className="aura-portrait-crafted-confirm">
        <p>{pending.ids.length} portre {pending.mode==="add"?"seçime eklenecek":"seçimden çıkacak"}. Yalnız aşağıdaki adlar değişir.</p>
        <ul aria-label="Toplu işlemdeki portreler">
          {authored.filter(person=>pending.ids.includes(person.id)).map(person=>
            <li key={person.id}>{person.name} · {person.location}</li>)}
        </ul>
        {!pendingValid&&<p role="alert">Liste değişti. Bu toplu seçimi yeniden hazırla.</p>}
        <div className="aura-portrait-actions">
          <button type="button" className="astral-pill" disabled={disabled||!pendingValid}
            onClick={applyVisible}>{pending.mode==="add"?"Bu adları taslağa ekle":"Bu adları taslaktan çıkar"}</button>
          <button type="button" className="astral-pill" disabled={disabled}
            onClick={()=>setPending(null)}>Toplu seçimden vazgeç</button>
        </div>
      </div>}
      <div className="aura-portrait-crafted-list">
        {[...grouped].map(([location,people])=><fieldset key={location} disabled={disabled}>
          <legend>{location}</legend>
          {people.map(person=><label key={person.id} className="aura-portrait-crafted-pick">
            <input aria-label={person.name+" yüz işçiliği"} type="checkbox" checked={chosen.has(person.id)}
              aria-describedby={descriptionId} onChange={event=>chooseOne(person.id,event.currentTarget.checked)} />
            <span>{person.name}{person.id===focused&&<small> · Şu an açık portre</small>}<small>{person.role}</small></span>
          </label>)}
        </fieldset>)}
      </div>
      {chosen.size>0&&<details>
        <summary>Seçilen portrelerin tamamını gör</summary>
        <ul aria-label="Yüz işçiliği için seçilen portreler">
          {authored.filter(person=>chosen.has(person.id)).map(person=><li key={person.id}>{person.name} · {person.location}</li>)}
        </ul>
      </details>}
      <p>Arama yalnız listeyi süzer. Kaydedilecek dosyadaki bütün seçimler yukarıda sayılır.</p>
    </div>}
  </section>;
}
