import { useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { DrawerImageVisibility } from "./drawerImageVisibility";
import { applyShelfRemoval, makeBoxedBookshelf, previewShelfRemoval, startBoxedBookshelf, type Bookshelf,
  SHELF_GRAIN, shelfPartColor, type ShelfRemoval, type ShelfSurface } from "../spatial/boxedBookshelf";
import { stepGeometryRevision } from "../spatial/geometryRevisionHistory";

export function BoxedShelfFront({ parts, selected, surface = "flat", label = "Kutulu kitap rafının ön görünüşü" }: {
  parts: Bookshelf; selected: string; surface?: ShelfSurface; label?: string;
}) {
  const patternId = useId();
  return <svg viewBox="-94 0 188 188" width="188" height="188" role="img" aria-label={label} style={{ maxWidth: "100%" }}>
    {surface === "grain" && <defs>
      <pattern id={patternId} width="1" height="1" patternContentUnits="objectBoundingBox">
        {SHELF_GRAIN.map((value, i) => <rect key={i} x={i / SHELF_GRAIN.length} width={1 / SHELF_GRAIN.length}
          height={1} fill="#000" fillOpacity={1 - value / 255} />)}
      </pattern>
    </defs>}
    {parts.map(({ id, center: [x, y], size: [width, height], removable }) => {
      const area = { x: x - width / 2, y: 184 - (y + height / 2), width, height };
      return <g key={id}>
        <rect {...area} fill={shelfPartColor(removable)} stroke={surface === "flat" ? (selected === id ? "#ffd266" : "#a5e5f7") : undefined} />
        {surface === "grain" && <rect {...area} fill={"url(#" + patternId + ")"} stroke={selected === id ? "#ffd266" : "#a5e5f7"} />}
      </g>;
    })}
  </svg>;
}

export default function LocalBoxedBookshelf({ blocked = false }: { blocked?: boolean }) {
  const visible = useContext(DrawerImageVisibility);
  const [history, setHistory] = useState(startBoxedBookshelf);
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<ShelfRemoval | null>(null);
  const [compare, setCompare] = useState(false);
  const [surface, setSurface] = useState<ShelfSurface>("flat");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const details = useRef<HTMLDetailsElement>(null);
  const generation = useRef(0);
  const activeExport = useRef<number | null>(null);
  const usable = useRef(false);
  const parts = history.current!;
  const selectedPart = parts.find(part => part.id === selected);
  const available = () => usable.current && details.current?.open === true && activeExport.current === null;
  useLayoutEffect(() => {
    usable.current = !blocked && visible;
    if (!usable.current) {
      setBusy(false); setPreview(null); setSelected(""); setCompare(false); setSurface("flat"); setStatus("");
    }
    return () => { usable.current = false; generation.current++; activeExport.current = null; };
  }, [blocked, visible]);

  async function download() {
    const panel = details.current;
    if (!panel || !available() || preview) return;
    const token = ++generation.current;
    activeExport.current = token;
    const valid = () => usable.current && token === generation.current && panel.isConnected && panel.open;
    setBusy(true); setStatus("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!valid()) return;
      const bytes = await exportCreativeGlb(makeBoxedBookshelf(parts, surface));
      if (!valid()) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const a = document.createElement("a");
        a.href = url; a.download = surface === "flat" ? "aura-kutulu-kitap-rafi.glb" : "aura-kutulu-kitap-rafi-dokulu.glb"; a.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setStatus(surface === "flat" ? "Düz yüzeyli kitap rafı GLB olarak hazırlandı." : "Dokulu kitap rafı GLB olarak hazırlandı.");
    } catch { if (valid()) setStatus("Kitap rafının GLB dosyası hazırlanamadı."); }
    finally {
      if (activeExport.current === token) { activeExport.current = null; setBusy(false); }
    }
  }

  return <details className="astral-card" ref={details} onToggle={event => {
    if (!event.currentTarget.open) {
      generation.current++; activeExport.current = null; setHistory(startBoxedBookshelf()); setSelected(""); setPreview(null); setBusy(false); setCompare(false); setSurface("flat"); setStatus("");
    }
  }}>
    <summary>Kutulu kitap rafı parçalarını düzenle</summary>
    <p>Temsili montaj. Yük, dayanıklılık veya üretim hesabı yapmaz.</p>
    <fieldset disabled={!visible || blocked || busy}>
      <legend>Kitap rafının parçaları</legend>
      <label>Çıkarılabilir raf seç
        <select value={selected} onChange={event => {
          if (!available()) return;
          generation.current++; setSelected(event.currentTarget.value); setPreview(null); setStatus("");
        }}>
          <option value="">Raf seçilmedi</option>
          {parts.filter(part => part.removable).map(part => <option key={part.id} value={part.id}>{part.label}</option>)}
        </select>
      </label>
      <BoxedShelfFront parts={parts} selected={selected} />
      <ul>{parts.map(part => <li key={part.id}>{part.label}</li>)}</ul>
      <button type="button" className="astral-pill" disabled={!selectedPart?.removable || Boolean(preview)} onClick={() => {
        if (!available()) return;
        setPreview(previewShelfRemoval(history, selected)); setStatus("");
      }}>Çıkarmayı önizle</button>
      {preview && <section aria-label="Raf çıkarma önizlemesi">
        <p>{preview.removed.label} çıkarılacak. Diğer parçaların konumu değişmeyecek. Henüz uygulanmadı.</p>
        <BoxedShelfFront parts={preview.without} selected="" />
        <button type="button" className="astral-pill" onClick={() => {
          if (!available()) return;
          generation.current++;
          const next = applyShelfRemoval(history, preview);
          setHistory(next); setSelected(""); setPreview(null);
          setStatus(next === history ? "Montaj değişti; rafı yeniden seç." : preview.removed.label + " çıkarıldı.");
        }}>Seçili rafı çıkar</button>
        <button type="button" className="astral-pill" onClick={() => { if (available()) setPreview(null); }}>Önizlemeden vazgeç</button>
      </section>}
      {(["undo", "redo"] as const).map(direction => <button key={direction} type="button" className="astral-pill"
        disabled={Boolean(preview) || !(direction === "undo" ? history.past : history.future).length} onClick={() => {
          if (!available()) return;
          generation.current++; setHistory(stepGeometryRevision(history, direction)); setSelected("");
          setStatus(direction === "undo" ? "Önceki montaj geri getirildi." : "Sonraki montaj geri getirildi.");
        }}>{direction === "undo" ? "Raf çıkarmayı geri al" : "Raf çıkarmayı yinele"}</button>)}
      <label><input type="checkbox" checked={compare} disabled={Boolean(preview)}
        onChange={event => {
          if (!available()) return;
          generation.current++; setCompare(event.currentTarget.checked); setSurface("flat"); setStatus("");
        }} /> Aynı görünüşte iki yüzeyi karşılaştır</label>
      {compare && !preview && <section aria-label="Kitap rafı yüzey karşılaştırması">
        <p>Her iki ön görünüşte de aynı montaj ve ölçek kullanılır. Bu çizim ışık veya fiziksel malzeme davranışı göstermez.</p>
        <div className="flex flex-wrap gap-4">
          <figure>
            <figcaption>Düz yüzey</figcaption>
            <BoxedShelfFront parts={parts} selected={selected} label="Düz yüzeyli kitap rafı, önden" />
          </figure>
          <figure>
            <figcaption>Yerel damar dokusu</figcaption>
            <BoxedShelfFront parts={parts} selected={selected} surface="grain" label="Dokulu kitap rafı, önden" />
          </figure>
        </div>
        <label>GLB yüzeyi
          <select value={surface} onChange={event => {
            const next = event.currentTarget.value;
            if (!available() || (next !== "flat" && next !== "grain")) return;
            generation.current++; setSurface(next); setStatus("");
          }}>
            <option value="flat">Düz yüzey</option>
            <option value="grain">Yerel damar dokusu</option>
          </select>
        </label>
      </section>}
      <button type="button" className="astral-pill" disabled={Boolean(preview)} onClick={() => void download()}>
        {busy ? "GLB hazırlanıyor…" : "İncelenen montajı GLB olarak indir"}
      </button>
    </fieldset>
    {status && <p role="status">{status}</p>}
  </details>;
}
