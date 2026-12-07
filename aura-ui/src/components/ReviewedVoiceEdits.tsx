import { useState } from "react";
import { restoreReviewedEdit, reviewedWordEdits, type ReviewedEdit } from "../voice/reviewedWordEdits";

const PAGE_SIZE = 12;

function FragmentText({ text }: { text: string }) {
  if (!text) return <>Yok</>;
  if (!text.trim()) {
    const newlines = (text.match(/\r\n|[\r\n]/gu) ?? []).length;
    return <>{newlines ? `${newlines} satır sonu · ` : ""}{text.replace(/\r\n|[\r\n]/gu, "").length} boşluk karakteri</>;
  }
  return <code className="whitespace-pre-wrap break-words">{text}</code>;
}

export default function ReviewedVoiceEdits({ original, draft, onRestore, onFocusEdit }: {
  original: string;
  draft: string;
  onFocusEdit: (snapshot: string, edit: ReviewedEdit) => void;
  onRestore: (update: (current: string) => string) => void;
}) {
  const [requestedPage, setPage] = useState(0);
  const edits = reviewedWordEdits(original, draft);
  if (!edits) return <p>Bu metin parça parça karşılaştırma için uzun. Metni düzenlemeye devam edebilir veya algılanan metnin tamamına dönebilirsin.</p>;
  if (!edits.length) return <p>Henüz düzeltme yok.</p>;
  const lastPage = Math.ceil(edits.length / PAGE_SIZE) - 1;
  const page = Math.min(requestedPage, lastPage);
  const from = page * PAGE_SIZE;
  const through = Math.min(from + PAGE_SIZE, edits.length);
  return <><ol start={from + 1} className="space-y-2" aria-label="Ses metnindeki düzeltmeler">
    {edits.slice(from, through).map((edit, index) => <li key={from + index} className="rounded border border-cyan-900 p-2">
      <p>Algılanan: <FragmentText text={edit.detected} /></p>
      <p>Düzenlenen: <FragmentText text={edit.edited} /></p>
      <button type="button" className="astral-pill" aria-label={`Düzeltme yerine git (${from + index + 1}. parça)`}
        onClick={() => onFocusEdit(draft, edit)}>Düzeltme yerine git</button>
      <button type="button" className="astral-pill" aria-label={`Bu düzeltmeyi geri al (${from + index + 1}. parça)`}
        onClick={() => onRestore(current => restoreReviewedEdit(current, draft, edit))}>Bu düzeltmeyi geri al</button>
    </li>)}
  </ol>{lastPage > 0 && <div className="astral-chips">
    <button type="button" className="astral-pill" disabled={page === 0}
      onClick={() => setPage(Math.max(0, page - 1))}>Önceki düzeltmeler</button>
    <p role="status">{edits.length} düzeltmeden {from + 1}–{through} arası gösteriliyor.</p>
    <button type="button" className="astral-pill" disabled={page === lastPage}
      onClick={() => setPage(Math.min(lastPage, page + 1))}>Sonraki düzeltmeler</button>
  </div>}</>;
}
