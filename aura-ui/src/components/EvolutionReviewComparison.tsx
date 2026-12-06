import EvolutionProposalComparison from "./EvolutionProposalComparison";
import EvolutionDraftComparison from "./EvolutionDraftComparison";
import { compareEvolutionReviews, type ReadyReview } from "./evolutionReviewDelta";

const labels = {
  added: "Listeye giren", removed: "Listeden çıkan", changed: "Bilgisi değişen",
} as const;

export default function EvolutionReviewComparison({ baseline, current, onPin, onClear }: {
  baseline: ReadyReview | null;
  current: ReadyReview | null;
  onPin: () => void;
  onClear: () => void;
}) {
  if (!baseline && !current) return null;
  const delta = baseline && current && baseline !== current ? compareEvolutionReviews(baseline, current) : null;
  const beforeDrafts = new Map((delta ? baseline?.drafts : undefined)?.map(draft => [draft.draft_id, draft]));
  const afterDrafts = new Map((delta ? current?.drafts : undefined)?.map(draft => [draft.draft_id, draft]));
  const groups = delta ? [["Öneriler", delta.proposals], ["Görünen karantina taslakları", delta.drafts]] as const : [];
  const total = groups.reduce((count, [, change]) => count + change.added.length + change.removed.length + change.changed.length, 0);
  return <section aria-label="İki gelişim incelemesini karşılaştır" className="space-y-2 rounded border border-cyan-950 p-3">
    <h3 className="text-cyan-200">İnceleme farklarını karşılaştır</h3>
    <p>Yalnız bu panelde görünen öneriler ve en fazla 20 karantina taslağı karşılaştırılır.
      Bir kaydın listeden çıkması, silindiğini veya onaylandığını göstermez. Karşılaştırma bu panel kapatılınca silinir.</p>
    <button type="button" className="astral-pill" onClick={baseline ? onClear : onPin}>
      {baseline ? "Karşılaştırmayı temizle" : "Bu incelemeyi karşılaştırma için tut"}
    </button>
    {baseline && !delta && <p role="status">{current
      ? "İlk inceleme tutuldu. Farkları görmek için incelemeyi yenile."
      : "Yeni geçerli bir inceleme olmadığından farklar gösterilmiyor."}</p>}
    {delta && <>
      {baseline && current && <>
        <EvolutionProposalComparison baseline={baseline} current={current} />
        <EvolutionDraftComparison baseline={baseline} current={current} />
      </>}
      <p role="status">{delta.modeChanged
        ? `İnceleme modu değişti: ${delta.priorMode} → ${delta.latestMode}.`
        : "İnceleme modu değişmedi."}{" "}{total ? `${total} kayıt farkı bulundu.` : "Görünen kayıtlarda fark bulunmadı."}</p>
      {groups.map(([label, differences]) => <div key={label}>
        <h4 className="text-cyan-200">{label}</h4>
        {(Object.keys(labels) as Array<keyof typeof labels>).map(kind => <div key={kind}>
          <p>{labels[kind]}: {differences[kind].length}</p>
          {differences[kind].length > 0 && <details>
            <summary>{labels[kind]} kayıtların kimliklerini göster</summary>
            <ul>{differences[kind].map(id => {
              const earlier = beforeDrafts.get(id), latest = afterDrafts.get(id);
              const draft = latest ?? earlier;
              return <li key={id} className="break-all">
                {draft && <span>{draft.tool_name} · </span>}<code>{id}</code>
                {earlier && latest && kind === "changed" && <ul className="pl-4">
                  {earlier.tool_name !== latest.tool_name && <li>Taslak adı değişti.</li>}
                  {earlier.test_count !== latest.test_count &&
                    <li>Önerilen test sayısı: {earlier.test_count} → {latest.test_count}.</li>}
                  {earlier.source_sha256 !== latest.source_sha256 && <li>Kaynak özeti (SHA-256) değişti.</li>}
                </ul>}
              </li>;
            })}</ul>
          </details>}
        </div>)}
      </div>)}
    </>}
  </section>;
}
