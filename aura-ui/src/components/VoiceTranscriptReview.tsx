import { parseStackedShelfBrief } from "../spatial/stackedShelfBrief";
import { useRef, useState } from "react";
import VoiceSelectionHandoff, { type VoiceSelectionDestination } from "./VoiceSelectionHandoff";
import ReviewedVoiceEdits from "./ReviewedVoiceEdits";
import { focusReviewedEdit } from "../voice/reviewedWordEdits";
import { parseShelfDimensionCommand, type ShelfDimensionCommand } from "../spatial/deskShelfCommand";
import { canonicalReviewedPrimitivePlan, scopeReviewedPrimitiveVoicePart, parsePrimitiveFaceGapText, parsePrimitiveAxisOffsetText, parsePrimitiveQuarterTurnText, type ScopedAxisOffsetText, type ScopedQuarterTurnText, type ScopedFaceGapText, type ScopedPrimitiveVoicePart } from "../spatial/primitiveVoicePlan";
import type { PlanHistory } from "../spatial/localPrimitivePlan";
import TranscriptTaskReview from "./TranscriptTaskReview";
import { appendReviewedText, COMPOSER_TEXT_LIMIT, HUD_SHORTCUT_LABELS, readReviewedSelection, voiceHudShortcut, type ReviewedSelection, type ReviewedTranscript, type VoiceHudShortcut } from "../voice/reviewTranscript";

const CAPTURE_LABELS = {
  microphone: "Mikrofon",
  continuous: "Sürekli dinleme",
  "full-duplex": "Çift yönlü ses",
};

export default function VoiceTranscriptReview({ pending, blocked, chatDraft, taskDraft, onChat, onTask, onDiscard, onShortcut, onShelfPreview, onStackedShelfPreview, onPrimitivePreview, primitiveRevisionBase, onPrimitivePartPreview, onFaceGapText, onAxisOffsetText, onQuarterTurnText, onSelection }: {
  pending: ReviewedTranscript;
  blocked: boolean;
  chatDraft: string;
  taskDraft: string;
  onChat: (reviewed: string) => void;
  onTask: (reviewed: string) => void;
  onDiscard: () => void;
  onShortcut: (shortcut: VoiceHudShortcut) => void;
  onPrimitivePreview?: (reviewed: string) => void;
  onStackedShelfPreview?: (source: ReviewedTranscript, corrected: string) => void;
  onShelfPreview?: (edit: ShelfDimensionCommand) => void;
  primitiveRevisionBase?: PlanHistory | null;
  onPrimitivePartPreview?: (draft: ScopedPrimitiveVoicePart) => void;
  onQuarterTurnText?: (draft: ScopedQuarterTurnText) => void;
  onAxisOffsetText?: (draft: ScopedAxisOffsetText) => void;
  onFaceGapText?: (draft: ScopedFaceGapText) => void;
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
  const stackedReady = onStackedShelfPreview && parseStackedShelfBrief(reviewed).kind === "ready";
  const shelfEdit = onShelfPreview ? parseShelfDimensionCommand(reviewed) : null;
  const primitivePlanReady = onPrimitivePreview && canonicalReviewedPrimitivePlan(reviewed) !== null;
  const primitivePart = primitiveRevisionBase && onPrimitivePartPreview
    ? scopeReviewedPrimitiveVoicePart(primitiveRevisionBase, reviewed) : null;
  const quarterTurn = onQuarterTurnText && parsePrimitiveQuarterTurnText(reviewed);
  const axisOffset = onAxisOffsetText && parsePrimitiveAxisOffsetText(reviewed);
  const faceGap = onFaceGapText && parsePrimitiveFaceGapText(reviewed);
  const boxCount = primitiveRevisionBase?.current?.filter(part => part.kind === "kutu").length ?? 0;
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
        {stackedReady && onStackedShelfPreview && <button type="button" className="astral-pill" disabled={blocked}
          onClick={() => {
            if (!blocked && reviewEditor.current?.isConnected && reviewEditor.current.value === reviewed) onStackedShelfPreview(pending, reviewed);
          }}>Katlı raf ses taslağını önizle</button>}
        {shelfEdit && onShelfPreview && <button type="button" className="astral-pill" disabled={blocked}
          onClick={() => onShelfPreview(shelfEdit)}>Raf ölçüsü önizlemesini aç</button>}
        {primitivePlanReady && <button type="button" className="astral-pill" disabled={blocked}
          onClick={() => onPrimitivePreview(reviewed)}>3B parça planını önizle</button>}
        {primitivePart && onPrimitivePartPreview && <>
          <span>Ses metni incelemeye geldiğinde açık olan kompozisyonda parça {primitivePart.partId.slice(-1)} hedeflenir.</span>
          <button type="button" className="astral-pill" disabled={blocked}
            onClick={() => onPrimitivePartPreview(primitivePart)}>Parça değişikliğini önizle</button>
        </>}
        {axisOffset && primitiveRevisionBase?.current && onAxisOffsetText && <button type="button" className="astral-pill"
          disabled={blocked} onClick={() => {
            if (!blocked && reviewEditor.current?.isConnected && reviewEditor.current.value === reviewed)
              onAxisOffsetText({ base: primitiveRevisionBase, text: reviewed });
          }}>Eksen kaydırma metnini 3B düzenleyiciye al</button>}
        {axisOffset && !primitiveRevisionBase?.current && <p role="status">Bu komut için önce güncel bir kompozisyon aç.</p>}
        {quarterTurn && boxCount > 0 && primitiveRevisionBase?.current && onQuarterTurnText && <button type="button" className="astral-pill"
          disabled={blocked} onClick={() => {
            if (!blocked && reviewEditor.current?.isConnected && reviewEditor.current.value === reviewed)
              onQuarterTurnText({ base: primitiveRevisionBase, text: reviewed });
          }}>Çeyrek dönüş metnini 3B düzenleyiciye al</button>}
        {quarterTurn && boxCount === 0 && <p role="status">Bu komut için kutu içeren güncel bir kompozisyon aç.</p>}
        {faceGap && primitiveRevisionBase && boxCount >= 2 && onFaceGapText && <button type="button" className="astral-pill"
          disabled={blocked} onClick={() => { if (!blocked) onFaceGapText({ base: primitiveRevisionBase, text: reviewed }); }}>
          Yüzey aralığı metnini 3B düzenleyiciye al</button>}
        {faceGap && boxCount < 2 && <p role="status">Bu komut için önce en az iki kutu içeren güncel bir kompozisyon aç.</p>}
        {reviewed !== pending.text && <button type="button" className="astral-pill" onClick={() => { setReviewed(pending.text); setSelection(null); setSelectionNotice(""); }}>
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
          onRestore={update => { setReviewed(update); setSelection(null); setSelectionNotice(""); reviewEditor.current?.focus(); }} />}
      </details>}
      {!blocked && <details>
        <summary className="cursor-pointer">Görev ifadelerini ayıkla</summary>
        <TranscriptTaskReview text={reviewed} />
      </details>}
    </section>
  );
}
