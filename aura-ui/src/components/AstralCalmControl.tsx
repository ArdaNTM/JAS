import { useId } from "react";
import { astralCalmSession } from "./astralCalmSession";
import { astralMotionName, type AstralMotionId } from "./astralMotion";

/** An immediate override, separate from the workshop's staged appearance. */
export default function AstralCalmControl({ fixed, systemReduced, selectedMotion }: {
  fixed: boolean;
  systemReduced: boolean;
  selectedMotion: AstralMotionId;
}) {
  const hint = useId();
  const reasons = [
    ...(systemReduced ? ["Sistem ayarı hareketi azaltıyor."] : []),
    ...(fixed ? ["Bu sekmede hareket sabitlendi."] : []),
  ];
  const chosen = astralMotionName(selectedMotion);
  return <>
    <button type="button" className="astral-pill" aria-pressed={fixed} aria-describedby={hint}
      onClick={() => astralCalmSession.update(fixed ? "reset" : "always")}>
      Amblemi ve halkaları sabitle
    </button>
    <p id={hint} className="crest-motion-hint" role="status" aria-atomic="true">
      {reasons.length ? <>{reasons.join(" ")} <span>Uygulanan hareket seçimi: {chosen}.</span></>
        : <>Uygulanan hareket: {chosen}.</>}
    </p>
  </>;
}
