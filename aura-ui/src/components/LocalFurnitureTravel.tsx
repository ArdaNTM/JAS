import { useContext, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { parseFurnitureTravelCoordinate, reviewFurnitureTravel, sampleFurnitureTravel, type FurnitureTravelReview } from "../spatial/furnitureTravel";

const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 3 });
const pct = (n: number) => fmt(n * 100);
const states = { clear: "Açık", contact: "Temas", overlap: "Çakışma" };

export function FurnitureTravelReading({ report, phase, onPhase }: {
  report: FurnitureTravelReview; phase: number; onPhase: (phase: number) => void;
}) {
  const sample = sampleFurnitureTravel(report, phase), begin = sampleFurnitureTravel(report, 0), end = sampleFurnitureTravel(report, 1);
  if (!sample || !begin || !end) return null;
  const trackMin = Math.min(report.path.start, report.path.end, -.7) - .45;
  const trackMax = Math.max(report.path.start, report.path.end, .7) + .45;
  const zMin = Math.min(report.path.z, -.42) - .35, zMax = Math.max(report.path.z, .42) + .35;
  const first = report.impacts[0];
  return <section aria-label="Masa ve sandalye hareket izi">
    <p>Başlangıç: {states[begin.state]}. Bitiş: {states[end.state]}.</p>
    <p>{first ? <>İlk çakışma sınırı: %{pct(first.start)}. {first.chair} ve {first.table.toLocaleLowerCase("tr-TR")}.</>
      : "Bu hatta pozitif hacimli çakışma bulunmadı."}</p>
    {report.merged.length > 0 && <p>Çakışma aralıkları: {report.merged.map(span => "%" + pct(span.start) + "–%" + pct(span.end)).join(", ")}.</p>}
    <svg viewBox={[trackMin, zMin, trackMax - trackMin, zMax - zMin].join(" ")} width="300" height="130"
      role="img" aria-label="Masa ve sandalyenin üstten temsili görünüşü">
      <line x1={report.path.start} x2={report.path.end} y1={report.path.z} y2={report.path.z}
        stroke="currentColor" vectorEffect="non-scaling-stroke" />
      {[...report.table, ...report.chair].map(box => {
        const moving = report.chair.includes(box);
        return <rect key={box.id} x={box.min[0] + (moving ? sample.dx : 0)} y={box.min[2]}
          width={box.max[0] - box.min[0]} height={box.max[2] - box.min[2]} fill={moving ? "#67b7d0" : "#b58b59"}
          fillOpacity={.38} stroke="currentColor" vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
    <label>Hareket izi: %{pct(phase)}
      <input type="range" min={0} max={1000} value={Math.round(phase * 1000)}
        onChange={event => onPhase(event.currentTarget.valueAsNumber / 1000)} />
    </label>
    {first && <button className="astral-pill" type="button" onClick={() => onPhase(first.start)}>İlk temas sınırına git</button>}
    <p role="status">Bu konum: {states[sample.state]}. X: {fmt(sample.x)} model birimi.</p>
    {sample.contacts.length > 0 && <ul aria-label="Bu konumdaki eşleşmeler">{sample.contacts.map(pair =>
      <li key={pair.chair + ":" + pair.table}>{pair.chair} / {pair.table}: {states[pair.state]}</li>)}</ul>}
  </section>;
}

export default function LocalFurnitureTravel({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const open = useRef<HTMLDetailsElement>(null), usable = useRef(false);
  const [values, setValues] = useState({ start: "−1,6", end: "1,6", z: "0,17" });
  const [report, setReport] = useState<FurnitureTravelReview | null>(null);
  const [phase, setPhase] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const stamp = useRef<object>({});
  const [epoch, setEpoch] = useState(stamp.current);
  function invalidate() {
    stamp.current = {};
    setEpoch(stamp.current);
    setReport(null);
    setInvalid(false);
    setPhase(0);
  }
  useLayoutEffect(() => {
    usable.current = visible && !blocked;
    if (!usable.current) invalidate();
    return () => { usable.current = false; };
  }, [visible, blocked]);
  const allowed = () => usable.current && open.current?.open === true && stamp.current === epoch;
  return <details ref={open} onToggle={event => {
    if (!event.currentTarget.open) invalidate();
  }}>
    <summary>Sandalye hareketinde masa açıklığı</summary>
    <p>Sabit masa ve X ekseninde düz giden sandalye maketi. Yalnız bu temsili, eksenlere paralel katılar incelenir.
      Ölçüler model birimidir; fizik, dayanım veya güvenlik hesabı değildir.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (!allowed()) return;
      const start = parseFurnitureTravelCoordinate(values.start), end = parseFurnitureTravelCoordinate(values.end);
      const z = parseFurnitureTravelCoordinate(values.z);
      const next = start === null || end === null || z === null ? null : reviewFurnitureTravel({ start, end, z });
      setReport(next); setInvalid(!next); setPhase(0);
    }}>
      {([["start", "Başlangıç X"], ["end", "Bitiş X"], ["z", "Sabit Z"]] as const).map(([field, label]) =>
        <label key={field}>{label} (model birimi)
          <input type="text" inputMode="decimal" maxLength={8} disabled={blocked} value={values[field]} onChange={event => {
            if (!allowed()) return;
            setValues({ ...values, [field]: event.currentTarget.value });
            invalidate();
          }} />
        </label>)}
      <button className="astral-pill" type="submit" disabled={!visible || blocked}>Hareket hattını incele</button>
    </form>
    {visible && invalid && <p role="status">−2,4 ile 2,4 arasında en çok iki ondalık basamak yaz. Başlangıç ve bitiş en az 0,01 farklı olmalı.</p>}
    {visible && report && <FurnitureTravelReading report={report} phase={phase} onPhase={next => {
      if (allowed()) setPhase(next);
    }} />}
  </details>;
}
