import { useId, useState, useSyncExternalStore, type Ref } from "react";
import AstralMotionDemo from "./AstralMotionDemo";
import { astralCalmSession } from "./astralCalmSession";
import AstralCrestReview from "./AstralCrestReview";
import { DEFAULT_CREST_SHAPE, type CrestShape } from "./astralCrestDesign";
import { astralMotionOptions, DEFAULT_ASTRAL_MOTION, resolveAstralMotion, type AstralMotionId } from "./astralMotion";
import SovereignEmblem from "./SovereignEmblem";
import AstralSignalMark from "./AstralSignalMark";
import { astralSignals } from "./astralSignals";
import {
  astralAppearanceName, astralAppearances, DEFAULT_ASTRAL_APPEARANCE, type AstralAppearanceId,
} from "./astralAppearance";
import "./astral-appearance.css";

const demoModes = ["wake", "listening", "speaking", "offline"] as const;

export default function AstralAppearancePanel({ selected, shape, motion, systemReduced, sessionFixed, onApply, onBack, backRef }: {
  selected: AstralAppearanceId;
  motion: AstralMotionId;
  shape: CrestShape;
  systemReduced: boolean;
  sessionFixed: boolean;
  onApply: (appearance: AstralAppearanceId, motion: AstralMotionId, shape: CrestShape) => void;
  onBack: () => void;
  backRef: Ref<HTMLButtonElement>;
}) {
  const identity = useId();
  const calmSetting = useSyncExternalStore(astralCalmSession.subscribe, astralCalmSession.snapshot, () => "system" as const);
  const [preview, setPreview] = useState(selected);
  const [motionPreview, setMotionPreview] = useState(motion);
  const [shapePreview, setShapePreview] = useState(shape);
  const [section, setSection] = useState<"surface" | "motion" | "shape">("surface");
  const effective = resolveAstralMotion(motionPreview, systemReduced, sessionFixed);
  const changed = selected !== preview || motion !== motionPreview || shape !== shapePreview;
  const isDefault = preview === DEFAULT_ASTRAL_APPEARANCE && motionPreview === DEFAULT_ASTRAL_MOTION && shapePreview === DEFAULT_CREST_SHAPE;
  return <section className="crest-appearance" aria-labelledby={identity + "-heading"}>
    <header className="crest-appearance-heading">
      <h2 id={identity + "-heading"}>Amblem görünümü</h2>
      <button ref={backRef} type="button" className="astral-pill" onClick={onBack}>Kısayollara dön</button>
    </header>
    <p className="crest-appearance-help">Seçimini burada önizle. Uyguladığında yalnız bu sekmedeki amblem ve halkalar değişir.</p>
    <div className="crest-appearance-sections" role="group" aria-label="Önizleme seçimi">
      <button type="button" className="astral-pill" aria-pressed={section === "surface"} onClick={() => setSection("surface")}>Yüzey</button>
      <button type="button" className="astral-pill" aria-pressed={section === "shape"} onClick={() => setSection("shape")}>Biçim</button>
      <button type="button" className="astral-pill" aria-pressed={section === "motion"} onClick={() => setSection("motion")}>Hareket</button>
    </div>
    {section === "surface" ? <>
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
        <SovereignEmblem shape={shapePreview} sample="idle" />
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
    </> : section === "shape" ? <AstralCrestReview applied={{shape,appearance:selected}} draft={{shape:shapePreview,appearance:preview}} onShape={setShapePreview}/> : <>
      <fieldset className="crest-profile-list">
        <legend>Hareket biçimi</legend>
        {astralMotionOptions.map(option => (
          <label key={option.id} className="crest-profile-option" data-chosen={motionPreview === option.id}>
            <input type="radio" name={identity + "-motion"} value={option.id}
              checked={motionPreview === option.id} onChange={() => setMotionPreview(option.id)}
              aria-labelledby={identity + "-" + option.id + "-label"}
              aria-describedby={identity + "-" + option.id} />
            <span>
              <strong id={identity + "-" + option.id + "-label"}>{option.label}</strong>
              <small id={identity + "-" + option.id}>{option.description}</small>
            </span>
            {motion === option.id && <span className="crest-profile-applied" aria-label="Uygulanan hareket">Etkin</span>}
          </label>
        ))}
      </fieldset>
      {(systemReduced || sessionFixed) && <p className="crest-appearance-help">
        {systemReduced ? "Sistem hareketi azaltıyor." : "Bu sekmede hareket sabitlendi."} Örneği adım adım inceleyebilirsin.
      </p>}
      <AstralMotionDemo profile={effective} appearance={preview} shape={shapePreview} blockAutoplay={systemReduced || sessionFixed} />
      <details className="crest-session-motion">
      <summary>Bu sekmenin hareket ayarı</summary>
      <p>Sistemde azaltılmış hareket açıksa amblem ve halkalar sabit kalır. Amblem kısayollarından bu sekme için hareketi her zaman kapatabilirsin. Bu ayar mikrofonu, sesi veya 3B kontrolleri değiştirmez.</p>
      <p role="status">{sessionFixed || systemReduced ? "Sabit halkalar etkin"
        : calmSetting === "enabled" ? "Açık · Sistem önerisi bekleniyor"
        : calmSetting === "paused" ? "Duraklatıldı · Sistem görünümü"
        : "Kapalı · Sistem görünümü"}</p>
      <div className="aura-astral-calm-actions">
        <button type="button" className="astral-pill"
          onClick={() => astralCalmSession.update(calmSetting === "always" ? "reset" : calmSetting === "enabled" ? "pause" : "enable")}>
          {calmSetting === "always" ? "Oturum sabitlemesini kaldır" : calmSetting === "enabled" ? "Duraklat" : "Sistem önerisini izle"}
        </button>
        {calmSetting !== "system" && <button type="button" className="astral-pill"
          onClick={() => astralCalmSession.update("reset")}>Sıfırla</button>}
      </div>
      </details>
    </>}
    <div className="crest-profile-actions">
      <button type="button" className="astral-pill" aria-disabled={isDefault}
        onClick={() => { setPreview(DEFAULT_ASTRAL_APPEARANCE); setMotionPreview(DEFAULT_ASTRAL_MOTION); setShapePreview(DEFAULT_CREST_SHAPE); }}>Varsayılanı seç</button>
      <button type="button" className="astral-pill crest-profile-apply" aria-disabled={!changed}
        onClick={() => { if (changed) onApply(preview, motionPreview, shapePreview); }}>Görünümü uygula</button>
    </div>
  </section>;
}
