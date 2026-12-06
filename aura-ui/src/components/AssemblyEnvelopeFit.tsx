import { useState } from "react";
import { Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { FIT_AXES, inspectAssemblyOrientations, validFitOpening } from "../spatial/assemblyEnvelopeFit";
import { parseMeasurement } from "../spatial/orthographicEnvelope";

const LABEL = { width: "Genişlik (X)", height: "Yükseklik (Y)", depth: "Derinlik (Z)" };
const AXIS_SHORT = { width: "X", height: "Y", depth: "Z" };
const f = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });

export default function AssemblyEnvelopeFit({ build }: { build: () => Object3D | null }) {
  const [values, setValues] = useState({ width: "", height: "", depth: "" });
  const [alternatives, setAlternatives] = useState(false);
  const [results, setResults] = useState<ReturnType<typeof inspectAssemblyOrientations> | "invalid-area" | undefined>();
  const result = Array.isArray(results) ? results[0] : null;
  function compare() {
    const opening = { width: parseMeasurement(values.width),
      height: parseMeasurement(values.height), depth: parseMeasurement(values.depth) };
    if (!validFitOpening(opening)) { setResults("invalid-area"); return; }
    const assembly = build();
    if (!assembly) { setResults(null); return; }
    try {
      setResults(inspectAssemblyOrientations(assembly, opening, alternatives));
    } finally {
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
  }
  return <section aria-label="Montajın dış ölçülerini karşılaştır">
    <fieldset><legend>Montaj için ayrılan alan (mm)</legend>
      <p>Bu karşılaştırma yalnızca ağın dış ölçülerini kullanır. Yerleştirme yolunu, çarpışmayı veya fiziksel uyumu sınamaz.
        Hesap toleransı: 0,001 mm.</p>
      {FIT_AXES.map(axis => <label key={axis}>{LABEL[axis]}
        <input type="text" inputMode="decimal" maxLength={9} value={values[axis]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(previous => ({ ...previous, [axis]: value })); setResults(undefined);
        }} />
      </label>)}
      <label><input type="checkbox" checked={alternatives} onChange={event => {
        setAlternatives(event.currentTarget.checked); setResults(undefined);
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
    {Array.isArray(results) && results.length > 1 && <AssemblyOrientationResults results={results} />}
  </section>;
}

export function AssemblyOrientationResults({ results }: {
  results: NonNullable<ReturnType<typeof inspectAssemblyOrientations>>;
}) {
  return <section aria-label="Dik açılı yönelimlerin karşılaştırması">
    <p role="status">{results.filter(row => row.fits).length} / {results.length} eksen diziliminde ağ sınırları ayrılan alana sığıyor.</p>
    <p>Her satırda modelin hangi eksenlerinin alanın X, Y, Z eksenlerine denk geldiği gösterilir. Model döndürülmez.</p>
    <ul>{results.map(({ order, fits, axes }, index) => <li key={order.join(":")}>
      <strong>{order.map(axis => AXIS_SHORT[axis]).join(", ")}{index === 0 ? " (mevcut)" : ""}: {fits ? "Sığıyor" : "Sığmıyor"}</strong>
      <span>{" "}{axes.map(({ axis, difference, fits: axisFits }) => `${AXIS_SHORT[axis]}: ${axisFits
        ? `${f.format(Math.max(0, difference))} mm pay` : `${f.format(-difference)} mm eksik`}`).join("; ")}</span>
    </li>)}</ul>
  </section>;
}
