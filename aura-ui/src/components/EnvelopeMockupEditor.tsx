import { useRef, useState } from "react";
import { createEnvelopeMockup, makeEnvelopeMockupMesh, MOCKUP_AXES } from "../spatial/envelopeMockup";
import { parseMeasurement, projectEnvelope, type Envelope } from "../spatial/orthographicEnvelope";

const label = { width: "Genişlik", height: "Yükseklik", depth: "Derinlik" };
const inputValues = (value: Envelope) => ({
  width: String(Math.round(value.width * 1000) / 1000),
  height: String(Math.round(value.height * 1000) / 1000),
  depth: String(Math.round(value.depth * 1000) / 1000),
});
const format = (value: number) => value.toLocaleString("tr-TR", { maximumFractionDigits: 3 });

export default function EnvelopeMockupEditor({ measured }: { measured: Envelope }) {
  const [values, setValues] = useState(() => inputValues(measured));
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const container = useRef<HTMLElement>(null);
  const exporting = useRef(false);
  const draft = createEnvelopeMockup({
    width: parseMeasurement(values.width),
    height: parseMeasurement(values.height),
    depth: parseMeasurement(values.depth),
  });

  async function download() {
    const panel = container.current;
    if (!draft || exporting.current || !panel) return;
    exporting.current = true;
    setBusy(true);
    setMessage("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!panel.isConnected || !panel.closest("details")?.open) return;
      const bytes = await exportCreativeGlb(makeEnvelopeMockupMesh(draft));
      if (!panel.isConnected || !panel.closest("details")?.open) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = "aura-temsili-cevre-kutusu.glb";
        link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setMessage("Temsili kutu indirme için hazırlandı.");
    } catch { if (panel.isConnected) setMessage("Temsili kutu dosyası hazırlanamadı."); }
    finally {
      exporting.current = false;
      if (panel.isConnected) setBusy(false);
    }
  }

  return <section ref={container} aria-label="Düzenlenebilir temsili kutu">
    <strong>Temsili 3B kutu taslağı</strong>
    <p>İlk ölçüler taslağa 0,001 mm’ye yuvarlanarak alınır; değişiklikler kaynak ölçüleri etkilemez. Bu dolu bir kutudur, nesnenin taraması veya üretim modeli değildir.</p>
    <fieldset disabled={busy}>
      <legend>Taslak boyutları (mm)</legend>
      {MOCKUP_AXES.map(axis => <label key={axis}>{label[axis]} (mm)
        <input type="text" inputMode="decimal" maxLength={9} value={values[axis]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(current => ({ ...current, [axis]: value }));
          setMessage("");
        }} />
      </label>)}
      <button type="button" className="astral-pill" onClick={() => {
        setValues(inputValues(measured)); setMessage("");
      }}>Hesaplanan ölçülere dön</button>
    </fieldset>
    {draft ? <>
      <svg viewBox="0 0 320 188" width="320" height="188" className="max-w-full" role="img"
        aria-label={`Taslak: ${MOCKUP_AXES.map(axis => format(draft.dimensionsMm[axis])).join(" × ")} mm`}>
        {projectEnvelope(draft.dimensionsMm).map((points, index) =>
          <polygon key={index} points={points} fill={["#145781", "#10364f", "#1a7992"][index]} stroke="#92e3ef" />)}
      </svg>
      <button type="button" disabled={busy} className="astral-pill" onClick={() => { void download(); }}>
        {busy ? "Kutunun dosyası hazırlanıyor…" : "Temsili kutuyu GLB olarak indir"}
      </button>
    </> : <p role="status">Taslağın her boyutu 1–10.000 mm arasında olmalı.</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
