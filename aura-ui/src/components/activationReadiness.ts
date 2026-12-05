const ids = ["iot", "face_review", "self_patch_review"] as const;
const statuses = ["off", "incomplete", "configured"] as const;
export type ReadinessId = typeof ids[number];
type ReadinessStatus = typeof statuses[number];
const requiredChecks = {
  iot: ["adapter_present"],
  face_review: ["model_configuration_validated", "adapter_present"],
  self_patch_review: ["review_area_configured"],
} as const;
type CompositionCheck = typeof requiredChecks[ReadinessId][number];
type CompositionSignal = CompositionCheck | "requested";
export type ReadinessItem = {
  id: ReadinessId;
  status: ReadinessStatus;
  signals?: { key: CompositionSignal; observed: boolean }[];
};

export const compositionSignalLabel: Readonly<Record<CompositionSignal, string>> = {
  requested: "Core yapılandırmasında istendi",
  adapter_present: "Core bileşeni mevcut",
  model_configuration_validated: "Model yapılandırması doğrulandı",
  review_area_configured: "İnceleme alanı yapılandırıldı",
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Partial or contradictory readiness must never look like a verified configuration. */
export function parseActivationReadiness(raw: unknown): ReadinessItem[] | null {
  if (!record(raw) || raw.authorization_granted !== false || raw.activation_performed !== false ||
      !Array.isArray(raw.items) || raw.items.length !== ids.length) return null;
  const hasScope = Object.hasOwn(raw, "evidence_scope");
  if (hasScope && raw.evidence_scope !== "core_composition_v1") return null;
  const items = new Map<ReadinessId, ReadinessItem>();
  for (const value of raw.items) {
    if (!record(value)) return null;
    const id = ids.find(candidate => candidate === value.id);
    const status = statuses.find(candidate => candidate === value.status);
    if (!id || !status || items.has(id)) return null;
    if (!hasScope) {
      // Older local Cores expose only status. Do not infer the underlying facts.
      if (Object.hasOwn(value, "configuration")) return null;
      items.set(id, { id, status });
      continue;
    }
    const evidence = value.configuration;
    const checks: readonly CompositionCheck[] = requiredChecks[id];
    if (!record(evidence) || Object.keys(evidence).length !== checks.length + 1 ||
        typeof evidence.requested !== "boolean" ||
        checks.some(key => typeof evidence[key] !== "boolean")) return null;
    const derivedStatus = !evidence.requested ? "off"
      : checks.every(key => evidence[key] === true) ? "configured" : "incomplete";
    if (status !== derivedStatus) return null;
    const signals = (["requested", ...checks] as const).map(key => ({ key, observed: evidence[key] === true }));
    items.set(id, { id, status, signals });
  }
  return ids.map(id => items.get(id)!);
}

export const faceReviewReadinessNotice =
  "Bu bilgi yalnızca yüz doğrulama bileşeninin yapılandırmasına aittir. Bu kontrolde yüz veya canlılık doğrulanmaz; kamera izni ya da Owner Passkey oturumu kanıtlanmaz.";
