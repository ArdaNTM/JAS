import { useRef, useState } from "react";
import TranscriptTaskReview from "./TranscriptTaskReview";
import { appendReviewedText, COMPOSER_TEXT_LIMIT, selectedTranscriptExcerpt, transcriptHandoff, updateTranscriptCorrection, type TranscriptExcerpt, voiceHudShortcut, type ReviewedTranscript, type VoiceHudShortcut } from "../voice/reviewTranscript";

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

export function TranscriptOriginalComparison({ original, reviewed }: { original: string; reviewed: string }) {
  if (original === reviewed) return null;
  return <details>
    <summary className="cursor-pointer">İlk algılanan metinle karşılaştır</summary>
    <p className="text-sm">Bu ilk sonuçtur; düzenlediğin metnin yerine geçmez.</p>
    <p className="max-h-28 overflow-auto whitespace-pre-wrap break-words"><bdi>{original}</bdi></p>
  </details>;
}

export default function VoiceTranscriptReview({ pending, blocked, chatDraft, taskDraft, onChat, onTask, onDiscard, onShortcut }: {
  pending: ReviewedTranscript;
  blocked: boolean;
  chatDraft: string;
  taskDraft: string;
  onChat: (reviewed: string) => void;
  onTask: (reviewed: string) => void;
  onDiscard: () => void;
  onShortcut: (shortcut: VoiceHudShortcut) => void;
}) {
  const [correction, setCorrection] = useState({ text: pending.text, revision: 0 });
  const { text: reviewed, revision } = correction;
  const [selection, setSelection] = useState<TranscriptExcerpt | null>(null);
  const [excerpt, setExcerpt] = useState<TranscriptExcerpt | null>(null);
  const currentExcerpt = excerpt?.revision === revision ? excerpt : null;
  const handoff = transcriptHandoff(correction, currentExcerpt);
  const reviewEditor = useRef<HTMLTextAreaElement>(null);
  function setReviewed(text: string) {
    setSelection(null);
    setExcerpt(null);
    setCorrection(previous => updateTranscriptCorrection(previous, text));
  }
  function restoreOriginal() {
    setReviewed(pending.text);
    reviewEditor.current?.focus();
  }
  const hasText = Boolean(handoff.trim());
  const chatFits = appendReviewedText(chatDraft, handoff) !== null;
  const taskFits = appendReviewedText(taskDraft, handoff) !== null;
  // Edited text belongs only to a composer, not the capture shortcut path.
  const shortcut = !currentExcerpt && reviewed === pending.text ? voiceHudShortcut(pending.text) : null;
  return (
    <section className="astral-card" aria-label="Ses metnini incele">
      <h3>Ses metnini kontrol et</h3>
      <div role="status">{CAPTURE_LABELS[pending.source]} · Henüz gönderilmedi</div>
      {pending.recognition && <p className="text-sm break-words">
        <strong>Tanıma kaynağı: {pending.recognition.label}</strong> · {pending.recognition.detail}
      </p>}
      <label className="block">
        Algılanan metin
        <textarea className="block w-full rounded border border-cyan-900 bg-slate-950 p-2"
          ref={reviewEditor} rows={3} value={reviewed} maxLength={Math.max(COMPOSER_TEXT_LIMIT, pending.text.length)}
          onChange={event => setReviewed(event.currentTarget.value)}
          onSelect={event => {
            const { value, selectionStart, selectionEnd } = event.currentTarget;
            setSelection(value === reviewed ? selectedTranscriptExcerpt(correction, selectionStart, selectionEnd) : null);
          }} />
      </label>
      <TranscriptOriginalComparison original={pending.text} reviewed={reviewed} />
      <p>Türkçe algılama hatalarını burada düzelt. Ekleme, mesajı veya görevi göndermez.</p>
      <p className="text-sm">Tamamı yerine bir bölüm eklemek için metni seç ve “Yalnız seçili bölümü kullan”a bas.</p>
      <div className="astral-chips">
        <button type="button" className="astral-pill" disabled={blocked || selection?.revision !== revision}
          onClick={() => { if (!blocked && selection?.revision === revision) setExcerpt(selection); }}>
          Yalnız seçili bölümü kullan
        </button>
        {currentExcerpt && <button type="button" className="astral-pill" onClick={() => setExcerpt(null)}>Metnin tamamını kullan</button>}
      </div>
      {currentExcerpt && <section aria-label="Taslağa eklenecek bölüm">
        <p role="status">Yalnız bu bölüm taslağa eklenecek. Düzelttiğin metnin tamamı yukarıda kalır.</p>
        <p className="max-h-28 overflow-auto whitespace-pre-wrap break-words"><bdi>{currentExcerpt.text}</bdi></p>
      </section>}
      {hasText && (!chatFits || !taskFits) && <p role="status">
        {(!chatFits && !taskFits) ? "İki taslakta da" : !chatFits ? "Sohbet taslağında" : "Görev taslağında"} yeterli yer yok. Bu metni kısalt veya ilgili taslağı düzenle.
      </p>}
      <div className="astral-chips">
        <button type="button" className="astral-pill" disabled={blocked || !chatFits} onClick={() => onChat(handoff)}>
          Sohbete ekle
        </button>
        <button type="button" className="astral-pill" disabled={blocked || !taskFits} onClick={() => onTask(handoff)}>
          Görev taslağına ekle
        </button>
        {shortcut && <button type="button" className="astral-pill" disabled={blocked} onClick={() => onShortcut(shortcut)}>
          Yerel kısayol: {SHORTCUT_LABELS[shortcut]}
        </button>}
        {reviewed !== pending.text && <button type="button" className="astral-pill" onClick={restoreOriginal}>
          Algılanan metne dön
        </button>}
        <button type="button" className="astral-pill" onClick={onDiscard}>Ses metnini bırak</button>
      </div>
      {!blocked && <details>
        <summary className="cursor-pointer">Görev ifadelerini ayıkla</summary>
        <p className="text-sm">Görev ifadeleri metnin tamamından ayıklanır. Metin değişince önceki görev önizlemesi temizlenir.</p>
        <TranscriptTaskReview key={revision} text={reviewed} />
      </details>}
    </section>
  );
}
