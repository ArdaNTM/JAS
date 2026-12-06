import { useState } from "react";
import type { LocalSource } from "../documents/localDocumentComparison";
import { compareDocumentPair, eligiblePairSource, type PairDiff } from "../documents/localDocumentPairDiff";

export function PairDiffResults({ beforeName, afterName, result }: {
  beforeName: string; afterName: string; result: PairDiff;
}) {
  const count = result.before + result.after;
  const contextByIndex = new Map(result.context?.map(item => [item.firstVisibleIndex, item]));
  return <section aria-label="Belge farkları" className="space-y-2">
    <p className="break-all">Önce: <bdi>{beforeName}</bdi> · Sonra: <bdi>{afterName}</bdi></p>
    <p role="status">{count ? `${result.before} satır çıkarılmış, ${result.after} satır eklenmiş.`
      : "Görünen metin satırlarında fark yok."}</p>
    {count > result.visible.length && <p>İlk {result.visible.length} satır farkı gösteriliyor.</p>}
    {result.visible.some(change => change.changed) && <p className="text-xs">Tek satırlık değişikliklerde değişen metin ayrıca vurgulanır.</p>}
    {count > 0 && <ol className="max-h-64 space-y-1 overflow-y-auto">
      {result.visible.map((change, index) => <li key={change.kind + ":" + change.line} className="rounded border border-cyan-950 p-2 text-sm">
        <p>{change.kind === "before" ? "Çıkarılmış" : "Eklenmiş"} · Satır {change.line}</p>
        <pre className="whitespace-pre-wrap break-words text-xs">{change.changed ? <>
          {change.text.slice(0, change.changed.start)}
          <mark className="bg-amber-200 text-slate-950 underline">
            <span className="sr-only select-none">Değişen bölüm: </span>{change.text.slice(change.changed.start, change.changed.end)}
            <span className="sr-only select-none">. Değişen bölüm sonu. </span>
          </mark>{change.text.slice(change.changed.end)}
        </> : change.text || "(boş satır)"}{change.shortened ? " …" : ""}</pre>
        {contextByIndex.has(index) && <details className="mt-1">
          <summary className="cursor-pointer">Bu değişikliğin çevresindeki ortak satırlar</summary>
          {(["before", "after"] as const).map(side => {
            const lines = contextByIndex.get(index)?.[side] ?? [];
            return <div key={side} className="mt-1">
              <p>{side === "before" ? "Değişiklikten önce" : "Değişiklikten sonra"}</p>
              {side === "after" && contextByIndex.get(index)?.clipped
                ? <p>Değişiklik sınırda kesildiği için sonraki bağlam gösterilmiyor.</p>
                : lines.length === 0 ? <p>Ortak satır yok.</p>
                : <ul>{lines.map(line => <li key={line.before}>
                  <p>Önceki belge: satır {line.before} · Sonraki belge: satır {line.after}</p>
                  <pre className="whitespace-pre-wrap break-words text-xs">{line.text || "(boş satır)"}{line.shortened ? " …" : ""}</pre>
                </li>)}</ul>}
            </div>;
          })}
        </details>}
      </li>)}
    </ol>}
  </section>;
}

export default function LocalDocumentPairDiff({ sources }: { sources: readonly LocalSource[] }) {
  const [beforeId, setBeforeId] = useState<number | null>(null);
  const [afterId, setAfterId] = useState<number | null>(null);
  const [review, setReview] = useState<{ before: LocalSource; after: LocalSource; value: PairDiff } | null>(null);
  const [error, setError] = useState("");
  const eligible = sources.filter(eligiblePairSource);
  const before = eligible.find(source => source.id === beforeId);
  const after = eligible.find(source => source.id === afterId);
  const current = review && review.before === before && review.after === after ? review.value : null;
  const clear = () => { setReview(null); setError(""); };

  if (eligible.length < 2) return null;
  return <details className="space-y-2 rounded border border-cyan-950 p-2"
    onToggle={event => { if (!event.currentTarget.open) clear(); }}>
    <summary className="cursor-pointer">İki yerel belgenin satır farklarını incele</summary>
    <p className="text-xs">Yalnız bu panele eklediğin TXT ve Markdown belgelerinin görünen satırları karşılaştırılır.
      Bayt, biçimlendirme ve dosya özellikleri karşılaştırılmaz. Kaynak dosyalar değiştirilmez.</p>
    <label className="block text-sm">Önceki belge
      <select className="ml-2 max-w-full" value={before?.id ?? ""} onChange={event => {
        setBeforeId(event.currentTarget.value ? Number(event.currentTarget.value) : null); clear();
      }}>
        <option value="">Belge seç</option>
        {eligible.map(source => <option key={source.id} value={source.id}>#{source.id}: {source.preview.name}</option>)}
      </select>
    </label>
    <label className="block text-sm">Sonraki belge
      <select className="ml-2 max-w-full" value={after?.id ?? ""} onChange={event => {
        setAfterId(event.currentTarget.value ? Number(event.currentTarget.value) : null); clear();
      }}>
        <option value="">Belge seç</option>
        {eligible.map(source => <option key={source.id} value={source.id} disabled={source.id === before?.id}>
          #{source.id}: {source.preview.name}
        </option>)}
      </select>
    </label>
    <button type="button" className="astral-pill" disabled={!before || !after || before === after}
      onClick={() => {
        clear();
        if (!before || !after) return;
        try { setReview({ before, after, value: compareDocumentPair(before, after, true) }); }
        catch (reason) { setError(reason instanceof Error ? reason.message : "Belge farkları hesaplanamadı."); }
      }}>Satır farklarını göster</button>
    {error && <p role="alert">{error}</p>}
    {current && before && after && <PairDiffResults beforeName={before.preview.name} afterName={after.preview.name} result={current} />}
  </details>;
}
