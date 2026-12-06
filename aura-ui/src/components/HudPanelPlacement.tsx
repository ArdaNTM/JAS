import { useId, useRef, useState } from "react";

export type PlacementAction = "reset" | "undo";
export type PlacementResult = "changed" | "unchanged" | "unavailable";

export default function HudPanelPlacement({ title, canUndo, change }: {
  title: string; canUndo: boolean;
  change: (action: PlacementAction) => Promise<PlacementResult> | undefined;
}) {
  const [message, setMessage] = useState("");
  const busy = useRef(false);
  const reset = useRef<HTMLButtonElement>(null);
  const status = useId();
  async function apply(action: PlacementAction) {
    if (busy.current) return;
    busy.current = true;
    try {
      const result = await change(action);
      setMessage(result === "changed" ? (action === "reset" ? "Panel bu ekrandaki başlangıç konumuna döndü."
        : "Panelin önceki konumu geri geldi.") : result === "unchanged"
        ? "Panel zaten bu konumda." : "Panel konumu şu anda değiştirilemiyor.");
    } catch { setMessage("Panel konumu şu anda değiştirilemiyor."); }
    finally { busy.current = false; }
  }

  return <div className="hud-placement-actions" role="group" aria-label={`Panel konumu: ${title}`}>
    <div>
      <button ref={reset} type="button" aria-describedby={status} onClick={() => void apply("reset")}>Konumu sıfırla</button>
      <button type="button" aria-describedby={status} aria-disabled={!canUndo} title="Bu ekrandaki son taşıma veya sıfırlamayı geri al"
        onClick={() => {
          if (!canUndo || busy.current) return;
          reset.current?.focus();
          void apply("undo");
        }}>Konumu geri al</button>
    </div>
    <small id={status} role="status">{message}</small>
  </div>;
}
