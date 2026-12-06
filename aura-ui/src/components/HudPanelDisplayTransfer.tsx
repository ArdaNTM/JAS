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
  const [choice, setChoice] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const target = topology.targets.find(item => String(item.id) === choice);
  async function submit(destination: Target) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    announce("");
    let result: TransferResult | undefined;
    try { result = await move(destination.id, topology.revision); } catch { /* announce unavailable */ }
    if (result === "stale") setChoice("");
    announce(result === "moved" ? `${title} paneli taşındı: ${label(destination)}.`
      : result === "stale" ? "Ekran düzeni değişti. Hedef ekranı yeniden seç."
      : "Panel şu anda başka bir ekrana taşınamıyor.");
    busy.current = false;
    setPending(false);
  }
  return <form className="hud-placement-actions" aria-label={`Ekran seçimi: ${title}`}
    onSubmit={event => {
      event.preventDefault();
      if (target) void submit(target);
    }}>
    <label htmlFor={id}>Hedef ekran</label>
    <select id={id} value={choice} disabled={pending} onChange={event => setChoice(event.currentTarget.value)}>
      <option value="">Ekran seçin</option>
      {topology.targets.map(item => <option key={item.id} value={item.id}>{label(item)}</option>)}
    </select>
    <button type="submit" disabled={!target || pending}>Seçilen ekrana taşı</button>
  </form>;
}
