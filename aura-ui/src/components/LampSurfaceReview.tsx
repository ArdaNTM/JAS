import { lampFinishLabel } from "./lampDesign";
import type { LampFinishPlan } from "./lampFinishBrief";

export default function LampSurfaceReview({ plan, onApply, onCancel }: {
  plan: LampFinishPlan;
  onApply: (plan: LampFinishPlan) => void;
  onCancel: (plan: LampFinishPlan) => void;
}) {
  return <section className="astral-card" aria-label="Masa lambası yüzey önerisi">
    <p role="status">{lampFinishLabel(plan.intent.finish)} önerildi. {plan.scope.kind === "lamp"
      ? "Açık lambanın rengi ve ölçüleri korunur." : "Yeni lamba varsayılan beyaz renkte. Yüzey seçimi rengi değiştirmez."}</p>
    <button type="button" className="astral-pill" onClick={() => onApply(plan)}>Lamba yüzeyini uygula</button>
    <button type="button" className="astral-pill" onClick={() => onCancel(plan)}>Yüzey önerisinden vazgeç</button>
  </section>;
}
