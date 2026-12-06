const REPLAY_SYNTHESIS_DEADLINE_MS = 30_000;

export class ReplaySynthesisDeadline extends Error {
  constructor() { super("Yerel ses sağlayıcısından zamanında yanıt alınamadı."); }
}

/** A local replay request has a deadline independent of the current audio buffer.
 * Abort the fetch, settle even if the provider ignores abort, and drop late results. */
export async function boundedReplaySynthesis<Audio>(request: (signal: AbortSignal) => Promise<Audio>,
  parent: AbortSignal, deadlineMs = REPLAY_SYNTHESIS_DEADLINE_MS): Promise<Audio> {
  parent.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(parent.reason);
  parent.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new ReplaySynthesisDeadline()), deadlineMs);
  try {
    return await new Promise<Audio>((resolve, reject) => {
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
      Promise.resolve().then(() => {
        controller.signal.throwIfAborted();
        return request(controller.signal);
      }).then(resolve, reject);
    });
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", abort);
  }
}
