import { useState } from "react";
import { Mesh, type Material } from "three";
import { makeCreativeScene } from "./creativeScenes";
import { creativeSectionLevels, horizontalCreativeSection } from "./creativeSection";

export default function CreativeSectionPreview({ modelId, target }: {
  modelId: "lamp-v1" | "toy-robot-v1"; target: string;
}) {
  const [level, setLevel] = useState<number>(50);
  const [result, setResult] = useState<ReturnType<typeof horizontalCreativeSection> | undefined>();
  function compute() {
    const model = makeCreativeScene(modelId, target);
    try { setResult(horizontalCreativeSection(model, level)); }
    finally {
      const materials = new Set<Material>();
      model.traverse(object => {
        if (!(object instanceof Mesh)) return;
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
      });
      for (const material of materials) material.dispose();
    }
  }
  return <details>
    <summary>Yatay kesit önizlemesi</summary>
    <p>Birleşik dekoratif modelin X/Z düzlemindeki yüzey kesişimi. Üretim ölçüsü değildir, modeli ve dışa aktarılan dosyayı değiştirmez.</p>
    <label>Kesit yüksekliği <select value={level} onChange={event => {
      setLevel(Number(event.currentTarget.value)); setResult(undefined);
    }}>
      {creativeSectionLevels.map(option => <option key={option} value={option}>%{option}</option>)}
    </select></label>
    <button className="astral-pill" type="button" onClick={compute}>Kesiti göster</button>
    {result === null && <p role="status">Bu kesit hesaplanamadı.</p>}
    {result && (result.segments.length ? <svg viewBox={result.viewBox.join(" ")} width="160" height="130"
      role="img" aria-label={`Yatay kesit, tabandan toplam yüksekliğin yüzde ${level} noktası`}>
      <path d={result.segments.map(([x, z, endX, endZ]) => `M${x},${z}L${endX},${endZ}`).join("")}
        fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />
    </svg> : <p role="status">Bu yükseklikte kesişim bulunamadı.</p>)}
  </details>;
}
