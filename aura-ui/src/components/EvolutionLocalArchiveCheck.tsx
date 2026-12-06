import { useEffect, useMemo, useState } from "react";
import { archiveComparisonRecord, createEvolutionArchiveReview, type ArchiveMatch, type ArchiveComparison } from "./evolutionArchiveMatch";

const STATUS: Record<ArchiveMatch["kind"] | "busy", string> = {
  busy: "Arşivin SHA-256 özeti bu cihazda hesaplanıyor…",
  match: "Seçilen arşivin baytları kayıtlı SHA-256 özetiyle eşleşti.",
  mismatch: "Seçilen arşiv kayıtlı özetle eşleşmedi. Aynı paketin kanıtı olarak kullanma.",
  size: "1 bayt ile 16 MB arasında bir arşiv seç.",
  unavailable: "Dosya özeti bu cihazda karşılaştırılamadı.",
};

export function downloadArchiveComparison(result: ArchiveComparison) {
  const blob = new Blob([JSON.stringify(archiveComparisonRecord(result), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = "aura-yerel-arsiv-karsilastirmasi.json";
    link.click();
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
}

export function EvolutionArchiveComparisonResult({ result, onDownload }: {
  result: ArchiveComparison; onDownload: (result: ArchiveComparison) => void;
}) {
  return <section aria-label="Yerel arşiv karşılaştırması" className="space-y-2">
    <p role="status">{STATUS[result.kind]}</p>
    <dl className="break-all">
      <dt>Beklenen SHA-256</dt><dd><code>{result.expected}</code></dd>
      <dt>Seçilen dosyanın SHA-256 özeti</dt><dd><code>{result.actual}</code></dd>
      <dt>Karşılaştırılan bayt sayısı</dt><dd>{result.bytes.toLocaleString("tr-TR")}</dd>
    </dl>
    <p>Bu kayıt doğrulama veya onay belgesi değildir; dosya adı ve içeriği kayda eklenmez.</p>
    <button type="button" className="evolution-archive-target astral-pill" onClick={() => onDownload(result)}>
      Karşılaştırma kaydını yerel indir
    </button>
  </section>;
}

export default function EvolutionLocalArchiveCheck({ digest }: { digest: string }) {
  // A committed source change remounts local evidence, even when it later returns to an old digest.
  return <ArchiveCheckForSource key={digest} digest={digest} />;
}

function ArchiveCheckForSource({ digest }: { digest: string }) {
  const [status, setStatus] = useState<ArchiveMatch | "busy" | null>(null);
  const report = status && status !== "busy" && (status.kind === "match" || status.kind === "mismatch") ? status : null;
  const review = useMemo(() => createEvolutionArchiveReview(digest, setStatus), [digest]);
  useEffect(() => () => review.dispose(), [review]);
  return <div className="evolution-archive-controls space-y-2 border-t border-amber-900 p-2">
    <label className="block">
      Aynı kaynak arşivini karşılaştır (orijinal ZIP, en fazla 16 MB)
      <input type="file" className="evolution-archive-target mt-1 block max-w-full" accept=".zip"
        disabled={status === "busy"}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void review.check(file);
        }} />
    </label>
    <p>Dosya okunur ancak açılmaz, çalıştırılmaz, saklanmaz veya yüklenmez. Eşleşme, paketin güvenli veya onaylı olduğunu göstermez.</p>
    {report ? <EvolutionArchiveComparisonResult result={report} onDownload={downloadArchiveComparison} />
      : status && <p role="status">{STATUS[status === "busy" ? status : status.kind]}</p>}
    {status && <button type="button" className="evolution-archive-target astral-pill" onClick={() => review.clear()}>Karşılaştırmayı temizle</button>}
  </div>;
}
