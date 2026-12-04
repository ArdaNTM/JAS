import { useEffect, useRef, useState } from "react";
import { getActivationReadiness } from "../api/client";

type Report = Awaited<ReturnType<typeof getActivationReadiness>>;
const names: Record<Report["items"][number]["id"], [string, string, string]> = {
  iot: ["Akıllı cihazlar", "İmzalı bağlantı ve cihaz başına Owner izni ayrı doğrulanır.",
    "Geri alma: ilgili cihazın iznini iptal et; gerçek cihazı denemeden açma."],
  face_review: ["Yüz doğrulama", "Yerel model dosyaları ve kamera izni ayrı doğrulanır. Hazır olmak kimlik kanıtı değildir.",
    "Geri alma: kamerayı bırak ve yüz doğrulamasını kapat; passkey yetkisi değişmez."],
  self_patch_review: ["Kod iyileştirme taslakları", "Yalnızca özel inceleme alanı. Kalıcı uygulama ve birleştirme yok.",
    "Geri alma: taslağı reddet veya izole dalı kaldır; çalışan sürüm değişmez."],
};
const labels = { off: "Kapalı", incomplete: "Hazırlık eksik", configured: "Yapılandırılmış · canlı kabul ayrı" } as const;

export default function ActivationReadinessPanel() {
  const [results, setResults] = useState<Report["items"] | null>(null);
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
      const report = await getActivationReadiness(controller.signal);
      if (report.authorization_granted !== false || report.activation_performed !== false || !Array.isArray(report.items)) {
        throw new Error("Not a read-only readiness report");
      }
      if (!controller.signal.aborted) setResults(report.items);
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
    {failed && <p role="status">Yerel Owner hazırlık durumu alınamadı.</p>}
    {results?.map(({ id, status }) => names[id] && labels[status] && <article key={id} className="rounded border border-cyan-950 p-2">
      <h4>{names[id][0]} · {labels[status]}</h4><p>{names[id][1]}</p><p>{names[id][2]}</p>
    </article>)}
  </section>;
}
