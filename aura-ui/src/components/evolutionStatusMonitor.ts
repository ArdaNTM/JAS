import type { ContinuousEvolutionStatus } from "../api/client";

type Status = Pick<ContinuousEvolutionStatus, "state" | "scanned_candidates" | "queued_packages" | "active_count">;
export type MonitorState =
  | { kind: "checking" }
  | { kind: "unavailable"; changeUnconfirmed?: true }
  | { kind: "ready"; status: Status };

export function readContinuousStatus(value: unknown): Status | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if ((row.state !== "IDLE" && row.state !== "RUNNING")
      || row.owner_delegation_required !== true || row.independent_attestation_required !== true
      || row.gateway_required !== true) return null;
  const { scanned_candidates, queued_packages, active_count } = row;
  const count = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
  if (!count(scanned_candidates) || !count(queued_packages) || !count(active_count)) return null;
  return { state: row.state, scanned_candidates, queued_packages, active_count };
}

/** A local status read never overwrites a newer user-requested state change. */
export function createEvolutionStatusMonitor(
  read: (signal: AbortSignal) => Promise<unknown>,
  change: (enabled: boolean, signal: AbortSignal) => Promise<unknown>,
  publish: (view: MonitorState) => void,
  deadlineMs = 5_000,
) {
  let current: AbortController | null = null;
  let writing = false;
  let last: Status | null = null;
  let closed = false;

  async function run(enabled?: boolean) {
    if (closed || writing || (enabled === undefined && current)) return;
    if (enabled !== undefined) current?.abort();
    writing = enabled !== undefined;
    const controller = new AbortController();
    current = controller;
    if (writing) {
      last = null;
      publish({ kind: "checking" });
    }
    let resolveTimeout: (value: null) => void = () => {};
    const timeout = new Promise<null>(resolve => { resolveTimeout = resolve; });
    const abort = () => resolveTimeout(null);
    controller.signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => controller.abort(), deadlineMs);
    let status: Status | null = null;
    try {
      const result = await Promise.race([timeout,
        enabled === undefined ? read(controller.signal) : change(enabled, controller.signal)]);
      status = readContinuousStatus(result);
    } catch { /* a failed read is not permission or an inactive state */ }
    finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", abort);
    }
    if (closed || current !== controller) return;
    current = null;
    writing = false;
    last = status;
    publish(status ? { kind: "ready", status }
      : enabled === undefined ? { kind: "unavailable" } : { kind: "unavailable", changeUnconfirmed: true });
  }
  return {
    refresh: () => run(),
    toggle: () => last ? run(last.state !== "RUNNING") : Promise.resolve(),
    close() { closed = true; current?.abort(); current = null; },
  };
}
