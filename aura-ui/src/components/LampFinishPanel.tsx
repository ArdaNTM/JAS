import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { compareLampFinishes, LAMP_FINISH_VIEW } from "./lampFinishComparison";
import { lampFinishLabel, type LampDesign, type LampFinish, type LampSceneState } from "./lampDesign";

const useFinishCommit = import.meta.env.SSR ? useEffect : useLayoutEffect;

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

export default function LampFinishPanel({ design, onApply }: {
  design: LampSceneState; onApply?: (expected: LampDesign, finish: LampFinish) => void;
}) {
  type Review = Readonly<{ baseline: LampDesign; finish: LampFinish }>;
  const [open, setOpen] = useState(false);
  const expanded = useRef(false);
  const scope = useRef<LampDesign | null>(null);
  const review = useRef<Review | null>(null);
  const [choice, setChoice] = useState<Review | null>(null);
  useFinishCommit(() => {
    scope.current = onApply ? design.design : null;
    return () => { scope.current = null; review.current = null; };
  }, [design, Boolean(onApply)]);
  const clear = () => { review.current = null; setChoice(null); };
  const presented = choice?.baseline === design.design && review.current === choice ? choice : null;
  return <details onToggle={event => {
    const next = event.currentTarget.open;
    expanded.current = next;
    if (!next) clear();
    setOpen(next);
  }}>
    <summary>Masa lambası: mat ve metalik yüzey</summary>
    {open && <>
      <FinishFrames design={design} />
      <p>Geçerli yüzey: {design.design.finish ? lampFinishLabel(design.design.finish) : "Özgün yüzey"}.</p>
      {(["matte", "metal"] as const).map(finish => <button key={finish} type="button" className="astral-pill"
        disabled={!onApply || design.design.finish === finish} onClick={() => {
          if (!expanded.current || scope.current !== design.design || finish === design.design.finish) return;
          const next = { baseline: design.design, finish };
          review.current = next;
          setChoice(next);
        }}>{lampFinishLabel(finish)} seç</button>)}
      {presented && <>
        <p role="status">{lampFinishLabel(presented.finish)} seçildi. Uygulamadan tasarım değişmez.</p>
        <button type="button" className="astral-pill" disabled={!onApply} onClick={() => {
          if (!expanded.current || review.current !== presented || scope.current !== presented.baseline || !onApply) return;
          clear();
          onApply(presented.baseline, presented.finish);
        }}>Yüzeyi uygula</button>
        <button type="button" className="astral-pill" onClick={clear}>Vazgeç</button>
      </>}
    </>}
  </details>;
}
