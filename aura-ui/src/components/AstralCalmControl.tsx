import { useId } from "react";
import { astralCalmSession } from "./astralCalmSession";
import { astralDisplayedMotion, type AstralMotionId } from "./astralMotion";

/** An immediate override, separate from the workshop's staged appearance. */
export default function AstralCalmControl({ fixed, systemReduced, forcedColors, selectedMotion }: {
  fixed: boolean;
  systemReduced: boolean;
  forcedColors: boolean;
  selectedMotion: AstralMotionId;
}) {
  const hint = useId();
  const motion = astralDisplayedMotion(selectedMotion, { systemReduced, fixed, forcedColors });
  return <>
    <button type="button" className="astral-pill" aria-pressed={fixed} aria-describedby={hint}
      onClick={() => astralCalmSession.update(fixed ? "reset" : "always")}>
      Amblemi ve halkaları sabitle
    </button>
    <p id={hint} className="crest-motion-hint" role="status" aria-atomic="true">
      Uygulanan hareket: {motion.label}.{motion.reasons && " " + motion.reasons}
      {motion.differs && <span> Görünüm seçimi: {motion.selection}.</span>}
    </p>
  </>;
}
