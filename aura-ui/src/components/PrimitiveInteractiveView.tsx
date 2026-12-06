import { useMemo, useState } from "react";
import { projectLocalParts } from "../spatial/localGlbPreview";
import type { PrimitivePlan } from "../spatial/localPrimitivePlan";
import { appliedPrimitiveWireframes, type PrimitiveWireframe } from "../spatial/primitiveInteractiveView";

export function PrimitiveWireframeSvg({ meshes, yaw, pitch, selected }: {
  meshes: readonly PrimitiveWireframe[]; yaw: number; pitch: number; selected: string;
}) {
  const paths = useMemo(() => projectLocalParts(meshes, yaw, pitch), [meshes, yaw, pitch]);
  return <svg viewBox="0 0 320 200" role="img" aria-label="Uygulanan modelin üç boyutlu tel kafesi"
    className="w-full max-w-lg rounded bg-slate-950 text-cyan-300">
    {meshes.map((mesh, i) => <path key={mesh.id} d={paths[i]} data-part-id={mesh.id}
      fill="none" stroke="currentColor" strokeWidth={selected === mesh.id ? "1.25" : "0.65"}
      opacity={selected && selected !== mesh.id ? "0.25" : "1"} />)}
  </svg>;
}

export function AppliedSceneViewer({ parts }: { parts: PrimitivePlan }) {
  const meshes = useMemo(() => appliedPrimitiveWireframes(parts), [parts]);
  const [picked, setPicked] = useState<{ parts: PrimitivePlan; id: string } | null>(null);
  const selected = picked?.parts === parts ? picked.id : "";
  const [yaw, setYaw] = useState(30);
  const [pitch, setPitch] = useState(20);

  return <>
    <p>Bu görünüm yalnız uygulanan modeli gösterir. Döndürme ve parça vurgusu ölçüleri değiştirmez. Malzeme ve doku gösterilmez.</p>
    <label className="block">Vurgulanacak parça
      <select className="ml-2 max-w-full" value={selected} onChange={event => setPicked({ parts, id: event.currentTarget.value })}>
        <option value="">Tüm parçalar</option>
        {meshes.map(mesh => <option key={mesh.id} value={mesh.id}>{mesh.label}</option>)}
      </select>
    </label>
    <PrimitiveWireframeSvg meshes={meshes} yaw={yaw} pitch={pitch} selected={selected} />
    <label className="block">Yatay döndürme: {yaw}°
      <input type="range" min={-180} max={180} value={yaw} className="ml-2"
        onChange={event => setYaw(event.currentTarget.valueAsNumber)} />
    </label>
    <label className="block">Dikey eğim: {pitch}°
      <input type="range" min={-90} max={90} value={pitch} className="ml-2"
        onChange={event => setPitch(event.currentTarget.valueAsNumber)} />
    </label>
    <button type="button" className="astral-pill" onClick={() => { setYaw(30); setPitch(20); setPicked(null); }}>Bakışı sıfırla</button>
  </>;
}

export default function PrimitiveInteractiveView({ parts }: { parts: PrimitivePlan }) {
  const [open, setOpen] = useState(false);
  return <details className="space-y-2 rounded border border-cyan-900 p-2"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer">Uygulanan modeli 3B incele</summary>
    {open && <AppliedSceneViewer parts={parts} />}
  </details>;
}
