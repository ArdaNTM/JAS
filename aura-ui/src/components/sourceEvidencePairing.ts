const DIGEST = /^[a-f0-9]{64}$/;
const LIMIT = 20;
type Pairing =
  | { kind: "matched"; digest: string }
  | { kind: "mismatch" }
  | { kind: "unpaired" }
  | { kind: "rejected" }
  | { kind: "pending" };

type Proposal = { repository: string; package_status?: string | null; source_sha256?: string | null };
type Package = { repository: string; source_sha256: string; status: string;
  sandbox_attested: false; activation_performed: false };

export function pairEvolutionSource(proposal: Proposal, packages: readonly Package[]): Pairing {
  if (proposal.package_status === "STAGING_REJECTED") return { kind: "rejected" };
  if (proposal.package_status !== "READY_FOR_OWNER_REVIEW") return { kind: "pending" };
  const expected = proposal.source_sha256;
  if (typeof expected !== "string" || !DIGEST.test(expected)) return { kind: "unpaired" };
  const relevant = packages.slice(0, LIMIT).filter(row => row?.repository === proposal.repository);
  if (!relevant.length) return { kind: "unpaired" };
  const [candidate] = relevant;
  if (relevant.length !== 1 || candidate.status !== "READY_FOR_OWNER_REVIEW"
      || candidate.sandbox_attested !== false || candidate.activation_performed !== false
      || candidate.source_sha256 !== expected) return { kind: "mismatch" };
  return { kind: "matched", digest: expected };
}
