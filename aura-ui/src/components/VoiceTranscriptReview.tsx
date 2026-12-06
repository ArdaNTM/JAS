import { useState } from "react";
import { parseShelfDimensionCommand, type ShelfDimensionCommand } from "../spatial/deskShelfCommand";
import { canonicalReviewedPrimitivePlan, scopeReviewedPrimitiveVoicePart, type ScopedPrimitiveVoicePart } from "../spatial/primitiveVoicePlan";
import type { PlanHistory } from "../spatial/localPrimitivePlan";
import TranscriptTaskReview from "./TranscriptTaskReview";
import { appendReviewedText, COMPOSER_TEXT_LIMIT, voiceHudShortcut, type ReviewedTranscript, type VoiceHudShortcut } from "../voice/reviewTranscript";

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

export default function VoiceTranscriptReview({ pending, blocked, chatDraft, taskDraft, onChat, onTask, onDiscard, onShortcut, onShelfPreview, onPrimitivePreview, primitiveRevisionBase, onPrimitivePartPreview }: {
  pending: ReviewedTranscript;
  blocked: boolean;
  chatDraft: string;
  taskDraft: string;
  onChat: (reviewed: string) => void;
  onTask: (reviewed: string) => void;
  onDiscard: () => void;
  onShortcut: (shortcut: VoiceHudShortcut) => void;
  onPrimitivePreview?: (reviewed: string) => void;
  onShelfPreview?: (edit: ShelfDimensionCommand) => void;
  primitiveRevisionBase?: PlanHistory | null;
  onPrimitivePartPreview?: (draft: ScopedPrimitiveVoicePart) => void;
}) {
  const [reviewed, setReviewed] = useState(pending.text);
  const hasText = Boolean(reviewed.trim());
  const chatFits = appendReviewedText(chatDraft, reviewed) !== null;
  const taskFits = appendReviewedText(taskDraft, reviewed) !== null;
  // Edited text belongs only to a composer, not the capture shortcut path.
  const shortcut = reviewed === pending.text ? voiceHudShortcut(pending.text) : null;
  const shelfEdit = onShelfPreview ? parseShelfDimensionCommand(reviewed) : null;
  const primitivePlanReady = onPrimitivePreview && canonicalReviewedPrimitivePlan(reviewed) !== null;
  const primitivePart = primitiveRevisionBase && onPrimitivePartPreview
    ? scopeReviewedPrimitiveVoicePart(primitiveRevisionBase, reviewed) : null;
  return (
    <section className="astral-card" aria-label="Ses metnini incele">
      <h3>Ses metnini kontrol et</h3>
      <div role="status">{CAPTURE_LABELS[pending.source]} · Henüz gönderilmedi</div>
      <label className="block">
        Algılanan metin
        <textarea className="block w-full rounded border border-cyan-900 bg-slate-950 p-2"
          rows={3} value={reviewed} maxLength={Math.max(COMPOSER_TEXT_LIMIT, pending.text.length)}
          onChange={event => setReviewed(event.currentTarget.value)} />
      </label>
      <p>Türkçe algılama hatalarını burada düzelt. Ekleme, mesajı veya görevi göndermez.</p>
      {hasText && (!chatFits || !taskFits) && <p role="status">
        {(!chatFits && !taskFits) ? "İki taslakta da" : !chatFits ? "Sohbet taslağında" : "Görev taslağında"} yeterli yer yok. Bu metni kısalt veya ilgili taslağı düzenle.
      </p>}
      <div className="astral-chips">
        <button type="button" className="astral-pill" disabled={blocked || !chatFits} onClick={() => onChat(reviewed)}>
          Sohbete ekle
        </button>
        <button type="button" className="astral-pill" disabled={blocked || !taskFits} onClick={() => onTask(reviewed)}>
          Görev taslağına ekle
        </button>
        {shortcut && <button type="button" className="astral-pill" disabled={blocked} onClick={() => onShortcut(shortcut)}>
          Yerel kısayol: {SHORTCUT_LABELS[shortcut]}
        </button>}
        {shelfEdit && onShelfPreview && <button type="button" className="astral-pill" disabled={blocked}
          onClick={() => onShelfPreview(shelfEdit)}>Raf ölçüsü önizlemesini aç</button>}
        {primitivePlanReady && <button type="button" className="astral-pill" disabled={blocked}
          onClick={() => onPrimitivePreview(reviewed)}>3B parça planını önizle</button>}
        {primitivePart && onPrimitivePartPreview && <>
          <span>Ses metni incelemeye geldiğinde açık olan kompozisyonda parça {primitivePart.partId.slice(-1)} hedeflenir.</span>
          <button type="button" className="astral-pill" disabled={blocked}
            onClick={() => onPrimitivePartPreview(primitivePart)}>Parça değişikliğini önizle</button>
        </>}
        {reviewed !== pending.text && <button type="button" className="astral-pill" onClick={() => setReviewed(pending.text)}>
          Algılanan metne dön
        </button>}
        <button type="button" className="astral-pill" onClick={onDiscard}>Ses metnini bırak</button>
      </div>
      {!blocked && <details>
        <summary className="cursor-pointer">Görev ifadelerini ayıkla</summary>
        <TranscriptTaskReview text={reviewed} />
      </details>}
    </section>
  );
}
