import { useState } from "react";
import type { ReadyReview } from "./evolutionReviewDelta";
import { lookupEvolutionEvidence, type EvidenceKind, type EvidenceMatch } from "./evolutionEvidenceIdentity";

const labels = {
  goal: "Hedef kimliği", proposal: "Öneri kimliği", draft: "Karantina taslağı kimliği", source: "Kaynak özeti (SHA-256)",
} satisfies Record<EvidenceKind, string>;

export function EvolutionEvidenceResult({ match }: { match: EvidenceMatch }) {
  if (match.kind === "invalid") return <p role="status">Bu tür için tam kimliği veya kaynak özetini gir.</p>;
  if (match.kind === "not-visible") return <p role="status">Bu kayıt güncel görünümde yok. Silindiği ya da hiç var olmadığı anlamına gelmez.</p>;
  if ("group" in match) return <section aria-label="Bulunan hedef ve öneri">
    <p>{labels[match.kind]}: <code className="break-all">{match.id}</code></p>
    <p>{match.group.categoryLabel} · Hedef: <code className="break-all">{match.group.goal_id}</code></p>
    <p>Bu hedefte {match.group.evidence_count} öneri var. Yerel sahip incelemesi gerekli.</p>
  </section>;
  if (!("drafts" in match)) return null;
  return <section aria-label="Bulunan karantina taslakları">
    <p>{labels[match.kind]}: <code className="break-all">{match.id}</code></p>
    <p>Görünen {match.drafts.length} taslak eşleşti; aynı özet aynı taslak kimliği demek değildir.</p>
    <ul className="space-y-2">{match.drafts.map(draft => <li key={draft.draft_id} className="break-all">
      <p>{draft.tool_name} · Önerilen test: {draft.test_count}</p>
      <p>Taslak kimliği: <code>{draft.draft_id}</code></p>
      <p>Kaynak özeti: <code>{draft.source_sha256}</code></p>
      <p>Onay yok · Bağımsız doğrulama yok · Sahip incelemesi bekleniyor</p>
    </li>)}</ul>
  </section>;
}

export default function EvolutionEvidenceLookup({ view }: { view: ReadyReview }) {
  const [kind, setKind] = useState<EvidenceKind>("proposal");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ view: ReadyReview; match: EvidenceMatch } | null>(null);
  function reset() { setQuery(""); setResult(null); }
  return <details className="space-y-2 rounded border border-cyan-950 p-3"
    onToggle={event => { if (!event.currentTarget.open) reset(); }}>
    <summary className="cursor-pointer">Güncel incelemede tam kimlikle bul</summary>
    <p>Yalnız bu panelde görünen kayıtlar aranır. Hedef, öneri ve taslak kimlikleri ayrı türlerdir; bunlar kaynak özetiyle birbirine bağlanmaz.</p>
    <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      if (query.trim()) setResult({ view, match: lookupEvolutionEvidence(view, kind, query) });
    }}>
      <label className="block">Kayıt türü
        <select className="ml-2 max-w-full" value={kind} onChange={event => {
          setKind(event.currentTarget.value as EvidenceKind); reset();
        }}>
          {(Object.keys(labels) as EvidenceKind[]).map(key => <option key={key} value={key}>{labels[key]}</option>)}
        </select>
      </label>
      <label className="block">{labels[kind]} (tamamı)
        <input className="ml-2 max-w-full rounded border border-cyan-900 bg-slate-950 p-2" type="text"
          value={query} spellCheck={false} autoComplete="off" maxLength={72}
          onChange={event => { setQuery(event.currentTarget.value); setResult(null); }} />
      </label>
      <button type="submit" className="astral-pill" disabled={!query.trim()}>Güncel kaydı göster</button>
    </form>
    {result?.view === view && <EvolutionEvidenceResult match={result.match} />}
  </details>;
}
