import { useId, useState, type ReactNode } from "react";
import AstralSignalMark from "./AstralSignalMark";
import {
  appearanceSignalGroups,appearanceSignalGroupSummary,appearanceSignalModes,appearanceSignalNeighbor,
} from "./astralAppearanceSignalGuideState";
import { astralSignals, type AstralSignalMode } from "./astralSignals";

export default function AstralAppearanceSignalGuide({
  mode,example,follow,onFollow,onExample,marked,onMark,children,
}:{
  mode:AstralSignalMode;
  example:AstralSignalMode;
  follow:boolean;
  onFollow:(value:boolean)=>void;
  onExample:(mode:AstralSignalMode)=>void;
  marked:ReadonlySet<AstralSignalMode>;
  onMark:(mode:AstralSignalMode)=>void;
  children:ReactNode;
}){
  const id=useId();
  const next=appearanceSignalNeighbor(example,1);
  const previous=appearanceSignalNeighbor(example,-1);
  const status=astralSignals[mode];
  const reviewed=marked.has(example);
  const [stepNotice,setStepNotice]=useState("");
  function step(target:AstralSignalMode|null) {
    if(!target)return;
    onExample(target);
    setStepNotice("Seçilen örnek: "+astralSignals[target].label);
  }
  return <section className="crest-signal-guide" aria-labelledby={id+"-guide"}>
    <header className="crest-signal-guide-heading">
      <h4 id={id+"-guide"}>Durum işaretleri</h4>
      <button type="button" className="astral-pill crest-signal-follow" aria-pressed={follow} onClick={()=>onFollow(!follow)}>
        Gerçek durumu izle
      </button>
    </header>
    <div className="crest-signal-guide-preview" data-source={follow?"live":"example"}>
      <div className="crest-signal-guide-mode">
        <AstralSignalMark mode={mode}/>
        {/* The live cockpit already announces its status. Never announce a second copy here. */}
        <strong>{status.label}</strong>
        <span className="crest-signal-guide-source">{follow?"Ana ekran":"Örnek"}</span>
      </div>
      <p>{status.description}</p>
      <p className="crest-signal-guide-boundary">{follow
        ?"Bu görünüm mevcut durumu yalnızca gösterir; cihaz veya sohbet başlatmaz."
        :"Bu bir görsel örnektir. Cihazın veya sohbetin gerçek durumu değişmez."}</p>
    </div>
    {!follow&&<div className="crest-signal-guide-controls">
      <label className="crest-workshop-sample">Örnek durum
        <select value={example} onChange={event=>{
          const mode=appearanceSignalModes.find(value=>value===event.currentTarget.value);
          if(mode){setStepNotice("");onExample(mode);}
        }}>
          {appearanceSignalGroups.map(group=><optgroup key={group.id} label={group.label}>
            {group.modes.map(mode=><option key={mode} value={mode}>{astralSignals[mode].label}</option>)}
          </optgroup>)}
        </select>
      </label>
      <div role="group" aria-label="Örnekler arasında gezin" className="crest-signal-step">
        <button type="button" className="astral-pill" aria-disabled={!previous}
          onClick={()=>step(previous)}>Önceki işaret</button>
        <button type="button" className="astral-pill" aria-disabled={!next}
          onClick={()=>step(next)}>Sonraki işaret</button>
      </div>
      <div className="crest-signal-guide-announcement" role="status">{stepNotice}</div>
    </div>}
    {children}
    {!follow&&<div className="crest-signal-guide-controls">
      <div className="crest-signal-inspection">
        <button type="button" className="astral-pill" aria-pressed={reviewed}
          aria-label={status.label+" örneği incelendi"} onClick={()=>onMark(example)}>İncelendi</button>
        <strong aria-live="polite" aria-atomic="true">{marked.size} / {appearanceSignalModes.length} örnek işaretlendi</strong>
      </div>
      <details className="crest-signal-coverage">
        <summary>İnceleme dökümü</summary>
        <p>Bu seçimler bu taslağı okumana yardımcı olur. Bir onay veya cihaz testi değildir ve görünümü uygulamak için zorunlu değildir. Sistem renkleri ve hareket ayarları farklıysa işaretler ayrı tutulur.</p>
        <ul>{appearanceSignalGroupSummary(marked).map(group=><li key={group.label}>
          <div><strong>{group.label}</strong><span>{group.count} / {group.total}</span></div>
          {group.remaining.length>0&&<p>Kalan: {group.remaining.join(", ")}.</p>}
        </li>)}</ul>
      </details>
    </div>}
  </section>;
}
