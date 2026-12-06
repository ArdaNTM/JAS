import { useState } from "react";
import { inspectPrimitivePair } from "../spatial/primitivePairInspection";
import { primitivePartId, type PlanHistory } from "../spatial/localPrimitivePlan";

const mm = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });

export function PrimitivePairReport({ value }: { value: NonNullable<ReturnType<typeof inspectPrimitivePair>> }) {
  return <section aria-label="Parçaların sınır kutusu sonucu">
    <p>{value.relation.kind === "separate" ? "Sınır kutuları ayrı."
      : value.relation.kind === "within-tolerance" ? "Sınır kutuları tolerans içinde bitişik."
      : "Sınır kutuları örtüşüyor."}</p>
    <ul>{value.axes.map(({ axis, kind, mm: distance }) => <li key={axis}>{axis}: {kind === "gap"
      ? `${mm.format(distance)} mm izdüşüm açıklığı` : kind === "overlap"
      ? `${mm.format(distance)} mm izdüşüm örtüşmesi` : "tolerans içinde bitişik"}</li>)}</ul>
    <p>Kutular arası en kısa mesafe: {mm.format(value.relation.boxDistance)} mm.</p>
  </section>;
}

export default function PrimitivePairInspection({ history }: { history: PlanHistory }) {
  const [picked, setPicked] = useState<{ history: PlanHistory; first: string; second: string } | null>(null);
  const [report, setReport] = useState<{
    picked: NonNullable<typeof picked>; data: NonNullable<ReturnType<typeof inspectPrimitivePair>>;
  } | null>(null);
  const parts = history.current;
  const current = picked?.history === history ? picked : null;
  const first = current?.first ?? "", second = current?.second ?? "";
  const result = current && report?.picked === current ? report.data : null;
  const change = (a: string, b: string) => { setPicked({ history, first: a, second: b }); setReport(null); };

  if (!parts) return null;
  return <details className="space-y-2 rounded border border-cyan-900 p-2"
    onToggle={event => { if (!event.currentTarget.open) { setPicked(null); setReport(null); } }}>
    <summary className="cursor-pointer">İki parçanın açıklığını incele</summary>
    <p>Yalnız uygulanan model ölçülür. Sonuç ağların eksenlere hizalı sınır kutularındandır;
      gerçek yüzey temasını, üretim toleransını veya fiziksel uyumu doğrulamaz. Eksen toleransı: 0,001 mm.</p>
    {([["Birinci parça", first, second], ["İkinci parça", second, first]] as const).map(([label, selected, other], axis) =>
      <label key={label} className="block">{label}
        <select className="ml-2 max-w-full" value={selected} onChange={event => {
          const value = event.currentTarget.value;
          if (axis === 0) change(value, second); else change(first, value);
        }}>
          <option value="">Parça seç</option>
          {parts.map((part, i) => <option key={primitivePartId(i)} value={primitivePartId(i)} disabled={primitivePartId(i) === other}>
            Parça {i + 1}: {part.color} {part.kind}
          </option>)}
        </select>
      </label>)}
    <button type="button" className="astral-pill" disabled={!first || !second || first === second}
      onClick={() => {
        if (!current) return;
        const data = inspectPrimitivePair(parts, first, second);
        setReport(data ? { picked: current, data } : null);
      }}>Sınır kutularını karşılaştır</button>
    {result && <PrimitivePairReport value={result} />}
  </details>;
}
