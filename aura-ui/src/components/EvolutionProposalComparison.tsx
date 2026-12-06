import { useState } from "react";
import { compareVisibleProposal, type ProposalComparison } from "./compareEvolutionProposalEvidence";
import type { ReadyReview } from "./evolutionReviewDelta";

const statuses = {
  none: "Bu öneri kimliği iki görünümde de yok.",
  "earlier-only": "Öneri yalnız ilk görünümde var.",
  "current-only": "Öneri yalnız güncel görünümde var.",
  moved: "Öneri farklı bir hedef altında görünüyor.",
  "scope-changed": "Hedef aynı; görünen kategori veya bulgu sayısı değişti.",
  unchanged: "Görünen hedef, kategori ve bulgu sayısı aynı.",
};

export function EvolutionProposalComparisonResult({ result }: { result: ProposalComparison }) {
  if (result.kind === "invalid") return <p role="status">Önerinin 24 karakterlik tam kimliğini gir.</p>;
  return <section aria-label="Öneri karşılaştırma sonucu" className="space-y-2">
    <p role="status">{statuses[result.kind]}</p>
    <div className="grid gap-2 sm:grid-cols-2">
      {([["İlk incelemede", result.earlier], ["Güncel incelemede", result.current]] as const).map(([label, row]) =>
        <div key={label} className="break-all rounded border border-cyan-950 p-2">
          <h5>{label}</h5>
          {row ? <dl>
            <dt>Hedef kimliği</dt><dd><code>{row.goalId}</code></dd>
            <dt>Hedef kategorisi</dt><dd>{row.categoryLabel}</dd>
            <dt>Hedefte görünen bulgu</dt><dd>{row.visibleCount}</dd>
          </dl> : <p>Bu görünümde yok.</p>}
        </div>)}
    </div>
    <p>Bu sonuç önerinin içeriğini, başarı durumunu, silindiğini veya onaylandığını göstermez.</p>
  </section>;
}

export default function EvolutionProposalComparison({ baseline, current }: {
  baseline: ReadyReview; current: ReadyReview;
}) {
  const [query, setQuery] = useState("");
  const [review, setReview] = useState<{ baseline: ReadyReview; current: ReadyReview; result: ProposalComparison } | null>(null);
  return <details className="space-y-2 rounded border border-cyan-950 p-2"
    onToggle={event => { if (!event.currentTarget.open) { setQuery(""); setReview(null); } }}>
    <summary className="cursor-pointer">Tek önerinin hedefini iki incelemede karşılaştır</summary>
    <p>Önerinin tam kimliğini kullan. Hedef veya karantina taslağı kimliği ile arama yapılmaz.</p>
    <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      if (query.trim()) setReview({ baseline, current, result: compareVisibleProposal(baseline, current, query) });
    }}>
      <label className="block">Öneri kimliği (tamamı)
        <input className="ml-2 max-w-full rounded border border-cyan-900 bg-slate-950 p-2" type="text"
          maxLength={32} autoComplete="off" spellCheck={false} value={query}
          onChange={event => { setQuery(event.currentTarget.value); setReview(null); }} />
      </label>
      <button type="submit" className="astral-pill" disabled={!query.trim()}>Önerinin hedefini karşılaştır</button>
    </form>
    {review?.baseline === baseline && review.current === current && <EvolutionProposalComparisonResult result={review.result} />}
  </details>;
}
