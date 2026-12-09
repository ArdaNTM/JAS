import { useId } from "react";
import AstralContrastDial from "./AstralContrastDial";
import AstralWorkshopSample from "./AstralWorkshopSample";
import SovereignEmblem from "./SovereignEmblem";
import { astralAppearanceName, type AstralAppearanceId } from "./astralAppearance";
import type { CrestShape } from "./astralCrestDesign";
import type { AstralSignalMode } from "./astralSignals";
import { readSurfaceGallery } from "./astralSurfaceReading";

export default function AstralSurfaceStudy({ applied, staged, shape, sample, onSample }: {
  applied:AstralAppearanceId;
  staged:AstralAppearanceId;
  shape:CrestShape;
  sample:AstralSignalMode;
  onSample:(sample:AstralSignalMode)=>void;
}) {
  const title = useId();
  const instructions = useId();
  const compares = applied !== staged;
  const surfaces = compares
    ? [{ appearance:applied, kind:"applied" as const }, { appearance:staged, kind:"draft" as const }]
    : [{ appearance:staged, kind:"draft" as const }];

  return <section className="crest-preview" aria-labelledby={title}>
    <div className="crest-preview-description">
      <h3 id={title}>Yüzey önizlemesi</h3>
      <span>{compares
        ? "Yalnız yüzey farklı. İki amblem de aynı biçimi ve örnek durumu kullanır."
        : "Bir yüzey seçtiğinde kullanılan ve seçilen yüzeyleri burada birlikte görebilirsin."}</span>
      <AstralWorkshopSample value={sample} onChange={onSample} />
      <p className="crest-preview-note">Örnek durum AURA’yı veya mikrofonu değiştirmez.</p>
      <p className="crest-preview-note crest-preview-forced">Sistem renkleri etkin. Yüzey renkleri yerine aynı yüksek kontrastlı çizim gösterilir.</p>
    </div>
    {compares && <p id={instructions} className="crest-activation-description">Örnekleri yukarı ve aşağı oklarla inceleyebilirsin. Tab ayar düğmelerine geçer.</p>}
    <div className="crest-surface-studies" data-compares={compares}
      tabIndex={compares ? 0 : undefined} role={compares ? "region" : undefined}
      aria-label={compares ? "Yüzey örnekleri" : undefined} aria-describedby={compares ? instructions : undefined}
      onFocus={event=>{
        if (compares && event.currentTarget.matches(":focus-visible")) readSurfaceGallery(event.currentTarget,"entering");
      }}
      onKeyDown={event=>{
        if (!compares || event.target!==event.currentTarget || event.nativeEvent.isComposing
          || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (readSurfaceGallery(event.currentTarget,event.key)) event.preventDefault();
      }}>
      {surfaces.map(({appearance,kind})=><figure key={kind} className="crest-surface-card" data-surface-study={kind} data-appearance={appearance}>
        <div className="crest-preview-plate" data-presence={sample}>
          <AstralContrastDial shape={shape} mode={sample} study={appearance} />
          <SovereignEmblem shape={shape} sample={sample} />
        </div>
        <figcaption className="crest-surface-caption">
          <span>{kind === "applied" || !compares ? "Kullanılan yüzey" : "Seçilen yüzey"}</span>
          <strong>{astralAppearanceName(appearance)}</strong>
        </figcaption>
      </figure>)}
    </div>
  </section>;
}
