import type { ReplayRetryPreview } from "../voice/useSpeechReplay";

export default function SpeechReplayRetryOptions({ preview, continuing, disabled, onRetry, onRetryOne, onDiscard }: {
  preview: ReplayRetryPreview;
  continuing: boolean;
  disabled: boolean;
  onRetry: () => void;
  onRetryOne: () => void;
  onDiscard: () => void;
}) {
  return <section className="astral-card" aria-label="Seslendirmeye devam etme seçenekleri">
    <p>{preview.paused ? "Bekleyen bölüm" : "Yeniden denenebilecek bölüm"} {preview.number}</p>
    <blockquote className="text-xs break-words">{preview.text}</blockquote>
    {!preview.paused && preview.hasFollowing &&
      <button type="button" className="astral-pill" disabled={disabled}
        onClick={() => { if (!disabled) onRetryOne(); }}>Yalnız bu bölümü yeniden dene</button>}
    <button type="button" className="astral-pill" disabled={disabled} onClick={() => { if (!disabled) onRetry(); }}>
      {preview.paused ? "Sonraki bölümden devam et"
        : continuing ? "Kaldığı bölümden yeniden dene" : "Seslendirmeyi yeniden dene"}
    </button>
    {preview.paused && <button type="button" className="astral-pill" onClick={onDiscard}>Kalan bölümleri bırak</button>}
  </section>;
}
