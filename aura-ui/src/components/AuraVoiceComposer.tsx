import { useId, useState, type Ref } from "react";
import { COMPOSER_TEXT_LIMIT, composerSubmitKey } from "../voice/reviewTranscript";
import {
  ASTRAL_LOCAL_DRAFT_LIMIT, astralDraftCanInsert, astralDraftCanSubmit, astralDraftOverflow,
} from "./astralDraftLimits";
import { historyKey, type DraftHistoryStep } from "./astralDraftHistory";
import { useAstralDraftHistory } from "./useAstralDraftHistory";
import "./astral-command-editor.css";

const format = new Intl.NumberFormat("tr-TR");

/** Both the editor and form submission see the same reviewed multiline draft. */
export default function AuraVoiceComposer({ value, mode, active, sceneOpen, blocked, onChange, inputRef, extraHelp }: {
  value: string;
  mode: "chat" | "task";
  active: boolean;
  sceneOpen: boolean;
  blocked: boolean;
  onChange: (value: string) => void;
  inputRef: Ref<HTMLTextAreaElement>;
  extraHelp?: string;
}) {
  const notice = useId();
  const busyNotice = notice + "-blocked";
  const [rejected, setRejected] = useState<{mode:typeof mode; value:string} | null>(null);
  const history = useAstralDraftHistory({ value, active, blocked, inputRef, onEdit: value => {
    setRejected(null);
    onChange(value);
  } });
  function stepFromButton(step: DraftHistoryStep) {
    const editor = history.localRef.current;
    if (!active || blocked || !editor) return;
    editor.focus({ preventScroll: true });
    history.step(step, editor);
  }
  const hasSceneHelp = mode === "task" && sceneOpen;
  const overflow = astralDraftOverflow(value);
  const rejectedHere = rejected?.mode === mode && rejected.value === value;
  const warning = rejectedHere
    ? "Bu metin taslağa sığmadığı için eklenmedi. Önceki taslak değişmedi."
    : overflow ? `Gönderme sınırı ${format.format(COMPOSER_TEXT_LIMIT)} karakter. Metnin tamamı taslakta; göndermek için kısalt.` : "";
  const describedBy = "aura-composer-key-help" + (hasSceneHelp ? " aura-scene-command-help" : "") + (warning ? " " + notice : "")
    + (blocked ? " " + busyNotice : "") + (extraHelp ? " " + extraHelp : "");
  return <div className="astral-command-editor" hidden={!active}>
    <textarea rows={2} ref={history.localRef} aria-label={mode === "chat" ? "AURA sohbet mesajı" : "AURA görev taslağı"}
      aria-describedby={describedBy} aria-invalid={overflow ? true : undefined}
      value={value}
      maxLength={ASTRAL_LOCAL_DRAFT_LIMIT}
      onPaste={event => {
        if (blocked) {
          event.preventDefault();
          return;
        }
        const input = event.currentTarget;
        const text = event.clipboardData.getData("text/plain");
        if (!astralDraftCanInsert(input.value, text, input.selectionStart, input.selectionEnd)) {
          event.preventDefault();
          setRejected({mode,value});
        }
      }}
      onDrop={event => {
        if (blocked) {
          event.preventDefault();
          return;
        }
        const text = event.dataTransfer.getData("text/plain");
        // Drop caret isn't known until the browser inserts at the pointer. Use
        // the conservative bound rather than allow a partial long text drop.
        if (text && !astralDraftCanInsert(value, text, 0, 0)) {
          event.preventDefault();
          setRejected({mode,value});
        }
      }}
      onKeyDown={event => {
        const step = historyKey(event.nativeEvent);
        if (step) {
          event.preventDefault();
          history.step(step, event.currentTarget);
          return;
        }
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", "Tab"].includes(event.key)) {
          history.pauseGrouping();
        }
        if (!composerSubmitKey(event.nativeEvent)) return;
        event.preventDefault();
        if (active && !blocked && astralDraftCanSubmit(event.currentTarget.value)) event.currentTarget.form?.requestSubmit();
      }}
      onPointerDown={history.pauseGrouping}
      onFocus={history.pauseGrouping}
      onCompositionStart={event => history.startComposition(event.currentTarget)}
      onCompositionEnd={event => history.endComposition(event.currentTarget, event.timeStamp)}
      onChange={event => history.acceptInput(event.currentTarget, event.nativeEvent as InputEvent)}
      placeholder={mode === "chat" ? "AURA’ya bir şey söyle…" : hasSceneHelp ? "Örnek: Parçaları ayır" : "AURA ne yapsın?"}
      // Disabled textareas eject keyboard focus on send. Read-only preserves
      // Escape, navigation and selection while still preventing any edit.
      readOnly={blocked}
    />
    {blocked && <span id={busyNotice} className="sr-only">İşlem sürüyor. Taslağını henüz düzenleyemezsin. Escape ile yazı panelini gizleyebilirsin.</span>}
    {(history.available.undo || history.available.redo) && (
      <div className="astral-draft-history" role="group" aria-label="Bu taslağın düzenleme geçmişi">
        <button type="button" className="astral-pill" disabled={blocked || !history.available.undo}
          aria-keyshortcuts="Control+Z Meta+Z" onClick={() => stepFromButton("undo")}>Geri al</button>
        <button type="button" className="astral-pill" disabled={blocked || !history.available.redo}
          aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z" onClick={() => stepFromButton("redo")}>Yinele</button>
      </div>
    )}
    <p id={notice} className="astral-draft-notice" data-visible={Boolean(warning)} role="status">{warning}</p>
    {overflow > 0 && <p className="astral-draft-overflow" aria-hidden="true">{format.format(overflow)} karakter fazla</p>}
  </div>;
}
