import { useEffect, useId, useLayoutEffect, useState, useSyncExternalStore, type Ref } from "react";
import AstralMotionDemo from "./AstralMotionDemo";
import { astralCalmSession } from "./astralCalmSession";
import AstralCalmControl from "./AstralCalmControl";
import AstralCrestReview, { INITIAL_CREST_COMPARISON, type CrestComparison } from "./AstralCrestReview";
import { DEFAULT_CREST_SHAPE, type CrestShape } from "./astralCrestDesign";
import { astralDisplayedMotion, astralMotionOptions, DEFAULT_ASTRAL_MOTION, resolveAstralMotion, type AstralMotionId } from "./astralMotion";
import AstralSurfaceStudy from "./AstralSurfaceStudy";
import AstralAppearanceReviewBoundary from "./AstralAppearanceReviewBoundary";
import type { AstralReviewLayout } from "./astralAppearanceReviewState";
import { appearanceReviewIdentity,appearanceSignalMarks,toggleAppearanceSignalMark,type AppearanceSignalInspection } from "./astralAppearanceSignalGuideState";
import type { AstralSignalMode } from "./astralSignals";
import {
  astralAppearances, DEFAULT_ASTRAL_APPEARANCE, type AstralAppearanceId,
} from "./astralAppearance";
import "./astral-appearance.css";

type WorkshopSection = "surface" | "motion" | "shape" | "review";
export type AstralUnappliedAppearance = {
  appearance: AstralAppearanceId; motion: AstralMotionId; shape: CrestShape; section: WorkshopSection;
};
const useClientLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

export default function AstralAppearancePanel({ selected, shape, motion, systemReduced, forcedColors, sessionFixed, liveMode, onApply, onBack, backRef, resumedDraft, onDraft }: {
  selected: AstralAppearanceId;
  motion: AstralMotionId;
  shape: CrestShape;
  systemReduced: boolean;
  forcedColors: boolean;
  sessionFixed: boolean;
  liveMode: AstralSignalMode;
  onApply: (appearance: AstralAppearanceId, motion: AstralMotionId, shape: CrestShape) => void;
  onBack: () => void;
  backRef: Ref<HTMLButtonElement>;
  resumedDraft: AstralUnappliedAppearance | null;
  onDraft: (draft: AstralUnappliedAppearance | null) => void;
}) {
  const identity = useId();
  const calmSetting = useSyncExternalStore(astralCalmSession.subscribe, astralCalmSession.snapshot, () => "system" as const);
  const [preview, setPreview] = useState(resumedDraft?.appearance ?? selected);
  const [motionPreview, setMotionPreview] = useState(resumedDraft?.motion ?? motion);
  const [shapePreview, setShapePreview] = useState(resumedDraft?.shape ?? shape);
  // Comparison belongs to this open workshop, not to the current subsection
  // or to applied appearance. Suspending does not save motion samples or review marks.
  const [comparison, setComparison] = useState<CrestComparison>(INITIAL_CREST_COMPARISON);
  const [section, setSection] = useState<WorkshopSection>(resumedDraft?.section ?? "surface");
  const [followLive, setFollowLive] = useState(false);
  const [reviewLayout,setReviewLayout]=useState<AstralReviewLayout>("pair");
  const [inspection,setInspection]=useState<AppearanceSignalInspection>(new Map());
  const appliedReview={appearance:selected,shape,motion};
  const draftReview={appearance:preview,shape:shapePreview,motion:motionPreview};
  const policy={systemReduced,forcedColors,fixed:calmSetting === "always"};
  const reviewIdentity=appearanceReviewIdentity(appliedReview,draftReview,policy);
  // Never reuse marks for a reverted or revisited draft. Clear on real edits,
  // but preserve the same review when navigating between workshop sections.
  function changeReview<T>(setter:(value:T)=>void, value:T,current:T) {
    if(value!==current)setInspection(new Map());
    setter(value);
  }
  const effective = resolveAstralMotion(motionPreview, systemReduced, sessionFixed);
  const fixed = calmSetting === "always";
  const displayed = astralDisplayedMotion(motion, { systemReduced, forcedColors, fixed });
  const changed = selected !== preview || motion !== motionPreview || shape !== shapePreview;
  useClientLayoutEffect(() => {
    onDraft(changed ? {appearance:preview, motion:motionPreview, shape:shapePreview, section} : null);
  }, [changed, preview, motionPreview, shapePreview, section, onDraft]);
  const isDefault = preview === DEFAULT_ASTRAL_APPEARANCE && motionPreview === DEFAULT_ASTRAL_MOTION && shapePreview === DEFAULT_CREST_SHAPE;
  return <section className="crest-appearance" aria-labelledby={identity + "-heading"}>
    <header className="crest-appearance-heading">
      <h2 id={identity + "-heading"}>Amblem görünümü</h2>
      <button ref={backRef} type="button" className="astral-pill" onClick={onBack}>Kısayollara dön</button>
    </header>
    <p className="crest-appearance-help">Seçimini burada önizle. Görünümü uyguladığında yalnız bu sekmedeki amblem ve halkalar değişir.</p>
    <div className="crest-appearance-sections" role="group" aria-label="Önizleme seçimi">
      <button type="button" className="astral-pill" aria-pressed={section === "surface"} onClick={() => setSection("surface")}>Yüzey</button>
      <button type="button" className="astral-pill" aria-pressed={section === "shape"} onClick={() => setSection("shape")}>Biçim</button>
      <button type="button" className="astral-pill" aria-pressed={section === "motion"} onClick={() => setSection("motion")}>Hareket</button>
      <button type="button" className="astral-pill" aria-pressed={section === "review"} onClick={() => setSection("review")}>Son kontrol</button>
    </div>
    {section === "review" ? <AstralAppearanceReviewBoundary applied={appliedReview}
      draft={draftReview}
      policy={policy} liveMode={liveMode} follow={followLive} example={comparison.sample}
      layout={reviewLayout} onLayout={setReviewLayout}
      onFollow={setFollowLive} onExample={sample=>setComparison(previous=>({...previous,sample}))}
      marked={appearanceSignalMarks(inspection,reviewIdentity)}
      onMark={mode=>setInspection(previous=>toggleAppearanceSignalMark(previous,reviewIdentity,mode))} /> : section === "surface" ? <>
    <fieldset className="crest-profile-list">
      <legend>Yüzey ve kontrast</legend>
      {astralAppearances.map(appearance => (
        <label key={appearance.id} className="crest-profile-option" data-chosen={preview === appearance.id}>
          <input type="radio" name={identity + "-profile"} value={appearance.id}
            checked={preview === appearance.id} onChange={() => changeReview(setPreview,appearance.id,preview)}
            aria-labelledby={identity + "-" + appearance.id + "-label"}
            aria-describedby={identity + "-" + appearance.id +
              (selected === appearance.id ? " " + identity + "-" + appearance.id + "-applied" : "")} />
          <span>
            <strong id={identity + "-" + appearance.id + "-label"}>{appearance.label}</strong>
            <small id={identity + "-" + appearance.id}>{appearance.description}</small>
          </span>
          {selected === appearance.id && <span className="crest-profile-applied">
            <span aria-hidden="true">Etkin</span>
            <span hidden id={identity + "-" + appearance.id + "-applied"}>Şu anda kullanılan yüzey.</span>
          </span>}
        </label>
      ))}
    </fieldset>
    <AstralSurfaceStudy applied={selected} staged={preview} shape={shapePreview} sample={comparison.sample}
      onSample={sample=>setComparison(previous=>({...previous,sample}))} />
    </> : section === "shape" ? <AstralCrestReview applied={{shape,appearance:selected}} draft={{shape:shapePreview,appearance:preview}} onShape={value=>changeReview(setShapePreview,value,shapePreview)} comparison={comparison} onComparison={setComparison} /> : <>
      <p className="crest-appearance-help crest-motion-current" id={identity + "-motion-current"}>
        Gerçek amblem: {displayed.label}.{displayed.reasons && " " + displayed.reasons}
      </p>
      <fieldset className="crest-profile-list" aria-describedby={identity + "-motion-current"}>
        <legend>Hareket biçimi</legend>
        {astralMotionOptions.map(option => (
          <label key={option.id} className="crest-profile-option" data-chosen={motionPreview === option.id}>
            <input type="radio" name={identity + "-motion"} value={option.id}
              checked={motionPreview === option.id} onChange={() => changeReview(setMotionPreview,option.id,motionPreview)}
              aria-labelledby={identity + "-" + option.id + "-label"}
              aria-describedby={identity + "-" + option.id + (displayed.id === option.id || motion === option.id ? " " + identity + "-" + option.id + "-state" : "")} />
            <span>
              <strong id={identity + "-" + option.id + "-label"}>{option.label}</strong>
              <small id={identity + "-" + option.id}>{option.description}</small>
            </span>
            {displayed.id === option.id && <span className="crest-profile-applied" id={identity + "-" + option.id + "-state"}>Etkin</span>}
            {displayed.differs && motion === option.id && <span className="crest-profile-applied" id={identity + "-" + option.id + "-state"}>Seçim</span>}
          </label>
        ))}
      </fieldset>
      {(systemReduced || sessionFixed) && <p className="crest-appearance-help">
        {systemReduced ? "Sistem hareketi azaltıyor." : "Bu sekmede hareket sabitlendi."} Örneği adım adım inceleyebilirsin.
      </p>}
      <AstralMotionDemo profile={effective} appearance={preview} shape={shapePreview} blockAutoplay={systemReduced || sessionFixed} />
      <details className="crest-session-motion">
      <summary>Bu sekmenin hareket ayarı</summary>
      <p>Bu ayar hemen etkili olur ama sayfa yenilenince sıfırlanır. Taslak görünümünü, mikrofonu, sesi veya 3B kontrollerini değiştirmez.</p>
      <AstralCalmControl fixed={fixed} systemReduced={systemReduced} forcedColors={forcedColors} selectedMotion={motion} />
      </details>
    </>}
    <div className="crest-profile-actions">
      <button type="button" className="astral-pill" aria-disabled={isDefault}
        onClick={() => { if(!isDefault)setInspection(new Map()); setPreview(DEFAULT_ASTRAL_APPEARANCE); setMotionPreview(DEFAULT_ASTRAL_MOTION); setShapePreview(DEFAULT_CREST_SHAPE); }}>Varsayılanı seç</button>
      <button type="button" className="astral-pill crest-profile-apply" aria-disabled={!changed}
        onClick={() => { if (changed) {setInspection(new Map());onApply(preview, motionPreview, shapePreview);} }}>Görünümü uygula</button>
    </div>
  </section>;
}
