import { useRef, useState } from "react";
import AssemblyEnvelopeFit from "./AssemblyEnvelopeFit";
import { reviewDeskShelfDimensions, makeDeskShelf, SAMPLE_SHELF, SHELF_FIELDS, type DeskShelf, type ShelfEdit } from "../spatial/deskShelf";
import { startGeometryHistory, stepGeometryRevision } from "../spatial/geometryRevisionHistory";
import { parseMeasurement } from "../spatial/orthographicEnvelope";

const LABELS = { width: "Tabla genişliği", depth: "Tabla derinliği", clearHeight: "Raf altı yüksekliği",
  thickness: "Parça kalınlığı", inset: "İki desteğin kenardan payı" };
const editValues = (shape: ShelfEdit) => Object.fromEntries(SHELF_FIELDS.map(field => [field, String(shape[field])]));
const fmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });

export function DeskShelfFront({ draft }: { draft: DeskShelf }) {
  const { width, clearHeight, thickness, depth } = draft.dimensions;
  const height = clearHeight + thickness;
  const scale = Math.min(290 / width, 124 / height);
  return <>
    <p>Destekler arası net açıklık: {fmt.format(draft.opening)} × {fmt.format(clearHeight)} mm.
      {" "}Toplam genişlik × yükseklik × derinlik: {fmt.format(width)} × {fmt.format(height)} × {fmt.format(depth)} mm.</p>
    <svg viewBox="0 0 320 148" width="320" height="148" className="max-w-full" role="img" aria-label="Rafın üç parçalı ön görünüşü">
      {draft.parts.map(({ name, center: [x, y], size: [w, h] }) =>
        <rect key={name} x={160 + (x - w / 2) * scale} y={136 - (y + h / 2) * scale} width={w * scale}
          height={h * scale} fill={name === "Tabla" ? "#499cbd" : "#236587"} stroke="#a5e5f7" />)}
    </svg>
  </>;
}

export default function LocalDeskShelf() {
  const [values, setValues] = useState(() => editValues(SAMPLE_SHELF));
  const [history, setHistory] = useState(() => startGeometryHistory<DeskShelf>());
  const [dirty, setDirty] = useState(false);
  const draft = dirty ? null : history.current;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const destination = useRef<HTMLDetailsElement>(null);

  function step(direction: "undo" | "redo") {
    if (busy || dirty) return;
    const next = stepGeometryRevision(history, direction);
    if (next === history || !next.current) return;
    generation.current++;
    setHistory(next); setValues(editValues(next.current.dimensions));
    setNotice(direction === "undo" ? "Önceki incelenen raf ölçüleri geri getirildi." : "Sonraki incelenen raf ölçüleri geri getirildi.");
  }

  async function download() {
    const panel = destination.current;
    if (!draft || busy || !panel?.open) return;
    const token = ++generation.current;
    const valid = () => token === generation.current && panel.isConnected && panel.open;
    setBusy(true); setNotice("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!valid()) return;
      const bytes = await exportCreativeGlb(makeDeskShelf(draft));
      if (!valid()) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const a = document.createElement("a");
        a.href = url; a.download = "aura-temsili-masa-rafi.glb"; a.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setNotice("Raf taslağı indirme için hazır.");
    } catch { if (valid()) setNotice("Rafın GLB dosyası hazırlanamadı."); }
    finally { if (valid()) setBusy(false); }
  }

  return <details ref={destination} className="astral-card" onToggle={event => {
    if (!event.currentTarget.open) { generation.current++; setBusy(false); setHistory(startGeometryHistory()); setDirty(false); setValues(editValues(SAMPLE_SHELF)); setNotice(""); }
  }}>
    <summary>Temsili masa rafı tasarla</summary>
    <p>Tabla ve iki simetrik desteği ayrı parçalar olarak düzenle. Bu taslak yük, dayanıklılık veya üretim hesabı yapmaz.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (busy || !destination.current?.open) return;
      generation.current++;
      const [width, depth, clearHeight, thickness, inset] = SHELF_FIELDS.map(field => parseMeasurement(values[field]));
      const next = reviewDeskShelfDimensions(history, { width, depth, clearHeight, thickness, inset });
      if (next) { setHistory(next); setDirty(false); } else setDirty(true);
      setNotice(next ? "" : "Ölçüleri verilen aralıklarda tut. Destekler arasında en az 20 mm kalmalı.");
    }}>
      <fieldset disabled={busy}>
        <legend>Raf ölçüleri (mm)</legend>
        {SHELF_FIELDS.map((field, i) => <label key={field}>{LABELS[field]} ({["100–1.600", "40–800", "20–700", "4–60", "0–300"][i]} mm)
          <input type="text" inputMode="decimal" maxLength={9} value={values[field]} onChange={event => {
            const value = event.currentTarget.value;
            generation.current++;
            setValues(previous => ({ ...previous, [field]: value })); setDirty(true); setNotice("");
          }} />
        </label>)}
        <button type="submit" className="astral-pill">Raf ölçülerini incele</button>
      </fieldset>
    </form>
    {history.current && (dirty
      ? <button type="button" className="astral-pill" disabled={busy} onClick={() => {
          if (!history.current) return;
          generation.current++; setValues(editValues(history.current.dimensions)); setDirty(false);
          setNotice("İncelenmemiş raf ölçüleri bırakıldı.");
        }}>İncelenmemiş değişiklikleri bırak</button>
      : <>
          <button type="button" className="astral-pill" disabled={busy || !history.past.length} onClick={() => step("undo")}>Raf değişikliğini geri al</button>
          <button type="button" className="astral-pill" disabled={busy || !history.future.length} onClick={() => step("redo")}>Raf değişikliğini yinele</button>
        </>)}
    {draft && <>
      <DeskShelfFront draft={draft} />
      <AssemblyEnvelopeFit key={SHELF_FIELDS.map(field => draft.dimensions[field]).join(":")} build={() => makeDeskShelf(draft)} />
      <button type="button" className="astral-pill" disabled={busy} onClick={() => void download()}>
        {busy ? "Rafın dosyası hazırlanıyor…" : "İncelenen rafı GLB olarak indir"}
      </button>
    </>}
    {notice && <p role="status">{notice}</p>}
  </details>;
}
