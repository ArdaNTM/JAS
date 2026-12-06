import { useRef, useState } from "react";
import VoiceSelectionHandoff, { type VoiceSelectionDestination } from "./VoiceSelectionHandoff";
import ReviewedVoiceEdits from "./ReviewedVoiceEdits";
import { focusReviewedEdit } from "../voice/reviewedWordEdits";
import { parseShelfDimensionCommand, type ShelfDimensionCommand } from "../spatial/deskShelfCommand";
import TranscriptTaskReview from "./TranscriptTaskReview";
import { appendReviewedText, COMPOSER_TEXT_LIMIT, HUD_SHORTCUT_LABELS, readReviewedSelection, voiceHudShortcut, type ReviewedSelection, type ReviewedTranscript, type VoiceHudShortcut } from "../voice/reviewTranscript";

const CAPTURE_LABELS = {
  microphone: "Mikrofon",
  continuous: "Sürekli dinleme",
  "full-duplex": "Çift yönlü ses",
};

export default function VoiceTranscriptReview({ pending, blocked, chatDraft, taskDraft, onChat, onTask, onDiscard, onShortcut, onShelfPreview, onSelection }: {
  pending: ReviewedTranscript;
  blocked: boolean;
  chatDraft: string;
  taskDraft: string;
  onChat: (reviewed: string) => void;
  onTask: (reviewed: string) => void;
  onDiscard: () => void;
  onShortcut: (shortcut: VoiceHudShortcut) => void;
  onShelfPreview?: (edit: ShelfDimensionCommand) => void;
  onSelection?: (destination: VoiceSelectionDestination, part: string) => boolean;
}) {
  const [reviewed, setReviewed] = useState(pending.text);
  const [selection, setSelection] = useState<ReviewedSelection | null>(null);
  const [selectionNotice, setSelectionNotice] = useState("");
  const [showEdits, setShowEdits] = useState(false);
  const reviewEditor = useRef<HTMLTextAreaElement>(null);
  const hasText = Boolean(reviewed.trim());
  const chatFits = appendReviewedText(chatDraft, reviewed) !== null;
  const taskFits = appendReviewedText(taskDraft, reviewed) !== null;
  // Edited text belongs only to a composer, not the capture shortcut path.
  const shortcut = reviewed === pending.text ? voiceHudShortcut(pending.text) : null;
  const shelfEdit = onShelfPreview ? parseShelfDimensionCommand(reviewed) : null;
  return (
    <section className="astral-card" aria-label="Ses metnini incele">
      <h3>Ses metnini kontrol et</h3>
      <div role="status">{CAPTURE_LABELS[pending.source]} · Henüz gönderilmedi</div>
      <label className="block">
        Algılanan metin
        <textarea ref={reviewEditor} className="block w-full rounded border border-cyan-900 bg-slate-950 p-2"
          rows={3} value={reviewed} maxLength={Math.max(COMPOSER_TEXT_LIMIT, pending.text.length)}
          onChange={event => { setReviewed(event.currentTarget.value); setSelection(null); setSelectionNotice(""); }}
          onSelect={event => { if (!blocked && onSelection) setSelection(readReviewedSelection(event.currentTarget, reviewed)); }} />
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
          Yerel kısayol: {HUD_SHORTCUT_LABELS[shortcut]}
        </button>}
        {shelfEdit && onShelfPreview && <button type="button" className="astral-pill" disabled={blocked}
          onClick={() => onShelfPreview(shelfEdit)}>Raf ölçüsü önizlemesini aç</button>}
        {reviewed !== pending.text && <button type="button" className="astral-pill" onClick={() => { setReviewed(pending.text); setSelection(null); }}>
          Algılanan metne dön
        </button>}
        <button type="button" className="astral-pill" onClick={onDiscard}>Ses metnini bırak</button>
      </div>
      {onSelection && <VoiceSelectionHandoff selection={selection} reviewed={reviewed} chatDraft={chatDraft}
        taskDraft={taskDraft} blocked={blocked} onInsert={(destination, part) => {
          if (onSelection(destination, part)) {
            const editor = reviewEditor.current;
            if (editor) {
              editor.setSelectionRange(editor.selectionEnd, editor.selectionEnd);
              editor.focus();
            }
            setSelection(null);
            setSelectionNotice(destination === "chat" ? "Seçili bölüm sohbet taslağına eklendi."
              : "Seçili bölüm görev taslağına eklendi.");
          }
        }} />}
      {selectionNotice && <p role="status">{selectionNotice} Gönderilmedi.</p>}
      {!blocked && <details onToggle={event => setShowEdits(event.currentTarget.open)}>
        <summary className="cursor-pointer">Düzeltmeleri karşılaştır</summary>
        {showEdits && <ReviewedVoiceEdits original={pending.text} draft={reviewed}
          onFocusEdit={(snapshot, edit) => focusReviewedEdit(reviewEditor.current, reviewed, snapshot, edit)}
          onRestore={update => { setReviewed(update); setSelection(null); reviewEditor.current?.focus(); }} />}
      </details>}
      {!blocked && <details>
        <summary className="cursor-pointer">Görev ifadelerini ayıkla</summary>
        <TranscriptTaskReview text={reviewed} />
      </details>}
    </section>
  );
}
