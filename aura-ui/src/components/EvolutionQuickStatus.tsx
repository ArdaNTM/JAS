import { AuraApiError, type ContinuousEvolutionStatus } from "../api/client";
import { astralAttestorLabel } from "./AstralAttestorHealth";

export const evolutionPermissionHint =
  "MCP ile yeni yetenekler keşfedilir. Etkinleştirme için AURA sahibinin izni ve bağımsız doğrulama gerekir.";

export function evolutionQuickError(cause: unknown): string {
  if (cause instanceof AuraApiError) {
    if (cause.status === 401 || cause.status === 403) return "Bu değişiklik için yetkin yok.";
    if (cause.status === 503) return "Kendini geliştirme şu anda kullanılamıyor.";
  }
  return "Kendini geliştirme durumu değiştirilemedi. Yeniden deneyebilirsin.";
}

export default function EvolutionQuickStatus({ status, busy = false }: {
  status: ContinuousEvolutionStatus | null;
  busy?: boolean;
}) {
  if (busy) return <>Değişiklik bekleniyor…</>;
  if (!status) return <>Durum bilgisi yok.</>;
  return <>{status.scanned_candidates} taranan · {status.queued_packages} kuyrukta · {status.active_count} etkin
    <span title="Bağımsız doğrulayıcının durumu bilgi amaçlıdır; işlem izni göstermez.">
      {" · Doğrulayıcı: "}{astralAttestorLabel(status.attestor_health?.state)}
    </span>
  </>;
}
