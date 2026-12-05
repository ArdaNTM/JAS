import { restoreReviewedEdit, reviewedWordEdits, type ReviewedEdit } from "../voice/reviewedWordEdits";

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
  const edits = reviewedWordEdits(original, draft);
  if (!edits) return <p>Bu metin parça parça karşılaştırma için uzun. Metni düzenlemeye devam edebilir veya algılanan metnin tamamına dönebilirsin.</p>;
  if (!edits.length) return <p>Henüz düzeltme yok.</p>;
  return <><ol className="space-y-2" aria-label="Ses metnindeki düzeltmeler">
    {edits.slice(0, 12).map((edit, index) => <li key={index} className="rounded border border-cyan-900 p-2">
      <p>Algılanan: <FragmentText text={edit.detected} /></p>
      <p>Düzenlenen: <FragmentText text={edit.edited} /></p>
      <button type="button" className="astral-pill" aria-label={`Düzeltme yerine git (${index + 1}. parça)`}
        onClick={() => onFocusEdit(draft, edit)}>Düzeltme yerine git</button>
      <button type="button" className="astral-pill" aria-label={`Bu düzeltmeyi geri al (${index + 1}. parça)`}
        onClick={() => onRestore(current => restoreReviewedEdit(current, draft, edit))}>Bu düzeltmeyi geri al</button>
    </li>)}
  </ol>{edits.length > 12 && <p>İlk 12 düzeltme gösteriliyor. Diğer yerleri metin alanından düzenleyebilirsin.</p>}</>;
}
