import { useContext, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { HINGE_MAX_DEGREES, hingeAngleAt, reviewHingeMotion, type HingeMotionPlan } from "../spatial/hingeMotionPlan";

const labelNumber = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });

function HingeReading({ plan, ms, update }: { plan: HingeMotionPlan; ms: number; update: (ms: number) => void }) {
  const angle = hingeAngleAt(plan, ms);
  if (angle === null) return null;
  return <section aria-label="Menteşe hareketi önizlemesi">
    <svg viewBox="-20 -12 156 128" width="264" height="180" role="img" aria-label="Menteşeli kapağın yandan çizimi">
      <rect x={-2} y={105} width={116} height={8} fill="#835632" />
      <line x1={0} y1={99} x2={104} y2={99} stroke="#c19365" strokeWidth={5} transform={"rotate(" + -angle + " 0 99)"} />
      <circle cx={0} cy={99} r={3} fill="#b7c8d1" />
    </svg>
    <p>Anahtar kareler: kapalı, {plan.keyframes[1].degrees}°, kapalı. Süre: {labelNumber(plan.durationMs / 1000)} saniye.</p>
    <label>Hareket konumu: {labelNumber(ms / 1000)} saniye, {labelNumber(angle)}°
      <input type="range" min={0} max={plan.durationMs} step={25} value={ms}
        onChange={event => update(event.currentTarget.valueAsNumber)} />
    </label>
    <button className="astral-pill" type="button" onClick={() => update(plan.keyframes[1].ms)}>En açık kareye git</button>
  </section>;
}

export default function LocalHingedBoxMotion({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const panel = useRef<HTMLDetailsElement>(null);
  const usable = useRef(false);
  const generation = useRef(0);
  const exporting = useRef<number | null>(null);
  const reviewed = useRef<HingeMotionPlan | null>(null);
  const [values, setValues] = useState({ angle: "45", seconds: "2" });
  const [plan, setPlan] = useState<HingeMotionPlan | null>(null);
  const [ms, setMs] = useState(0);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  function invalidate() {
    generation.current++;
    exporting.current = null;
    reviewed.current = null;
    setPlan(null); setMs(0); setBusy(false); setStatus("");
  }
  useLayoutEffect(() => {
    usable.current = visible && !blocked;
    if (!usable.current) invalidate();
    return () => { usable.current = false; generation.current++; exporting.current = null; };
  }, [visible, blocked]);
  const active = () => usable.current && panel.current?.open === true;

  async function save() {
    if (!active() || !plan || reviewed.current !== plan || exporting.current !== null) return;
    const token = ++generation.current;
    exporting.current = token;
    const current = () => active() && generation.current === token;
    setBusy(true); setStatus("");
    try {
      const { exportHingedBoxMotion } = await import("../spatial/hingedBoxScene");
      if (!current()) return;
      const bytes = await exportHingedBoxMotion(plan);
      if (!current()) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
      try {
        const a = document.createElement("a");
        a.href = url; a.download = "aura-ahsap-kapak-hareketi.glb"; a.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setStatus("İncelenen menteşe hareketi GLB olarak hazırlandı.");
    } catch { if (current()) setStatus("Menteşe hareketi dosyası hazırlanamadı."); }
    finally { if (exporting.current === token) { exporting.current = null; setBusy(false); } }
  }

  return <details ref={panel} onToggle={event => { if (!event.currentTarget.open) invalidate(); }}>
    <summary>Ahşap kapak menteşesini incele</summary>
    <p>Tek eksenli temsili kapak. Açı sınırı yalnız bu makete aittir; dayanım veya güvenlik hesabı yapılmaz.</p>
    <fieldset disabled={!visible || blocked || busy}>
      <legend>Kapak hareketi</legend>
      <form onSubmit={event => {
        event.preventDefault();
        if (!active() || exporting.current !== null) return;
        invalidate();
        const result = reviewHingeMotion(values.angle, values.seconds);
        if (result.kind === "ready") { reviewed.current = result.plan; setPlan(result.plan); }
        else setStatus(result.kind === "angle"
          ? "Açı 0 ile " + HINGE_MAX_DEGREES + " derece arasında tam sayı olmalı. Hareket hazırlanmadı."
          : "Toplam süre 0,5 ile 4 saniye arasında, en çok bir ondalık basamaklı olmalı. Hareket hazırlanmadı.");
      }}>
        {([["angle", "En açık açı (derece)", "numeric"], ["seconds", "Toplam süre (saniye)", "decimal"]] as const)
          .map(([field, label, mode]) => <label key={field}>{label}
            <input type="text" maxLength={6} inputMode={mode} value={values[field]} onChange={event => {
              if (!active() || exporting.current !== null) return;
              invalidate(); setValues({ ...values, [field]: event.currentTarget.value });
            }} />
          </label>)}
        <button className="astral-pill" type="submit">Hareketi incele</button>
      </form>
      {visible && plan && <>
        <HingeReading plan={plan} ms={ms} update={next => {
          if (active() && reviewed.current === plan && exporting.current === null && hingeAngleAt(plan, next) !== null) setMs(next);
        }} />
        <button className="astral-pill" type="button" onClick={() => void save()}>
          {busy ? "GLB hazırlanıyor…" : "İncelenen hareketi GLB olarak indir"}
        </button>
      </>}
    </fieldset>
    {visible && status && <p role="status">{status}</p>}
  </details>;
}
