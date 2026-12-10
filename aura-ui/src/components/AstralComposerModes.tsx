import { useId, useRef, type KeyboardEvent } from "react";
import "./astral-composer-modes.css";

const modes = [
  { id: "chat", label: "Sohbet", pending: "Gönderilmemiş sohbet taslağı var." },
  { id: "task", label: "Görev / 3B", pending: "Gönderilmemiş görev taslağı var." },
] as const;
type Mode = typeof modes[number]["id"];

/** Only the two mode controls own these keys. The editors keep native caret keys. */
export default function AstralComposerModes({ mode, pending, onSelect }: {
  mode: Mode;
  pending: Record<Mode, boolean>;
  onSelect: (mode: Mode) => void;
}) {
  const identity = useId();
  const buttons = useRef<Partial<Record<Mode, HTMLButtonElement>>>({});
  function chooseFromKey(event: KeyboardEvent<HTMLButtonElement>, current: Mode) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
    let next: Mode;
    if (event.key === "Home") next = "chat";
    else if (event.key === "End") next = "task";
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") next = current === "chat" ? "task" : "chat";
    else return;
    event.preventDefault();
    buttons.current[next]?.focus({ preventScroll: true });
    onSelect(next);
  }
  return <div className="astral-chips astral-writer-modes" role="group"
    aria-label="AURA ile ne yapmak istiyorsun?" aria-describedby={identity + "-keys"}>
    <span id={identity + "-keys"} className="sr-only">
      Yazı alanını sol ve sağ ok tuşlarıyla değiştirebilirsin.
    </span>
    {modes.map(choice => {
      const queued = pending[choice.id];
      const detail = identity + "-" + choice.id;
      return <button key={choice.id} type="button" className="astral-pill"
        ref={node => {
          if (node) buttons.current[choice.id] = node;
          else delete buttons.current[choice.id];
        }}
        aria-pressed={mode === choice.id}
        aria-labelledby={detail + "-label"}
        aria-describedby={queued ? detail : undefined}
        onClick={() => onSelect(choice.id)}
        onKeyDown={event => chooseFromKey(event, choice.id)}>
        <span id={detail + "-label"}>{choice.label}</span>
        {queued && <>
          <span className="astral-writer-draft-marker" aria-hidden="true">Taslak</span>
          <span className="sr-only" id={detail}>{choice.pending}</span>
        </>}
      </button>;
    })}
  </div>;
}
