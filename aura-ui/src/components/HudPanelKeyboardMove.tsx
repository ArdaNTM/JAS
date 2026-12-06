import { useId, useRef, useState } from "react";

const DIRECTIONS: ReadonlyMap<string, PanelDirection> = new Map([
  ["ArrowLeft", "left"], ["ArrowRight", "right"], ["ArrowUp", "up"], ["ArrowDown", "down"],
]);
export type PanelDirection = "left" | "right" | "up" | "down";
export type PanelMoveResult = "moved" | "edge" | "unavailable";

export default function HudPanelKeyboardMove({ title, move }: {
  title: string;
  move: (direction: PanelDirection, fine: boolean) => Promise<PanelMoveResult> | undefined;
}) {
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState("");
  const busy = useRef(false);
  const generation = useRef(0);
  const hint = useId();
  function setMode(enabled: boolean) {
    generation.current++;
    setActive(enabled);
    setMessage("");
  }

  return <div className="hud-panel-keyboard" onPointerDown={event => event.stopPropagation()}>
    <button type="button" aria-pressed={active} aria-describedby={hint}
      aria-label={`Klavye ile taşı: ${title}`}
      onClick={() => setMode(!active)} onBlur={() => setMode(false)}
      onKeyDown={event => {
        if (!active) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setMode(false);
          return;
        }
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const direction = DIRECTIONS.get(event.key);
        if (!direction) return;
        event.preventDefault();
        event.stopPropagation();
        if (busy.current) return;
        busy.current = true;
        const current = generation.current;
        const fine = event.shiftKey;
        void Promise.resolve().then(() => current === generation.current ? move(direction, fine) : undefined).then(result => {
          if (current !== generation.current) return;
          setMessage(result === "edge" ? "Ekran sınırına ulaşıldı."
            : result === "moved" ? "" : "Panel şu anda taşınamıyor.");
        }).catch(() => {
          if (current === generation.current) setMessage("Panel şu anda taşınamıyor.");
        }).finally(() => { busy.current = false; });
      }}>Klavye ile taşı</button>
    <small id={hint} className={active ? "hud-panel-keyboard-hint" : "sr-only"}>
      Ok tuşlarıyla taşı. Shift ile daha küçük adım at. Esc veya Tab ile bırak.
    </small>
    {active && <small className="hud-panel-keyboard-hint" role="status">{message}</small>}
  </div>;
}
