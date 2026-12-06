import { useEffect, useRef, useState } from "react";
import { Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { FIT_AXES, inspectAssemblyOrientations, orientReviewedFitCopy, validFitOpening } from "../spatial/assemblyEnvelopeFit";
import { parseMeasurement } from "../spatial/orthographicEnvelope";

const LABEL = { width: "Genişlik (X)", height: "Yükseklik (Y)", depth: "Derinlik (Z)" };
const AXIS_SHORT = { width: "X", height: "Y", depth: "Z" };
const f = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });

function disposeAssembly(assembly: Object3D) {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  assembly.traverse(node => {
    if (!(node instanceof Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
}

export default function AssemblyEnvelopeFit({ build }: { build: () => Object3D | null }) {
  const [values, setValues] = useState({ width: "", height: "", depth: "" });
  const [alternatives, setAlternatives] = useState(false);
  const [results, setResults] = useState<ReturnType<typeof inspectAssemblyOrientations> | "invalid-area" | undefined>();
  const [selected, setSelected] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const section = useRef<HTMLElement>(null);
  const generation = useRef(0);
  const pending = useRef(false);
  function invalidateCopy() { generation.current++; setSelected(null); setNotice(""); }
  useEffect(() => {
    const panel = section.current;
    if (!panel) return;
    // Invalidate even if a containing details element closes and reopens during export.
    const details: HTMLDetailsElement[] = [];
    for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) details.push(parent);
    }
    const observer = new MutationObserver(() => { invalidateCopy(); });
    details.forEach(owner => observer.observe(owner, { attributes: true, attributeFilter: ["open"] }));
    return () => { generation.current++; observer.disconnect(); };
  }, []);
  const parseOpening = () => ({ width: parseMeasurement(values.width),
    height: parseMeasurement(values.height), depth: parseMeasurement(values.depth) });
  const result = Array.isArray(results) ? results[0] : null;
  function compare() {
    invalidateCopy();
    const opening = parseOpening();
    if (!validFitOpening(opening)) { setResults("invalid-area"); return; }
    const assembly = build();
    if (!assembly) { setResults(null); return; }
    try {
      setResults(inspectAssemblyOrientations(assembly, opening, alternatives));
    } finally {
      disposeAssembly(assembly);
    }
  }
  async function downloadCopy() {
    const panel = section.current;
    if (!Array.isArray(results) || selected === null || !results[selected]?.fits || pending.current
        || !panel?.isConnected || panel.closest("details:not([open])")) return;
    const run = generation.current;
    const valid = () => generation.current === run && panel.isConnected && !panel.closest("details:not([open])");
    pending.current = true;
    setBusy(true);
    setNotice("");
    try {
      const { exportCreativeGlb, GLB_MEDIA_TYPE } = await import("./creativeGlb");
      if (!valid()) return;
      const assembly = build();
      if (!assembly) throw new Error();
      const oriented = orientReviewedFitCopy(assembly, parseOpening(), selected);
      if (!oriented) { disposeAssembly(assembly); throw new Error(); }
      const bytes = await exportCreativeGlb(oriented);
      if (!valid()) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: GLB_MEDIA_TYPE }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = "aura-incelenen-yonelim.glb";
        link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setNotice("Seçilen yönelimin ayrı GLB kopyası hazır.");
    } catch { if (valid()) setNotice("Yönelim dosyası hazırlanamadı. Ölçüleri yeniden karşılaştır."); }
    finally { pending.current = false; if (panel.isConnected) setBusy(false); }
  }
  return <section ref={section} aria-label="Montajın dış ölçülerini karşılaştır">
    <fieldset><legend>Montaj için ayrılan alan (mm)</legend>
      <p>Bu karşılaştırma yalnızca ağın dış ölçülerini kullanır. Yerleştirme yolunu, çarpışmayı veya fiziksel uyumu sınamaz.
        Hesap toleransı: 0,001 mm.</p>
      {FIT_AXES.map(axis => <label key={axis}>{LABEL[axis]}
        <input type="text" inputMode="decimal" maxLength={9} value={values[axis]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(previous => ({ ...previous, [axis]: value })); setResults(undefined); invalidateCopy();
        }} />
      </label>)}
      <label><input type="checkbox" checked={alternatives} onChange={event => {
        setAlternatives(event.currentTarget.checked); setResults(undefined); invalidateCopy();
      }} /> Dik açılı diğer yönelimleri karşılaştır</label>
      <button type="button" className="astral-pill" onClick={compare}>Ağ sınırlarıyla karşılaştır</button>
    </fieldset>
    {results === "invalid-area" && <p role="status">Üç alan ölçüsünü 1 ile 30.000 mm arasında gir.</p>}
    {results === null && <p role="status">Bu montajın dış ölçüleri hesaplanamadı.</p>}
    {result && <div role="status">
      <strong>{result.fits ? "Mevcut yönelimde ağ sınırları ayrılan alana sığıyor." : "Mevcut yönelimde ağ sınırları ayrılan alanı aşıyor."}</strong>
      <ul>{result.axes.map(({ axis, required, difference, fits }) => <li key={axis}>
        {LABEL[axis]}: dış ölçü {f.format(required)} mm; {fits
          ? `kalan pay ${f.format(Math.max(0, difference))} mm` : `eksik pay ${f.format(-difference)} mm`}.
          </li>)}</ul>
    </div>}
    {Array.isArray(results) && results.length > 1 && <AssemblyOrientationResults results={results} selected={selected} onSelect={index => {
      invalidateCopy(); setSelected(index);
    }} />}
    {selected !== null && <div>
      <p>Yalnız ayrı kopya döndürülür. Açık model ve ölçüler değişmez.</p>
      <button type="button" className="astral-pill" disabled={busy} onClick={() => void downloadCopy()}>
        {busy ? "Yönelim dosyası hazırlanıyor…" : "Seçilen yönelimi GLB olarak indir"}
      </button>
    </div>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}

export function AssemblyOrientationResults({ results, selected, onSelect }: {
  results: NonNullable<ReturnType<typeof inspectAssemblyOrientations>>;
  selected?: number | null;
  onSelect?: (index: number) => void;
}) {
  return <section aria-label="Dik açılı yönelimlerin karşılaştırması">
    <p role="status">{results.filter(row => row.fits).length} / {results.length} eksen diziliminde ağ sınırları ayrılan alana sığıyor.</p>
    <p>Her satırda modelin hangi eksenlerinin alanın X, Y, Z eksenlerine denk geldiği gösterilir. Model döndürülmez.</p>
    <ul>{results.map(({ order, fits, axes }, index) => <li key={order.join(":")}>
      <strong>{order.map(axis => AXIS_SHORT[axis]).join(", ")}{index === 0 ? " (mevcut)" : ""}: {fits ? "Sığıyor" : "Sığmıyor"}</strong>
      <span>{" "}{axes.map(({ axis, difference, fits: axisFits }) => `${AXIS_SHORT[axis]}: ${axisFits
        ? `${f.format(Math.max(0, difference))} mm pay` : `${f.format(-difference)} mm eksik`}`).join("; ")}</span>
        {fits && onSelect && <button type="button" className="astral-pill"
        aria-label={"Kopya için " + order.map(axis => AXIS_SHORT[axis]).join(", ") + " yönelimini seç"}
        aria-pressed={selected === index} onClick={() => onSelect(index)}>Kopya için seç</button>}
    </li>)}</ul>
  </section>;
}
