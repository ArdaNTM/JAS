import { useEffect, useRef, useState } from "react";
import EnvelopePedestalCheck, { EnvelopePedestalResult } from "./EnvelopePedestalCheck";
import { createEnvelopeMockup, makeEnvelopeMockupMesh, MOCKUP_AXES, type EnvelopeMockup } from "../spatial/envelopeMockup";
import { parseMeasurement, projectEnvelope, type Envelope } from "../spatial/orthographicEnvelope";

import { MOCKUP_PROJECT_MAX_BYTES, readEnvelopeMockupProject, saveEnvelopeMockupProject } from "../spatial/envelopeMockupProject";

import { readPedestalProject } from "../spatial/envelopePedestalProject";
import type { Placement } from "../spatial/envelopePedestal";
import type { PedestalHistory } from "../spatial/envelopePedestalHistory";

type ProjectPreview = { draft: EnvelopeMockup; history?: PedestalHistory };
const emptyInputs = { width: "", height: "", depth: "" };
const label = { width: "Genişlik", height: "Yükseklik", depth: "Derinlik" };
const inputValues = (value: Envelope) => ({
  width: String(Math.round(value.width * 1000) / 1000),
  height: String(Math.round(value.height * 1000) / 1000),
  depth: String(Math.round(value.depth * 1000) / 1000),
});
const format = (value: number) => value.toLocaleString("tr-TR", { maximumFractionDigits: 3 });
const dimensionText = (draft: EnvelopeMockup) => MOCKUP_AXES.map(axis => format(draft.dimensionsMm[axis])).join(" × ");
function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export function EnvelopeMockupProjectReview({ complete, placement }: { complete: EnvelopeMockup; placement?: Placement }) {
  return <>
    <p>Dosyadaki taslak (genişlik × yükseklik × derinlik): {dimensionText(complete)} mm.</p>
    {placement && <p>Kaide (genişlik × derinlik): {format(placement.width)} × {format(placement.depth)} mm.
      {" "}Kutu konumu (X, Z): {format(placement.x)} ve {format(placement.z)} mm; üst boşluk {format(placement.lift)} mm.
      {" "}Uygulandığında açık taslak ve oturum geçmişi değiştirilir.</p>}
  </>;
}

export default function EnvelopeMockupEditor({ measured }: { measured?: Envelope }) {
  const [values, setValues] = useState(() => measured ? inputValues(measured) : emptyInputs);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const container = useRef<HTMLElement>(null);
  const exporting = useRef(false);
  const readGeneration = useRef(0);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState<ProjectPreview | null>(null);
  const [restored, setRestored] = useState<{ history: PedestalHistory; id: number } | null>(null);
  const assemblyDetails = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (restored && assemblyDetails.current) assemblyDetails.current.open = true; }, [restored]);
  const [fileApplied, setFileApplied] = useState(false);
  const draft = createEnvelopeMockup({
    width: parseMeasurement(values.width),
    height: parseMeasurement(values.height),
    depth: parseMeasurement(values.depth),
  });

  async function stageProject(file: File | undefined) {
    const token = ++readGeneration.current;
    const panel = container.current;
    setPending(null);
    setMessage("");
    setReading(Boolean(file));
    if (!file || !panel) return;
    const box = await readEnvelopeMockupProject(file);
    if (token !== readGeneration.current || !panel.isConnected || !panel.closest("details")?.open) return;
    const project = box ? { draft: box } : await readPedestalProject(file);
    if (token !== readGeneration.current || !panel.isConnected || !panel.closest("details")?.open) return;
    setReading(false);
    if (project) setPending(project);
    else setMessage("Dosya geçerli bir AURA temsili kutu veya montaj projesi değil veya boyut sınırını aşıyor.");
  }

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
      downloadFile(new Blob([bytes], { type: GLB_MEDIA_TYPE }), "aura-temsili-cevre-kutusu.glb");
      setMessage("Temsili kutu indirme için hazırlandı.");
    } catch { if (panel.isConnected) setMessage("Temsili kutu dosyası hazırlanamadı."); }
    finally {
      exporting.current = false;
      if (panel.isConnected) setBusy(false);
    }
  }

  return <section ref={container} aria-label="Düzenlenebilir temsili kutu">
    <strong>Temsili 3B kutu taslağı</strong>
    <p>{measured ? "İlk ölçüler taslağa 0,001 mm’ye yuvarlanarak alınır; değişiklikler kaynak ölçüleri etkilemez. " : ""}
      Bu dolu bir kutudur, nesnenin taraması veya üretim modeli değildir.</p>
    <p>Kutu dosyası üç boyutu, montaj projesi ayrıca son incelenen kaide yerleşimini içerir. Geçmiş, kaynak ölçüleri, PNG ve dosya yolu kaydedilmez.</p>
    <label>Yerel kutu veya montaj projesini seç (JSON, en fazla {MOCKUP_PROJECT_MAX_BYTES} bayt)
      <input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
        const input = event.currentTarget;
        const file = input.files?.[0];
        input.value = "";
        void stageProject(file);
      }} />
    </label>
    {reading && <p role="status">Taslak okunuyor…</p>}
    {pending && <section aria-label="Uygulama öncesi taslak incelemesi">
      <EnvelopeMockupProjectReview complete={pending.draft} placement={pending.history?.current?.placement} />
      {pending.history?.current && <EnvelopePedestalResult result={pending.history.current.report} />}
      <button type="button" className="astral-pill" disabled={busy} onClick={() => {
        readGeneration.current++;
        setValues(inputValues(pending.draft.dimensionsMm)); setPending(null); setFileApplied(true);
        setRestored(pending.history ? { history: pending.history, id: readGeneration.current } : null);
        setMessage(pending.history ? "Kutu ve kaide ölçüleri düzenleyiciye açıldı. Kaynak ölçüleri değişmedi."
          : "Taslak düzenleyiciye açıldı. Kaynak ölçüleri değişmedi.");
      }}>{pending.history ? "Dosyadaki kutu ve kaideyi düzenleyiciye al" : "Dosyadaki boyutları düzenleyiciye al"}</button>
      <button type="button" className="astral-pill" onClick={() => {
        setPending(null); setMessage("");
      }}>Dosyayı uygulamadan kapat</button>
    </section>}
    <fieldset disabled={busy || (!measured && !fileApplied)}>
      <legend>Taslak boyutları (mm)</legend>
      {MOCKUP_AXES.map(axis => <label key={axis}>{label[axis]} (mm)
        <input type="text" inputMode="decimal" maxLength={9} value={values[axis]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(current => ({ ...current, [axis]: value }));
          readGeneration.current++; setReading(false); setPending(null); setRestored(null);
          setMessage("");
        }} />
      </label>)}
      {measured && <button type="button" className="astral-pill" onClick={() => {
        readGeneration.current++; setReading(false); setPending(null); setRestored(null);
        setValues(inputValues(measured)); setMessage("");
      }}>Hesaplanan ölçülere dön</button>}
    </fieldset>
    {draft ? <>
      <svg viewBox="0 0 320 188" width="320" height="188" className="max-w-full" role="img"
        aria-label={`Taslak: ${dimensionText(draft)} mm`}>
        {projectEnvelope(draft.dimensionsMm).map((points, index) =>
          <polygon key={index} points={points} fill={["#145781", "#10364f", "#1a7992"][index]} stroke="#92e3ef" />)}
      </svg>
      <details ref={assemblyDetails} key={restored?.id ?? "local"}>
        <summary>Temsili kaideye yerleşimi incele</summary>
        <EnvelopePedestalCheck key={MOCKUP_AXES.map(axis => draft.dimensionsMm[axis]).join(":")} draft={draft} restored={restored?.history} />
      </details>
      <button type="button" disabled={busy} className="astral-pill" onClick={() => {
        try {
          downloadFile(saveEnvelopeMockupProject(draft), "aura-temsili-kutu.json");
          setMessage("Düzenlenebilir taslak indirme için hazırlandı.");
        } catch { setMessage("Düzenlenebilir taslak hazırlanamadı."); }
      }}>Düzenlenebilir taslağı kaydet</button>
      <button type="button" disabled={busy} className="astral-pill" onClick={() => { void download(); }}>
        {busy ? "Kutunun dosyası hazırlanıyor…" : "Temsili kutuyu GLB olarak indir"}
      </button>
    </> : (measured || fileApplied) && <p role="status">Taslağın her boyutu 1–10.000 mm arasında olmalı.</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
