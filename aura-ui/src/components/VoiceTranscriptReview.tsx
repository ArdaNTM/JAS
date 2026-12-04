import TranscriptTaskReview from "./TranscriptTaskReview";
import { voiceHudShortcut, type ReviewedTranscript, type VoiceHudShortcut } from "../voice/reviewTranscript";

const CAPTURE_LABELS = {
  microphone: "Mikrofon",
  continuous: "Sürekli dinleme",
  "full-duplex": "Çift yönlü ses",
};

const SHORTCUT_LABELS = {
  status: "Sistem durumunu göster",
  capabilities: "Yetenek merkezini aç",
  hud: "Ana ekrana dön",
};

export default function VoiceTranscriptReview({ pending, blocked, onChat, onTask, onDiscard, onShortcut }: {
  pending: ReviewedTranscript;
  blocked: boolean;
  onChat: () => void;
  onTask: () => void;
  onDiscard: () => void;
  onShortcut: (shortcut: VoiceHudShortcut) => void;
}) {
  const shortcut = voiceHudShortcut(pending.text);
  return (
    <section className="astral-card" aria-label="Ses metnini incele">
      <h3>Ses metnini kontrol et</h3>
      <div role="status">{CAPTURE_LABELS[pending.source]} · Henüz gönderilmedi</div>
      <p className="max-h-28 overflow-auto whitespace-pre-wrap break-words">{pending.text}</p>
      <p>Sohbeti veya görevi seç. Yazdıkların kaybolmaz.</p>
      <div className="astral-chips">
        <button type="button" className="astral-pill" disabled={blocked} onClick={onChat}>
          Sohbete ekle
        </button>
        <button type="button" className="astral-pill" disabled={blocked} onClick={onTask}>
          Görev taslağına ekle
        </button>
        {shortcut && <button type="button" className="astral-pill" disabled={blocked} onClick={() => onShortcut(shortcut)}>
          Yerel kısayol: {SHORTCUT_LABELS[shortcut]}
        </button>}
        <button type="button" className="astral-pill" onClick={onDiscard}>Ses metnini bırak</button>
      </div>
      {!blocked && <details>
        <summary className="cursor-pointer">Görev ifadelerini ayıkla</summary>
        <TranscriptTaskReview text={pending.text} />
      </details>}
    </section>
  );
}
