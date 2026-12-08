import { useId, useState, type Ref } from "react";
import SovereignEmblem from "./SovereignEmblem";
import AstralSignalMark from "./AstralSignalMark";
import { astralSignals } from "./astralSignals";
import {
  astralAppearanceName, astralAppearances, DEFAULT_ASTRAL_APPEARANCE, type AstralAppearanceId,
} from "./astralAppearance";
import "./astral-appearance.css";

const demoModes = ["wake", "listening", "speaking", "offline"] as const;

export default function AstralAppearancePanel({ selected, onApply, onBack, backRef }: {
  selected: AstralAppearanceId;
  onApply: (appearance: AstralAppearanceId) => void;
  onBack: () => void;
  backRef: Ref<HTMLButtonElement>;
}) {
  const identity = useId();
  const [preview, setPreview] = useState(selected);
  return <section className="crest-appearance" aria-labelledby={identity + "-heading"}>
    <header className="crest-appearance-heading">
      <h2 id={identity + "-heading"}>Amblem görünümü</h2>
      <button ref={backRef} type="button" className="astral-pill" onClick={onBack}>Kısayollara dön</button>
    </header>
    <p className="crest-appearance-help">Seçimini burada önizle. Uyguladığında yalnız bu sekmedeki amblemin görünümü değişir.</p>
    <fieldset className="crest-profile-list">
      <legend>Yüzey ve kontrast</legend>
      {astralAppearances.map(appearance => (
        <label key={appearance.id} className="crest-profile-option" data-chosen={preview === appearance.id}>
          <input type="radio" name={identity + "-profile"} value={appearance.id}
            checked={preview === appearance.id} onChange={() => setPreview(appearance.id)}
            aria-labelledby={identity + "-" + appearance.id + "-label"}
            aria-describedby={identity + "-" + appearance.id} />
          <span>
            <strong id={identity + "-" + appearance.id + "-label"}>{appearance.label}</strong>
            <small id={identity + "-" + appearance.id}>{appearance.description}</small>
          </span>
          {selected === appearance.id && <span className="crest-profile-applied" aria-label="Uygulanan görünüm">Etkin</span>}
        </label>
      ))}
    </fieldset>
    <figure data-appearance={preview} className="crest-preview">
      <div className="crest-preview-plate" data-presence="idle">
        <SovereignEmblem />
      </div>
      <figcaption className="crest-preview-description">
        <strong>Önizleme: {astralAppearanceName(preview)}</strong>
        <span>Örnek işaretler, canlı mikrofon durumu değil.</span>
        <ul className="crest-preview-signals" aria-label="Örnek amblem işaretleri">
          {demoModes.map(mode => <li key={mode} data-presence={mode} className="crest-preview-signal">
            <AstralSignalMark mode={mode} />
            <span>{astralSignals[mode].label}</span>
          </li>)}
        </ul>
      </figcaption>
    </figure>
    <div className="crest-profile-actions">
      <button type="button" className="astral-pill" aria-disabled={preview === DEFAULT_ASTRAL_APPEARANCE}
        onClick={() => setPreview(DEFAULT_ASTRAL_APPEARANCE)}>Varsayılanı seç</button>
      <button type="button" className="astral-pill crest-profile-apply" aria-disabled={preview === selected}
        onClick={() => { if (preview !== selected) onApply(preview); }}>Görünümü uygula</button>
    </div>
  </section>;
}
