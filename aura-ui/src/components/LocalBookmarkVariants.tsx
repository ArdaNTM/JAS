import { useContext, useEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { applyBookmarkCorner, beginBookmarkVariants, bookmarkOutline, makeBookmarkVariant, previewBookmarkCorner,
  type BookmarkVariant } from "../spatial/bookmarkVariant";

const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

export function BookmarkOutlineComparison({ rows }: { rows: readonly { label: string; variant: BookmarkVariant }[] }) {
  return <div className="flex flex-wrap gap-3">
    {rows.map(({ label, variant }) => <figure key={label}>
      <svg viewBox="-2 -2 34 134" width="68" height="160" role="img" aria-label={label + " üst görünüşü"}>
        <polygon points={bookmarkOutline(variant.cornerMm).map(([x, y]) => `${x},${y}`).join(" ")}
          fill="#327f9b" stroke="#a5e5f7" strokeWidth=".5" />
      </svg>
      <figcaption>{label}: {number.format(variant.cornerMm)} mm köşe pahı</figcaption>
    </figure>)}
  </div>;
}

export default function LocalBookmarkVariants({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const [state, setState] = useState(beginBookmarkVariants);
  const [preview, setPreview] = useState<ReturnType<typeof previewBookmarkCorner>>(null);
  const [input, setInput] = useState("2,5");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const details = useRef<HTMLDetailsElement>(null);
  const generation = useRef(0);
  const enabled = visible && !blocked;
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    if (enabled) return;
    generation.current++;
    setPreview(null); setBusy(false); setStatus("");
  }, [enabled]);

  async function download(variant: BookmarkVariant) {
    const panel = details.current;
    if (!enabled || !panel?.open || busy || preview) return;
    const token = ++generation.current;
    const valid = () => token === generation.current && panel.isConnected && panel.open && panel.dataset.bookmarkEnabled === "true";
    setBusy(true); setStatus("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!valid()) return;
      const bytes = await exportCreativeGlb(makeBookmarkVariant(variant));
      if (!valid()) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const a = document.createElement("a");
        a.href = url; a.download = `aura-kitap-ayraci-${variant.id.toLowerCase()}.glb`; a.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setStatus(`Sürüm ${variant.id} GLB dosyası hazırlandı.`);
    } catch { if (valid()) setStatus("GLB dosyası hazırlanamadı."); }
    finally { if (valid()) setBusy(false); }
  }

  return <details className="astral-card" data-bookmark-enabled={enabled} ref={details} onToggle={event => {
    if (!event.currentTarget.open) {
      generation.current++;
      setPreview(null); setBusy(false); setStatus("");
    }
  }}>
    <summary>Kitap ayracı varyantlarını karşılaştır</summary>
    <p>A korunur. B için yalnız dört köşe kenarının 45 derece pahı değişir.
      Dış ölçüler 30 × 130 × 2 mm kalır. Bu temsili model baskıya hazır olarak doğrulanmadı.</p>
    <fieldset disabled={!enabled || busy}>
      <legend>Kitap ayracı geometrisi</legend>
      <BookmarkOutlineComparison rows={[
        { label: "İlk sürüm A", variant: state.original },
        ...(state.variant ? [{ label: "Onaylanan sürüm B", variant: state.variant }] : []),
        ...(preview ? [{ label: "B önizleme", variant: preview.next }] : []),
      ]} />
      <label>B için köşe pahı (0,5–6 mm)
        <input type="text" inputMode="decimal" maxLength={5} value={input} onChange={event => {
          setInput(event.currentTarget.value); setPreview(null); setStatus("");
        }} />
      </label>
      <button type="button" className="astral-pill" onClick={() => {
        if (!enabled || !details.current?.open) return;
        const review = previewBookmarkCorner(state, input);
        setPreview(review);
        setStatus(review ? "" : "0,5–6 mm arasında farklı bir pah değeri gir.");
      }}>B değişikliğini önizle</button>
      {preview && <section aria-label="Pah değişikliği önizlemesi">
        <p>Bu yalnız önizleme. İlk sürümün ölçüleri ve geometrisi değişmeyecek.</p>
        <button type="button" className="astral-pill" onClick={() => {
          if (!enabled || !details.current?.open) return;
          generation.current++; setState(current => applyBookmarkCorner(current, preview)); setPreview(null);
          setStatus("B sürümü onaylandı; A korunuyor.");
        }}>Yalnız B sürümüne uygula</button>
        <button type="button" className="astral-pill" onClick={() => setPreview(null)}>Vazgeç</button>
      </section>}
      {[state.original, ...(state.variant ? [state.variant] : [])].map(variant =>
        <button key={variant.id} type="button" className="astral-pill" disabled={Boolean(preview)}
          onClick={() => void download(variant)}>{variant.id} sürümünü GLB olarak indir</button>)}
    </fieldset>
    {status && <p role="status">{status}</p>}
  </details>;
}
