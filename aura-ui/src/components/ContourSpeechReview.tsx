import { useState } from "react";
import { reviewContourSpeech, sameContourSpeechScope, type ContourSpeechPreview, type ContourSpeechScope } from "../spatial/contourSpeechReview";

const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

export function ContourSpeechApproval({ preview, blocked, onApply }: {
  preview: ContourSpeechPreview; blocked: boolean; onApply: (preview: ContourSpeechPreview) => void;
}) {
  const [x, y] = preview.review.plate.points[preview.scope.index];
  return <section aria-label="Uygulanmamış sesli köşe önizlemesi">
    <p>Kontur henüz değişmedi. Yeni konum: X {format.format(x / 100)} mm, Y {format.format(y / 100)} mm.</p>
    <button type="button" className="astral-pill" disabled={blocked} onClick={() => { if (!blocked) onApply(preview); }}>
      Ses metnindeki köşe değişikliğini uygula
    </button>
  </section>;
}

export default function ContourSpeechReview({ scope, blocked, onApply }: {
  scope: ContourSpeechScope; blocked: boolean; onApply: (preview: ContourSpeechPreview) => boolean;
}) {
  const [draft, setDraft] = useState<{ scope: ContourSpeechScope; text: string } | null>(null);
  const [preview, setPreview] = useState<ContourSpeechPreview | null>(null);
  const [error, setError] = useState("");
  const active = draft && sameContourSpeechScope(scope, draft.scope) ? draft : null;
  const ready = active && preview?.scope === active.scope && preview.reviewed === active.text ? preview : null;
  const cancel = () => { setDraft(null); setPreview(null); setError(""); };

  if (!active) return <button type="button" className="astral-pill" disabled={blocked}
    onClick={() => {
      if (blocked) return;
      cancel(); setDraft({ scope, text: scope.source.text });
    }}>Bekleyen ses metnini seçili köşe için incele</button>;

  return <section aria-label="Seçili köşe için ses metni">
    <p>{scope.index + 1}. köşe hedeflendi. Metni düzelt; ana ses incelemesi ve taslaklar değişmez.</p>
    <label>Yerel köşe komutu için ses metni
      <textarea rows={3} value={active.text} maxLength={Math.max(150, scope.source.text.length)}
        onChange={event => {
          setDraft({ scope: active.scope, text: event.currentTarget.value }); setPreview(null); setError("");
        }} />
    </label>
    <button type="button" className="astral-pill" disabled={blocked || !active.text.trim()}
      onClick={() => {
        if (blocked) return;
        const next = reviewContourSpeech(scope, active.scope, active.text);
        setPreview(next);
        setError(next ? "" : "Seçili köşe için geçerli bir X ve Y konumu yaz. Örnekteki gibi milimetre kullan.");
      }}>Ses metninden köşe değişikliğini önizle</button>
    <button type="button" className="astral-pill" onClick={cancel}>Ses metni kopyasını kapat</button>
    {error && <p role="status">{error}</p>}
    {ready && <ContourSpeechApproval preview={ready} blocked={blocked} onApply={proposal => {
      if (onApply(proposal)) cancel();
    }} />}
  </section>;
}
