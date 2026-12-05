const ids = ["iot", "face_review", "self_patch_review"] as const;
const statuses = ["off", "incomplete", "configured"] as const;
export type ReadinessId = typeof ids[number];
type ReadinessStatus = typeof statuses[number];
export type ReadinessItem = { id: ReadinessId; status: ReadinessStatus };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Partial or contradictory readiness must never look like a verified configuration. */
export function parseActivationReadiness(raw: unknown): ReadinessItem[] | null {
  if (!record(raw) || raw.authorization_granted !== false || raw.activation_performed !== false ||
      !Array.isArray(raw.items) || raw.items.length !== ids.length) return null;
  const items = new Map<ReadinessId, ReadinessItem>();
  for (const value of raw.items) {
    if (!record(value)) return null;
    const id = ids.find(candidate => candidate === value.id);
    const status = statuses.find(candidate => candidate === value.status);
    if (!id || !status || items.has(id)) return null;
    items.set(id, { id, status });
  }
  return ids.map(id => items.get(id)!);
}

export const faceReviewReadinessNotice =
  "Bu bilgi yalnızca yüz doğrulama bileşeninin yapılandırmasına aittir. Bu kontrolde yüz veya canlılık doğrulanmaz; kamera izni ya da Owner Passkey oturumu kanıtlanmaz.";
