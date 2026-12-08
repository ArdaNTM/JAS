import { useId, useState } from "react";
import SovereignEmblem from "./SovereignEmblem";
import AstralSignalMark from "./AstralSignalMark";
import { astralSignals, type AstralSignalMode } from "./astralSignals";
import { crestShapes, crestShapeLabel, type CrestShape } from "./astralCrestDesign";
import { astralAppearanceName, type AstralAppearanceId } from "./astralAppearance";
import "./astral-crest-review.css";

type View={shape:CrestShape;appearance:AstralAppearanceId};
export default function AstralCrestReview({applied,draft,onShape}:{
  applied:View; draft:View; onShape:(shape:CrestShape)=>void;
}) {
  const id=useId();
  const [sample,setSample]=useState<AstralSignalMode>("idle");
  const [compact,setCompact]=useState(false);
  return <section className="crest-design-review" aria-labelledby={id+"-heading"}>
    <h3 id={id+"-heading"}>Biçimleri karşılaştır</h3>
    <p>Solda kullanılan amblem, sağda seçimin. Örnek durum, mikrofonu veya AURA’yı değiştirmez.</p>
    <fieldset className="crest-profile-list">
      <legend>Amblem biçimi</legend>
      {crestShapes.map(option=><label key={option.id} className="crest-profile-option" data-chosen={draft.shape===option.id}>
        <input type="radio" name={id+"-shape"} value={option.id} checked={draft.shape===option.id}
          aria-labelledby={id+option.id+"-label"} aria-describedby={id+option.id+"-description"} onChange={()=>onShape(option.id)}/>
        <span><strong id={id+option.id+"-label"}>{option.label}</strong><small id={id+option.id+"-description"}>{option.description}</small></span>
        {applied.shape===option.id && <span className="crest-profile-applied">Etkin</span>}
      </label>)}
    </fieldset>
    <div className="crest-review-controls">
      <label>Örnek durum
        <select value={sample} onChange={event=>{
          const mode=Object.keys(astralSignals).find(key=>key===event.currentTarget.value) as AstralSignalMode|undefined;
          if (mode) setSample(mode);
        }}>{Object.entries(astralSignals).map(([key,signal])=><option key={key} value={key}>{signal.label}</option>)}</select>
      </label>
      <button type="button" className="astral-pill" aria-pressed={compact} onClick={()=>setCompact(!compact)}>Küçük önizleme</button>
    </div>
    <div className="crest-review-pair" data-compact={compact}>
      {([{view:applied,kind:"applied",label:"Kullanılan"},{view:draft,kind:"draft",label:"Önizleme"}] as const).map(({view,kind,label})=>
        <figure key={kind} aria-label={label} data-review={kind} data-appearance={view.appearance} data-presence={sample}>
          <div className="crest-review-plate"><SovereignEmblem shape={view.shape} sample={sample}/></div>
          <figcaption>
            <span>{label}</span>
            <strong>{crestShapeLabel(view.shape)} · {astralAppearanceName(view.appearance)}</strong>
            <span className="crest-review-status"><AstralSignalMark mode={sample}/>{astralSignals[sample].label}</span>
          </figcaption>
        </figure>)}
    </div>
    <p role="status">{applied.shape===draft.shape && applied.appearance===draft.appearance
      ? "Görseller aynı. Karşılaştırmak için başka bir biçim veya yüzey seç."
      : "Ana ekran yalnız görünümü uyguladığında değişir."}</p>
  </section>;
}
