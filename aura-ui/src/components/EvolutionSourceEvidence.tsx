import EvolutionLocalArchiveCheck from "./EvolutionLocalArchiveCheck";
import { pairEvolutionSource } from "./sourceEvidencePairing";

type Inputs = Parameters<typeof pairEvolutionSource>;
export default function EvolutionSourceEvidence({ proposal, packages }: {
  proposal: Inputs[0]; packages: Inputs[1];
}) {
  const match = pairEvolutionSource(proposal, packages);
  const title = {
    matched: "Önerinin kaynak özeti ile statik paket kaydı eşleşiyor.",
    mismatch: "Statik paket kaydı çelişkili; bu öneri için eşleşme doğrulanmadı.",
    unpaired: "Bu öneri için bu görünümde eşleşen statik paket kanıtı yok.",
    rejected: "Hazırlama reddedildi; kaynak güvenliği doğrulanmadı.",
    pending: "Hazırlama ve inceleme bekleniyor.",
  }[match.kind];
  return <div className="mt-2 space-y-1 text-[10px] text-amber-300">
    <p>{title}</p>
    {match.kind === "matched" && <>
      <p className="break-all font-mono">SHA-256: {match.digest}</p>
      <EvolutionLocalArchiveCheck key={JSON.stringify([proposal.repository, match.digest])} digest={match.digest} />
    </>}
    <ul className="list-disc pl-4">
      <li>Bağımsız yalıtılmış test sonucu doğrulanmadı.</li>
      <li>Bu öneriyle ilişkilendirilmiş kod değişikliği veya PR kanıtı bu görünümde yok.</li>
      <li>Sahip onayı ayrı; bu inceleme çalıştırma veya onay yetkisi vermez.</li>
    </ul>
  </div>;
}
