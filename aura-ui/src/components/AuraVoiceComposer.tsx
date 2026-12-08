import { useId, useState, type Ref } from "react";
import { COMPOSER_TEXT_LIMIT, composerSubmitKey } from "../voice/reviewTranscript";
import {
  ASTRAL_LOCAL_DRAFT_LIMIT, astralDraftCanInsert, astralDraftCanSubmit, astralDraftOverflow,
} from "./astralDraftLimits";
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
  const [rejected, setRejected] = useState<{mode:typeof mode; value:string} | null>(null);
  const hasSceneHelp = mode === "task" && sceneOpen;
  const overflow = astralDraftOverflow(value);
  const rejectedHere = rejected?.mode === mode && rejected.value === value;
  const warning = rejectedHere
    ? "Bu metin taslağa sığmadığı için eklenmedi. Önceki taslak değişmedi."
    : overflow ? `Gönderme sınırı ${format.format(COMPOSER_TEXT_LIMIT)} karakter. Metnin tamamı taslakta; göndermek için kısalt.` : "";
  const describedBy = "aura-composer-key-help" + (hasSceneHelp ? " aura-scene-command-help" : "") + (warning ? " " + notice : "") + (extraHelp ? " " + extraHelp : "");
  return <div className="astral-command-editor" hidden={!active}>
    <textarea rows={2} ref={inputRef} aria-label={mode === "chat" ? "AURA sohbet mesajı" : "AURA görev taslağı"}
      aria-describedby={describedBy} aria-invalid={overflow ? true : undefined}
      value={value}
      maxLength={ASTRAL_LOCAL_DRAFT_LIMIT}
      onPaste={event => {
        const input = event.currentTarget;
        const text = event.clipboardData.getData("text/plain");
        if (!astralDraftCanInsert(input.value, text, input.selectionStart, input.selectionEnd)) {
          event.preventDefault();
          setRejected({mode,value});
        }
      }}
      onDrop={event => {
        const text = event.dataTransfer.getData("text/plain");
        // Drop caret isn't known until the browser inserts at the pointer. Use
        // the conservative bound rather than allow a partial long text drop.
        if (text && !astralDraftCanInsert(value, text, 0, 0)) {
          event.preventDefault();
          setRejected({mode,value});
        }
      }}
      onKeyDown={event => {
        if (!composerSubmitKey(event.nativeEvent)) return;
        event.preventDefault();
        if (active && !blocked && astralDraftCanSubmit(event.currentTarget.value)) event.currentTarget.form?.requestSubmit();
      }}
      onChange={event => { setRejected(null); onChange(event.currentTarget.value); }}
      placeholder={mode === "chat" ? "AURA’ya bir şey söyle…" : hasSceneHelp ? "Örnek: Parçaları ayır" : "AURA ne yapsın?"}
      disabled={blocked}
    />
    <p id={notice} className="astral-draft-notice" data-visible={Boolean(warning)} role="status">{warning}</p>
    {overflow > 0 && <p className="astral-draft-overflow" aria-hidden="true">{format.format(overflow)} karakter fazla</p>}
  </div>;
}
