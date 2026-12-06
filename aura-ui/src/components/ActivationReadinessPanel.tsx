import { useEffect, useRef, useState } from "react";
import { getActivationReadiness } from "../api/client";
import { inspectActivationReadiness, type ActivationReadinessResult } from "./activationReadiness";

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
const warnings = {
  unauthorized: "Hazırlık bilgisi için yetkili bir yerel sahip oturumu gerekir.",
  unsupported: "Bu AURA sürümü hazırlık raporunu sunmuyor.",
  unavailable: "Yerel hazırlık hizmetine ulaşılamadı.",
  unverified: "Hazırlık raporu eksik veya doğrulanamadı.",
  timeout: "Hazırlık hizmeti zamanında yanıt vermedi.",
  cancelled: "Hazırlık kontrolü durduruldu.",
};

export default function ActivationReadinessPanel() {
  const [result, setResult] = useState<ActivationReadinessResult | null>(null);
  const [loading, setLoading] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function check() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setResult(null);
    const next = await inspectActivationReadiness(controller.signal, getActivationReadiness);
    if (active.current !== controller || controller.signal.aborted) return;
    active.current = null;
    setResult(next);
    setLoading(false);
  }
  function stop() {
    active.current?.abort();
    active.current = null;
    setLoading(false);
    setResult({ kind: "cancelled" });
  }

  return <section aria-label="Güvenli etkinleştirme hazırlığı" className="space-y-2 rounded border border-cyan-900 p-3">
    <h3 className="font-semibold text-cyan-200">Güvenli etkinleştirme hazırlığı</h3>
    <p>Bu kontrol kamera açmaz, cihaza bağlanmaz ve izin vermez.</p>
    <button type="button" className="astral-pill" disabled={loading} onClick={() => void check()}>
      {loading ? "Kontrol ediliyor…" : "Yerel hazırlığı kontrol et"}
    </button>
    {loading && <button type="button" className="astral-pill" onClick={stop}>Kontrolü durdur</button>}
    {result && result.kind !== "report" && <p role="status">{warnings[result.kind]} Hiçbir hazırlık sonucu çıkarılmadı.</p>}
    {result?.kind === "report" && <p role="status">Yalnız yapılandırma kontrol edildi. Windows üzerinde canlı doğrulama yapılmadı.</p>}
    {result?.kind === "report" && result.items.map(({ id, status }) => <article key={id} className="rounded border border-cyan-950 p-2">
      <h4>{names[id][0]} · {labels[status]}</h4><p>{names[id][1]}</p><p>{names[id][2]}</p>
    </article>)}
  </section>;
}
