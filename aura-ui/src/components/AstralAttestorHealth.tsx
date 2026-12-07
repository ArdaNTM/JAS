import type { ContinuousEvolutionStatus } from "../api/client";

type AttestorHealth = NonNullable<ContinuousEvolutionStatus["attestor_health"]>;
const labels = {
  UNKNOWN: "Durum bilinmiyor",
  STARTING: "Başlatılıyor",
  SCANNING: "Tarama yapılıyor",
  IDLE: "Yeni tarama bekleniyor",
  ERROR: "Tarama hatası",
  STOPPED: "Durduruldu",
  STALE: "Yaşam sinyali gecikti",
  DEGRADED: "Tarama beklenenden uzun sürüyor",
} satisfies Record<AttestorHealth["state"], string>;

function knownAttestorState(state: unknown): keyof typeof labels {
  return typeof state === "string" && Object.hasOwn(labels, state) ? state as keyof typeof labels : "UNKNOWN";
}
export function astralAttestorLabel(state: unknown): string {
  return labels[knownAttestorState(state)];
}

function Timestamp({ label, seconds }: { label: string; seconds?: number }) {
  // Avoid formatting missing or invalid values as the Unix epoch or leaking server strings.
  const date = typeof seconds === "number" && Number.isSafeInteger(seconds) && seconds > 0
    ? new Date(seconds * 1000) : null;
  const valid = date && Number.isFinite(date.getTime());
  return <div><dt>{label}</dt><dd>{valid
    ? <time dateTime={date.toISOString()}>{date.toLocaleString("tr-TR")}</time> : "Kayıt yok"}</dd></div>;
}

export default function AstralAttestorHealth({ status }: { status: ContinuousEvolutionStatus | null }) {
  const health = status?.attestor_health;
  const state = health?.state;
  const known = knownAttestorState(state);
  const reportedError = typeof health?.last_error === "string" && health.last_error.length > 0;
  const healthy = (known === "IDLE" || known === "SCANNING") && !reportedError;
  return (
    <section className="astral-card" aria-label="Bağımsız doğrulayıcı">
      <h3>BAĞIMSIZ DOĞRULAYICI</h3>
      <p className="astral-indicator" data-healthy={healthy} role="status">{labels[known]}</p>
      {reportedError && <p>Doğrulayıcı son işlemde bir hata bildirdi. Teknik ayrıntılar bu panelde gösterilmez.</p>}
      <dl className="astral-health-timestamps" aria-label="Doğrulayıcı zaman kayıtları">
        <Timestamp label="Son yaşam sinyali" seconds={health?.heartbeat} />
        <Timestamp label="Son başarılı tarama" seconds={health?.last_success} />
        <Timestamp label="Son yenileme" seconds={health?.last_renewal} />
      </dl>
      <p>{status ? status.active_count + " etkin evrim yeteneği · " + status.queued_packages + " kuyrukta" : "Evrim durumu alınamadı."}</p>
      <small>Zaman kayıtları bilgi amaçlıdır; işlem izni göstermez.</small>
    </section>
  );
}
