import { useId, useRef, useState } from "react";

type Target = { id: number; index: number; total: number; primary: boolean };
export type PlacementTopology = { revision: number; targets: readonly Target[] };
export type TransferResult = "moved" | "stale" | "unavailable";
const label = (target: Target) => `${target.primary ? "Ana ekran" : "Ek ekran"} · ${target.index}/${target.total}`;

export default function HudPanelDisplayTransfer({ title, topology, move, announce }: {
  title: string;
  topology: PlacementTopology;
  move: (target: number, revision: number) => Promise<TransferResult> | undefined;
  announce: (message: string) => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState<{ id: string; revision: number } | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  // Keep the select mounted when monitors change so the native keyboard focus
  // stays on the same panel. A choice is valid only for the topology that offered it.
  const layoutChanged = choice !== null && choice.revision !== topology.revision;
  const target = layoutChanged ? undefined : topology.targets.find(item => String(item.id) === choice?.id);
  async function submit(destination: Target) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    announce("");
    let result: TransferResult | undefined;
    try { result = await move(destination.id, topology.revision); } catch { /* announce unavailable */ }
    if (result === "stale") setChoice(null);
    announce(result === "moved" ? `${title} paneli taşındı: ${label(destination)}.`
      : result === "stale" ? "Ekran düzeni değişti. Hedef ekranı yeniden seç."
      : "Panel şu anda başka bir ekrana taşınamıyor.");
    busy.current = false;
    setPending(false);
  }
  return <form className="hud-placement-actions" aria-label={`Ekran seçimi: ${title}`}
    onSubmit={event => {
      event.preventDefault();
      if (target && !busy.current) void submit(target);
    }}>
    <label htmlFor={id}>Hedef ekran</label>
    <select id={id} value={target?.id ?? ""} aria-disabled={pending || !topology.targets.length}
      aria-describedby={layoutChanged || !topology.targets.length ? `${id}-layout` : undefined}
      onChange={event => {
        if (busy.current) return;
        const id = event.currentTarget.value;
        setChoice(topology.targets.some(item => String(item.id) === id) ? { id, revision: topology.revision } : null);
      }}>
      <option value="">{topology.targets.length ? "Ekran seçin" : "Başka ekran yok"}</option>
      {topology.targets.map(item => <option key={item.id} value={item.id}>{label(item)}</option>)}
    </select>
    <button type="submit" aria-disabled={!target || pending}>Seçilen ekrana taşı</button>
    <p id={`${id}-layout`} className="sr-only" role="status">{!topology.targets.length ? "Paneli taşımak için başka ekran yok."
      : layoutChanged ? "Ekran düzeni değişti. Hedef ekranı yeniden seç." : ""}</p>
  </form>;
}
