import { useEffect, useMemo, useState } from "react";
import { createEvolutionArchiveReview, type ArchiveMatch } from "./evolutionArchiveMatch";

const STATUS: Record<ArchiveMatch | "busy", string> = {
  busy: "Arşivin SHA-256 özeti bu cihazda hesaplanıyor…",
  match: "Seçilen arşivin baytları kayıtlı SHA-256 özetiyle eşleşti.",
  mismatch: "Seçilen arşiv kayıtlı özetle eşleşmedi. Aynı paketin kanıtı olarak kullanma.",
  size: "1 bayt ile 16 MB arasında bir arşiv seç.",
  unavailable: "Dosya özeti bu cihazda karşılaştırılamadı.",
};

export default function EvolutionLocalArchiveCheck({ digest }: { digest: string }) {
  const [status, setStatus] = useState<ArchiveMatch | "busy" | null>(null);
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
    {status && <p role="status">{STATUS[status]}</p>}
    {status && <button type="button" className="evolution-archive-target astral-pill" onClick={() => review.clear()}>Karşılaştırmayı temizle</button>}
  </div>;
}
