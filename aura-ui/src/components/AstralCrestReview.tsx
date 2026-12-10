import { useId } from "react";
import SovereignEmblem from "./SovereignEmblem";
import AstralSignalMark from "./AstralSignalMark";
import AstralWorkshopSample from "./AstralWorkshopSample";
import { astralSignals, type AstralSignalMode } from "./astralSignals";
import { crestShapes, crestShapeLabel, type CrestShape } from "./astralCrestDesign";
import { astralAppearanceName, type AstralAppearanceId } from "./astralAppearance";
import { readSurfaceGallery as readCrestGallery } from "./astralSurfaceReading";
import "./astral-crest-review.css";

type View={shape:CrestShape;appearance:AstralAppearanceId};
export type CrestComparison = { sample:AstralSignalMode; compact:boolean };
export const INITIAL_CREST_COMPARISON: CrestComparison = { sample:"idle", compact:false };

export default function AstralCrestReview({applied,draft,onShape,comparison,onComparison}:{
  applied:View; draft:View; onShape:(shape:CrestShape)=>void;
  comparison:CrestComparison; onComparison:(comparison:CrestComparison)=>void;
}) {
  const id=useId();
  const { sample, compact }=comparison;
  return <section className="crest-design-review" aria-labelledby={id+"-heading"}>
    <h3 id={id+"-heading"}>Biçimleri karşılaştır</h3>
    <p>Kullanılan amblemi seçiminle karşılaştır. Örnek durum, mikrofonu veya AURA’yı değiştirmez.</p>
    <fieldset className="crest-profile-list">
      <legend>Amblem biçimi</legend>
      {crestShapes.map(option=><label key={option.id} className="crest-profile-option" data-chosen={draft.shape===option.id}>
        <input type="radio" name={id+"-shape"} value={option.id} checked={draft.shape===option.id}
          aria-labelledby={id+option.id+"-label"}
          aria-describedby={id+option.id+"-description"+(applied.shape===option.id ? " "+id+option.id+"-applied" : "")}
          onChange={()=>onShape(option.id)}/>
        <span><strong id={id+option.id+"-label"}>{option.label}</strong><small id={id+option.id+"-description"}>{option.description}</small></span>
        {applied.shape===option.id && <span className="crest-profile-applied">
          <span aria-hidden="true">Etkin</span>
          <span hidden id={id+option.id+"-applied"}>Şu anda kullanılan biçim.</span>
        </span>}
      </label>)}
    </fieldset>
    <div className="crest-review-controls">
      <AstralWorkshopSample value={sample} onChange={sample=>onComparison({...comparison,sample})} />
      <button type="button" className="astral-pill" aria-pressed={compact} onClick={()=>onComparison({ ...comparison, compact:!compact })}>Küçük önizleme</button>
    </div>
    <p id={id+"-reading"} className="crest-activation-description">Örnekleri yukarı ve aşağı oklarla inceleyebilirsin. Tab ayar düğmelerine geçer.</p>
    <div className="crest-review-pair" data-compact={compact} tabIndex={0} role="region"
      aria-label="Biçim örnekleri" aria-describedby={id+"-reading"}
      onFocus={event=>{
        if(event.currentTarget.matches(":focus-visible")) readCrestGallery(event.currentTarget,"entering");
      }}
      onKeyDown={event=>{
        if(event.target!==event.currentTarget||event.nativeEvent.isComposing
          ||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
        if(readCrestGallery(event.currentTarget,event.key))event.preventDefault();
      }}>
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
