const MAX_PENDING = 32;
const MAX_WAIT_MS = 120_000;
const REQUEST_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

/** Bounded local correlation, not authority. Audio consumes; an already applied control may test repeat echoes. */
export function createSpeechRequestTracker() {
  const pending = new Map<string, number>();
  function prune(now: number) {
    for (const [id, issued] of pending) {
      if (now < issued || now - issued >= MAX_WAIT_MS) pending.delete(id);
    }
  }
  return {
    add(id: string, now: number) {
      if (!REQUEST_ID.test(id) || !Number.isFinite(now)) return false;
      prune(now);
      if (pending.has(id) || pending.size >= MAX_PENDING) return false;
      pending.set(id, now);
      return true;
    },
    consume(id: unknown, now: number) {
      if (typeof id !== "string" || !Number.isFinite(now)) return false;
      prune(now);
      return pending.delete(id);
    },
    has(id: unknown, now: number) {
      if (typeof id !== "string" || !Number.isFinite(now)) return false;
      prune(now);
      return pending.has(id);
    },
    revoke(id: string) { pending.delete(id); },
    clear() { pending.clear(); },
  };
}
