import { useMemo, useState } from "react";
import type { Material, BufferGeometry, Mesh } from "three";
import { makeCreativeScene } from "./creativeScenes";
import type { DeskSide } from "./officeDeskRevision";
import { projectRoomView, readRoomProjection, ROOM_VIEWS, type RoomGroupId, type RoomProjection, type RoomView } from "./roomProjection";

const labels: Record<RoomView, string> = { front: "Ön", side: "Sağ yan", top: "Üst" };
const axisNames: Record<RoomView, string> = { front: "X × Y", side: "Z × Y", top: "X × Z" };
const color: Record<RoomGroupId, string> = {
  "oda-zemin": "#9cced5", "oda-duvar": "#80bafa", "oda-mobilya": "#efbc6c", "oda-aydinlatma": "#aed78d",
};
const fmt = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 3 });

function capture(target: string, side: DeskSide) {
  const authored = makeCreativeScene("room-v1", target, undefined, undefined, undefined, side);
  try { return readRoomProjection(authored); }
  finally {
    const geometries = new Set<BufferGeometry>(), materials = new Set<Material>();
    authored.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      geometries.add(mesh.geometry);
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m);
    });
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(material => material.dispose());
  }
}

export function RoomProjectionControls({ snapshot, view, group, onView, onGroup }: {
  snapshot: RoomProjection; view: RoomView; group: RoomGroupId | ""; onView: (view: RoomView) => void; onGroup: (group: RoomGroupId | "") => void;
}) {
  const viewData = useMemo(() => projectRoomView(snapshot, view), [snapshot, view]);
  const { x, y, width, height } = viewData, margin = Math.max(width, height) * .06;
  return <section aria-label="Odanın dik görünüşleri">
    <div role="group" aria-label="Dik bakış yönü">
      {ROOM_VIEWS.map(direction => <button key={direction} className="astral-pill" type="button" aria-pressed={direction === view}
        onClick={() => onView(direction)}>{labels[direction]} görünüş</button>)}
    </div>
    <p role="status">{labels[view]} görünüş ({axisNames[view]}): {fmt(width)} × {fmt(height)} model birimi.</p>
    <svg viewBox={[x - margin, y - margin, width + margin * 2, height + margin * 2].join(" ")}
      width="320" height="180" role="img" aria-label={labels[view] + " görünüşün parça zarfları"}>
      {viewData.shapes.map(shape => <polyline key={shape.id} data-room-group={shape.group}
        points={[...shape.outline, shape.outline[0]].map(p => p.join(",")).join(" ")}
        vectorEffect="non-scaling-stroke" fill="none" stroke={color[shape.group]}
        opacity={!group || shape.group === group ? .85 : .14} />)}
    </svg>
    <label>Çizimde öne çıkar
      <select value={group} onChange={event => {
        const value = event.currentTarget.value;
        onGroup(snapshot.counts.find(entry => entry.id === value)?.id ?? "");
      }}>
        <option value="">Tüm gruplar</option>
        {snapshot.counts.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
      </select>
    </label>
    <p>{snapshot.counts.length} grup, toplam {snapshot.meshCount} ağ. Odanın birleşik X × Y × Z sınırı: {snapshot.dimensions.map(fmt).join(" × ")}.</p>
    <ul>{snapshot.counts.map(entry => <li key={entry.id}>{entry.label}: {entry.count} ağ</li>)}</ul>
    <p>Her ağın köşelerinden hesaplanan dik izdüşüm zarfı. Zarflar örtüşebilir; çizim görünür yüzleri veya gerçek dünya ölçeğini doğrulamaz.</p>
  </section>;
}

export default function RoomProjectionReview({ target, deskSide }: { target: string; deskSide: DeskSide }) {
  const snapshot = useMemo(() => capture(target, deskSide), [target, deskSide]);
  const [view, setView] = useState<RoomView>("front");
  const [group, setGroup] = useState<RoomGroupId | "">("");
  if (!snapshot) return <p role="status">Bu odadan geçerli bir dik görünüş hazırlanamadı.</p>;
  return <RoomProjectionControls snapshot={snapshot} view={view} group={group} onView={setView} onGroup={setGroup} />;
}
