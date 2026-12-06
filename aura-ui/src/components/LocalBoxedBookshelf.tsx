import { useContext, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { applyShelfRemoval, makeBoxedBookshelf, previewShelfRemoval, startBoxedBookshelf, type Bookshelf,
  type ShelfRemoval } from "../spatial/boxedBookshelf";
import { stepGeometryRevision } from "../spatial/geometryRevisionHistory";

export function BoxedShelfFront({ parts, selected }: { parts: Bookshelf; selected: string }) {
  return <svg viewBox="-94 0 188 188" width="188" height="188" role="img" aria-label="Kutulu kitap rafının ön görünüşü">
    {parts.map(({ id, center: [x, y], size: [width, height], removable }) => <rect key={id}
      x={x - width / 2} y={184 - (y + height / 2)} width={width} height={height}
      fill={removable ? "#4c9ebd" : "#25495e"} stroke={selected === id ? "#ffd266" : "#a5e5f7"} />)}
  </svg>;
}

export default function LocalBoxedBookshelf({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const [history, setHistory] = useState(startBoxedBookshelf);
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<ShelfRemoval | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const details = useRef<HTMLDetailsElement>(null);
  const generation = useRef(0);
  const parts = history.current!;
  const selectedPart = parts.find(part => part.id === selected);
  useLayoutEffect(() => () => { generation.current++; }, []);
  useLayoutEffect(() => {
    if (!blocked && visible) return;
    generation.current++; setBusy(false); setPreview(null); setSelected(""); setStatus("");
  }, [blocked, visible]);

  async function download() {
    const panel = details.current;
    if (!visible || blocked || !panel?.open || busy || preview) return;
    const token = ++generation.current;
    const valid = () => token === generation.current && panel.isConnected && panel.open;
    setBusy(true); setStatus("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!valid()) return;
      const bytes = await exportCreativeGlb(makeBoxedBookshelf(parts));
      if (!valid()) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const a = document.createElement("a");
        a.href = url; a.download = "aura-kutulu-kitap-rafi.glb"; a.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setStatus("İncelenen kitap rafı GLB olarak hazırlandı.");
    } catch { if (valid()) setStatus("Kitap rafının GLB dosyası hazırlanamadı."); }
    finally { if (valid()) setBusy(false); }
  }

  return <details className="astral-card" ref={details} onToggle={event => {
    if (!event.currentTarget.open) {
      generation.current++; setHistory(startBoxedBookshelf()); setSelected(""); setPreview(null); setBusy(false); setStatus("");
    }
  }}>
    <summary>Kutulu kitap rafı parçalarını düzenle</summary>
    <p>Temsili montaj. Yük, dayanıklılık veya üretim hesabı yapmaz.</p>
    <fieldset disabled={!visible || blocked || busy}>
      <legend>Kitap rafının parçaları</legend>
      <label>Çıkarılabilir raf seç
        <select value={selected} onChange={event => {
          generation.current++; setSelected(event.currentTarget.value); setPreview(null); setStatus("");
        }}>
          <option value="">Raf seçilmedi</option>
          {parts.filter(part => part.removable).map(part => <option key={part.id} value={part.id}>{part.label}</option>)}
        </select>
      </label>
      <BoxedShelfFront parts={parts} selected={selected} />
      <ul>{parts.map(part => <li key={part.id}>{part.label}</li>)}</ul>
      <button type="button" className="astral-pill" disabled={!selectedPart?.removable || Boolean(preview)} onClick={() => {
        if (!details.current?.open) return;
        setPreview(previewShelfRemoval(history, selected)); setStatus("");
      }}>Çıkarmayı önizle</button>
      {preview && <section aria-label="Raf çıkarma önizlemesi">
        <p>{preview.removed.label} çıkarılacak. Diğer parçaların konumu değişmeyecek. Henüz uygulanmadı.</p>
        <BoxedShelfFront parts={preview.without} selected="" />
        <button type="button" className="astral-pill" onClick={() => {
          if (!details.current?.open) return;
          generation.current++;
          const next = applyShelfRemoval(history, preview);
          setHistory(next); setSelected(""); setPreview(null);
          setStatus(next === history ? "Montaj değişti; rafı yeniden seç." : preview.removed.label + " çıkarıldı.");
        }}>Seçili rafı çıkar</button>
        <button type="button" className="astral-pill" onClick={() => setPreview(null)}>Önizlemeden vazgeç</button>
      </section>}
      {(["undo", "redo"] as const).map(direction => <button key={direction} type="button" className="astral-pill"
        disabled={Boolean(preview) || !(direction === "undo" ? history.past : history.future).length} onClick={() => {
          if (!details.current?.open) return;
          generation.current++; setHistory(stepGeometryRevision(history, direction)); setSelected("");
          setStatus(direction === "undo" ? "Önceki montaj geri getirildi." : "Sonraki montaj geri getirildi.");
        }}>{direction === "undo" ? "Raf çıkarmayı geri al" : "Raf çıkarmayı yinele"}</button>)}
      <button type="button" className="astral-pill" disabled={Boolean(preview)} onClick={() => void download()}>
        {busy ? "GLB hazırlanıyor…" : "İncelenen montajı GLB olarak indir"}
      </button>
    </fieldset>
    {status && <p role="status">{status}</p>}
  </details>;
}
