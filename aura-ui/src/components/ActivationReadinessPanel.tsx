import { useEffect, useRef, useState } from "react";
import { getActivationReadiness } from "../api/client";
import MobileReadinessBoundary from "./MobileReadinessBoundary";
import { compositionSignalLabel, faceReviewReadinessNotice, parseActivationReadiness, type ReadinessId, type ReadinessItem } from "./activationReadiness";

const names: Record<ReadinessId, [string, string, string]> = {
  iot: ["Akıllı cihazlar", "İmzalı bağlantı ve cihaz başına Owner izni ayrı doğrulanır.",
    "Geri alma: ilgili cihazın iznini iptal et; gerçek cihazı denemeden açma."],
  face_review: ["Yüz doğrulama", "Yerel model dosyaları ve kamera izni ayrı doğrulanır. Hazır olmak kimlik kanıtı değildir.",
    "Geri alma: kamerayı bırak ve yüz doğrulamasını kapat; passkey yetkisi değişmez."],
  self_patch_review: ["Kod iyileştirme taslakları", "Yalnızca özel inceleme alanı. Kalıcı uygulama ve birleştirme yok.",
    "Geri alma: taslağı reddet veya izole dalı kaldır; çalışan sürüm değişmez."],
};
const labels = { off: "Kapalı", incomplete: "Hazırlık eksik", configured: "Yapılandırılmış · canlı kabul ayrı" } as const;

export default function ActivationReadinessPanel() {
  const [results, setResults] = useState<ReadinessItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function check() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setResults(null);
    setFailed(false);
    try {
      const report = parseActivationReadiness(await getActivationReadiness(controller.signal));
      if (!report) throw new Error("Incomplete or invalid read-only readiness report");
      if (!controller.signal.aborted) setResults(report);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  return <section aria-label="Güvenli etkinleştirme hazırlığı" className="space-y-2 rounded border border-cyan-900 p-3">
    <h3 className="font-semibold text-cyan-200">Güvenli etkinleştirme hazırlığı</h3>
    <p>Bu kontrol kamera açmaz, cihaza bağlanmaz ve izin vermez.</p>
    <button type="button" className="astral-pill" disabled={loading} onClick={() => void check()}>
      {loading ? "Kontrol ediliyor…" : "Yerel hazırlığı kontrol et"}
    </button>
    {failed && <p role="status">Yerel hazırlık raporu eksik veya doğrulanamadı.</p>}
    {results && <p>Kaynak: Yerel Core’un salt okunur hazırlık raporu. Canlı kullanım ve yetki bu kontrolde sınanmaz.</p>}
    {results?.map(({ id, status, signals }) => <article key={id} className="rounded border border-cyan-950 p-2">
      <h4>{names[id][0]} · {labels[status]}</h4><p>{names[id][1]}</p>
      {signals ? <dl aria-label="Core yapılandırma bulguları" className="my-1 space-y-1">
        {signals.map(({ key, observed }) => <div key={key} className="flex flex-wrap gap-x-2">
          <dt>{compositionSignalLabel[key]}</dt><dd>{observed ? "Evet" : "Hayır"}</dd>
        </div>)}
      </dl> : <p>Bu Core sürümü yalnızca özet durum bildiriyor; yapılandırma ayrıntıları bilinmiyor.</p>}
      {id === "face_review" && <p>{faceReviewReadinessNotice}</p>}
      <p>{names[id][2]}</p>
    </article>)}
    <MobileReadinessBoundary localReportReceived={results !== null} />
  </section>;
}
