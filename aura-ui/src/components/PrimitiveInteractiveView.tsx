import { useMemo, useRef, useState } from "react";
import { projectLocalVertices, triangleSvgPath } from "../spatial/localGlbPreview";
import { completeViewportPick, type ViewportPress, type ViewportPick } from "../spatial/primitiveViewportPick";
import type { PrimitivePlan } from "../spatial/localPrimitivePlan";
import { appliedPrimitiveWireframes, type PrimitiveWireframe } from "../spatial/primitiveInteractiveView";

export function PrimitiveWireframeSvg({ meshes, yaw, pitch, selected, onPick }: {
  meshes: readonly PrimitiveWireframe[]; yaw: number; pitch: number; selected: string; onPick?: (pick: ViewportPick) => void;
}) {
  const projected = useMemo(() => projectLocalVertices(meshes, yaw, pitch).map((points, i) => ({ id: meshes[i].id, points })), [meshes, yaw, pitch]);
  const paths = useMemo(() => projected.map(part => triangleSvgPath(part.points)), [projected]);
  const press = useRef<ViewportPress | null>(null);
  return <svg viewBox="0 0 320 200" role="img" aria-label="Uygulanan modelin üç boyutlu tel kafesi"
    className="w-full max-w-lg rounded bg-slate-950 text-cyan-300"
    onPointerDown={event => {
      if (onPick && event.button === 0 && event.isPrimary) {
        press.current = { projection: projected, pointerId: event.pointerId, point: [event.clientX, event.clientY] };
      }
    }}
    onPointerUp={event => {
      if (!onPick || press.current?.pointerId !== event.pointerId) return;
      const start = press.current;
      press.current = null;
      onPick(completeViewportPick(start, projected, event.pointerId, event.currentTarget.getScreenCTM(),
        [event.clientX, event.clientY]));
    }}
    onPointerCancel={event => { if (press.current?.pointerId === event.pointerId) press.current = null; }}
    onPointerLeave={event => { if (press.current?.pointerId === event.pointerId) press.current = null; }}>
    {meshes.map((mesh, i) => <path key={mesh.id} d={paths[i]} data-part-id={mesh.id}
      fill="none" stroke="currentColor" strokeWidth={selected === mesh.id ? "1.25" : "0.65"}
      opacity={selected && selected !== mesh.id ? "0.25" : "1"} />)}
  </svg>;
}

export function AppliedSceneViewer({ parts }: { parts: PrimitivePlan }) {
  const meshes = useMemo(() => appliedPrimitiveWireframes(parts), [parts]);
  const [picked, setPicked] = useState<{ parts: PrimitivePlan; id: string } | null>(null);
  const selected = picked?.parts === parts ? picked.id : "";
  const [ambiguity, setAmbiguity] = useState<PrimitivePlan | null>(null);
  const [yaw, setYaw] = useState(30);
  const [pitch, setPitch] = useState(20);

  return <>
    <p>Bu görünüm yalnız uygulanan modeli gösterir. Döndürme ve parça vurgusu ölçüleri değiştirmez. Malzeme ve doku gösterilmez. Bir çizgiye tıkla veya listeden bir parça seç.</p>
    <label className="block">Vurgulanacak parça
      <select className="ml-2 max-w-full" value={selected} onChange={event => { setPicked({ parts, id: event.currentTarget.value }); setAmbiguity(null); }}>
        <option value="">Tüm parçalar</option>
        {meshes.map(mesh => <option key={mesh.id} value={mesh.id}>{mesh.label}</option>)}
      </select>
    </label>
    <PrimitiveWireframeSvg meshes={meshes} yaw={yaw} pitch={pitch} selected={selected} onPick={pick => {
      setAmbiguity(pick.kind === "ambiguous" ? parts : null);
      if (pick.kind === "part") setPicked({ parts, id: pick.id });
    }} />
    <p role="status">{ambiguity === parts ? "Çizgiler üst üste geliyor. Parçayı listeden seç veya görünümü döndür." : ""}</p>
    <label className="block">Yatay döndürme: {yaw}°
      <input type="range" min={-180} max={180} value={yaw} className="ml-2"
        onChange={event => { setYaw(event.currentTarget.valueAsNumber); setAmbiguity(null); }} />
    </label>
    <label className="block">Dikey eğim: {pitch}°
      <input type="range" min={-90} max={90} value={pitch} className="ml-2"
        onChange={event => { setPitch(event.currentTarget.valueAsNumber); setAmbiguity(null); }} />
    </label>
    <button type="button" className="astral-pill" onClick={() => { setYaw(30); setPitch(20); setPicked(null); setAmbiguity(null); }}>Bakışı sıfırla</button>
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
