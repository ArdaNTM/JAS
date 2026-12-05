import type { Ref } from "react";
import { COMPOSER_TEXT_LIMIT, composerSubmitKey } from "../voice/reviewTranscript";

/** Both the editor and form submission see the same reviewed multiline draft. */
export default function AuraVoiceComposer({ value, mode, sceneOpen, blocked, onChange, inputRef }: {
  value: string;
  mode: "chat" | "task";
  sceneOpen: boolean;
  blocked: boolean;
  onChange: (value: string) => void;
  inputRef: Ref<HTMLTextAreaElement>;
}) {
  const hasSceneHelp = mode === "task" && sceneOpen;
  return <textarea rows={2} ref={inputRef} aria-label={mode === "chat" ? "AURA sohbet mesajı" : "AURA görev taslağı"}
    aria-describedby={hasSceneHelp ? "aura-composer-key-help aura-scene-command-help" : "aura-composer-key-help"}
    value={value}
    maxLength={COMPOSER_TEXT_LIMIT}
    onKeyDown={event => {
      if (!composerSubmitKey(event.nativeEvent)) return;
      event.preventDefault();
      const text = event.currentTarget.value.trim();
      if (!blocked && text.length > 0 && text.length <= COMPOSER_TEXT_LIMIT) {
        event.currentTarget.form?.requestSubmit();
      }
    }}
    onChange={event => onChange(event.currentTarget.value)}
    placeholder={mode === "chat" ? "AURA’ya bir şey söyle…" : hasSceneHelp ? "Örnek: Parçaları ayır" : "AURA ne yapsın?"}
    disabled={blocked}
  />;
}
