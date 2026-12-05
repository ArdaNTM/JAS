import { useState } from "react";
import { Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { FIT_AXES, inspectAssemblyEnvelope } from "../spatial/assemblyEnvelopeFit";
import { parseMeasurement } from "../spatial/orthographicEnvelope";

const LABEL = { width: "Genişlik (X)", height: "Yükseklik (Y)", depth: "Derinlik (Z)" };
const f = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });

export default function AssemblyEnvelopeFit({ build }: { build: () => Object3D | null }) {
  const [values, setValues] = useState({ width: "", height: "", depth: "" });
  const [result, setResult] = useState<ReturnType<typeof inspectAssemblyEnvelope> | undefined>();
  function compare() {
    const assembly = build();
    if (!assembly) { setResult(null); return; }
    try {
      setResult(inspectAssemblyEnvelope(assembly, { width: parseMeasurement(values.width),
        height: parseMeasurement(values.height), depth: parseMeasurement(values.depth) }));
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
      <p>Bu, mevcut yönelimdeki ağ sınırlarının karşılaştırmasıdır. Döndürmeyi, yerleştirme yolunu veya fiziksel uyumu sınamaz.
        Hesap toleransı: 0,001 mm.</p>
      {FIT_AXES.map(axis => <label key={axis}>{LABEL[axis]}
        <input type="text" inputMode="decimal" maxLength={9} value={values[axis]} onChange={event => {
          const value = event.currentTarget.value;
          setValues(previous => ({ ...previous, [axis]: value })); setResult(undefined);
        }} />
      </label>)}
      <button type="button" className="astral-pill" onClick={compare}>Ağ sınırlarıyla karşılaştır</button>
    </fieldset>
    {result === null && <p role="status">Üç alan ölçüsünü 1 ile 30.000 mm arasında gir.</p>}
    {result && <div role="status">
      <strong>{result.fits ? "Ağ sınırları ayrılan alana sığıyor." : "Ağ sınırları ayrılan alanı aşıyor."}</strong>
      <ul>{result.axes.map(({ axis, required, difference, fits }) => <li key={axis}>
        {LABEL[axis]}: dış ölçü {f.format(required)} mm; {fits
          ? `kalan pay ${f.format(Math.max(0, difference))} mm` : `eksik pay ${f.format(-difference)} mm`}.
      </li>)}</ul>
    </div>}
  </section>;
}
