import { useState } from "react";
import { previewLampPlanes } from "./lampSectionProfile";
import { lampRenderStyle, lampSceneKey, type LampSceneState } from "./lampDesign";

const format = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 }).format(value);

export function LampSectionResult({ rows }: { rows: NonNullable<ReturnType<typeof previewLampPlanes>> }) {
  const max = Math.max(...rows.flatMap(row => row.profile.points.flatMap(point => point.map(Math.abs)))) + .04;
  return <div role="status">
    {rows.map(({ id, name, y, profile }) => <figure key={id}>
      <svg width="112" height="112" viewBox={`${-max} ${-max} ${2 * max} ${2 * max}`} role="img"
        aria-label={`${name} yatay kesit çizgisi`}>
        <polygon points={profile.points.map(([x, z]) => `${x},${-z}`).join(" ")} fill="none" stroke="currentColor"
          strokeWidth=".015" />
      </svg>
      <figcaption>{name}: Y = {format(y)} · {format(profile.width)} × {format(profile.depth)} model birimi
        · Alan: {format(profile.area)} kare model birimi</figcaption>
    </figure>)}
  </div>;
}

export default function LampHorizontalSection({ target, blocked, lampSceneState }: { target: string; blocked: boolean; lampSceneState?: LampSceneState }) {
  const [result, setResult] = useState<{ target: string; rows: ReturnType<typeof previewLampPlanes> } | null>(null);
  const geometryKey = lampSceneState ? lampSceneKey(lampSceneState) : target;
  const separated = lampRenderStyle(target, lampSceneState).separated;
  const visible = !blocked && !separated && result?.target === geometryKey ? result : null;
  return <section aria-label="Masa lambası yatay kesitleri">
    <button className="astral-pill" type="button" disabled={blocked || separated} onClick={() => {
      if (!blocked && !separated) setResult({ target: geometryKey, rows: previewLampPlanes(target, lampSceneState) });
    }}>Üç yatay kesiti ölç</button>
    <p>{separated ? "Kesit için parçaları birleştir." : "Üç sabit düzlem, mevcut modelin üçgen ağını keser. Ölçüler fiziksel değil, model birimindedir."}</p>
    {visible?.rows ? <LampSectionResult rows={visible.rows} /> : visible &&
      <p role="status">Bu kesitte tek bir kapalı dış çizgi bulunamadı. Çoklu, açık, kesişen veya tepeye denk gelen çizgiler ölçülmez.</p>}
  </section>;
}
