import { useMemo, useState } from "react";
import { compareLampFinishes, LAMP_FINISH_VIEW } from "./lampFinishComparison";
import type { LampSceneState } from "./lampDesign";

export function FinishFrames({ design }: { design: LampSceneState }) {
  const frames = useMemo(() => compareLampFinishes(design), [design]);
  return <section aria-label="Sabit kamerada yüzey karşılaştırması">
    <p>Renk, geometri, kamera ve ışık aynı. Yalnız dış yüzeyin pürüzlülüğü ve metalikliği değişir. Bu yaklaşık önizleme tasarımı değiştirmez.</p>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: ".4rem" }}>
      {frames.map(frame => {
        const label = frame.finish === "matte" ? "Mat yüzey" : "Metalik yüzey";
        return <figure key={frame.finish} style={{ margin: 0 }}>
          <svg viewBox={`0 0 ${LAMP_FINISH_VIEW.width} ${LAMP_FINISH_VIEW.height}`} width="100%" role="img" aria-label={label}>
            {frame.polygons.map((poly, index) => <polygon key={index} points={poly.points} fill={poly.color} />)}
          </svg>
          <figcaption>{label}</figcaption>
        </figure>;
      })}
    </div>
  </section>;
}

export default function LampFinishPanel({ design }: { design: LampSceneState }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Masa lambası: mat ve metalik yüzey</summary>
    {open && <FinishFrames design={design} />}
  </details>;
}
