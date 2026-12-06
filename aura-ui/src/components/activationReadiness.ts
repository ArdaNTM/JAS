const ids = ["iot", "face_review", "self_patch_review"] as const;
type Id = typeof ids[number];
type Status = "off" | "incomplete" | "configured";
type Item = { id: Id; status: Status };
type Reason = "unauthorized" | "unsupported" | "unavailable" | "unverified" | "timeout";
export type ActivationReadinessResult =
  | { kind: "report"; items: Item[] }
  | { kind: Reason | "cancelled" };

const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

export function readActivationReadiness(raw: unknown): Item[] | null {
  if (!record(raw) || raw.authorization_granted !== false || raw.activation_performed !== false
      || !Array.isArray(raw.items) || raw.items.length !== ids.length) return null;
  const found = new Map<Id, Status>();
  for (const row of raw.items) {
    if (!record(row)) return null;
    const id = ids.find(candidate => candidate === row.id);
    const status = row.status;
    if (!id || found.has(id) || (status !== "off" && status !== "incomplete" && status !== "configured")) return null;
    found.set(id, status);
  }
  return ids.map(id => ({ id, status: found.get(id)! }));
}

/** An incomplete or late response may never become a valid looking partial result. */
export async function inspectActivationReadiness(
  signal: AbortSignal, read: (signal: AbortSignal) => Promise<unknown>, timeoutMs = 5_000,
): Promise<ActivationReadinessResult> {
  if (signal.aborted) return { kind: "cancelled" };
  const local = new AbortController();
  let resolveStop: (result: ActivationReadinessResult) => void = () => {};
  const abandoned = new Promise<ActivationReadinessResult>(resolve => { resolveStop = resolve; });
  function stop(kind: "cancelled" | "timeout") {
    resolveStop({ kind });
    local.abort();
  }
  const cancel = () => stop("cancelled");
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => stop("timeout"), timeoutMs);
  async function load(): Promise<ActivationReadinessResult> {
    try {
      const items = readActivationReadiness(await read(local.signal));
      return items ? { kind: "report", items } : { kind: "unverified" };
    } catch (error) {
      const status = record(error) && error.status;
      if (status === 401 || status === 403) return { kind: "unauthorized" };
      if (status === 404 || status === 405) return { kind: "unsupported" };
      if (error instanceof SyntaxError) return { kind: "unverified" };
      return { kind: "unavailable" };
    }
  }
  try {
    return await Promise.race([abandoned, load()]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    local.abort();
  }
}
