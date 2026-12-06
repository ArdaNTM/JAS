import { useState } from "react";
import { compareVisibleDraft, type DraftComparison } from "./compareEvolutionDraftEvidence";
import type { ReadyReview } from "./evolutionReviewDelta";

const status = {
  none: "Bu kimlik iki görünümde de yok.",
  "earlier-only": "Bu kimlik yalnız ilk görünümde var.",
  "current-only": "Bu kimlik yalnız güncel görünümde var.",
  unchanged: "Görünen taslak bilgileri aynı.",
  changed: "Görünen taslak bilgileri değişti.",
};

export function EvolutionDraftComparisonResult({ result }: { result: DraftComparison }) {
  if (result.kind === "invalid") return <p role="status">Taslağın 64 karakterlik tam kimliğini gir.</p>;
  return <section aria-label="Taslak karşılaştırma sonucu" className="space-y-2">
    <p role="status">{status[result.kind]}</p>
    <div className="grid gap-2 sm:grid-cols-2">
      {([[ "İlk incelemede", result.earlier ], [ "Güncel incelemede", result.current ]] as const).map(([label, row]) =>
        <div key={label} className="break-all rounded border border-cyan-950 p-2">
          <h5>{label}</h5>
          {row ? <dl>
            <dt>Taslak adı</dt><dd>{row.tool_name}</dd>
            <dt>Önerilen test sayısı</dt><dd>{row.test_count}</dd>
            <dt>Kaynak özeti (SHA-256)</dt><dd><code>{row.source_sha256}</code></dd>
          </dl> : <p>Bu görünümde yok.</p>}
        </div>)}
    </div>
    <p>Görünmemesi silindiği ya da onaylandığı anlamına gelmez. Önerilen test sayısı, testlerin çalıştırıldığını göstermez.</p>
  </section>;
}

export default function EvolutionDraftComparison({ baseline, current }: {
  baseline: ReadyReview; current: ReadyReview;
}) {
  const [query, setQuery] = useState("");
  const [review, setReview] = useState<{ baseline: ReadyReview; current: ReadyReview; result: DraftComparison } | null>(null);
  return <details className="space-y-2 rounded border border-cyan-950 p-2"
    onToggle={event => { if (!event.currentTarget.open) { setQuery(""); setReview(null); } }}>
    <summary className="cursor-pointer">Tek karantina taslağını iki incelemede karşılaştır</summary>
    <p>Yalnız bu iki görünüm karşılaştırılır. Taslak kimliği ile kaynak özeti birbirinin yerine geçmez.</p>
    <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      if (query.trim()) setReview({ baseline, current, result: compareVisibleDraft(baseline, current, query) });
    }}>
      <label className="block">Taslak kimliği (tamamı)
        <input className="ml-2 max-w-full rounded border border-cyan-900 bg-slate-950 p-2" type="text"
          maxLength={72} autoComplete="off" spellCheck={false} value={query}
          onChange={event => { setQuery(event.currentTarget.value); setReview(null); }} />
      </label>
      <button type="submit" className="astral-pill" disabled={!query.trim()}>İki görünümde karşılaştır</button>
    </form>
    {review?.baseline === baseline && review.current === current && <EvolutionDraftComparisonResult result={review.result} />}
  </details>;
}
