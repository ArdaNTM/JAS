export type ReplyAudioDelivery = "scheduled" | "unavailable" | "interrupted";
export type ReplyBeforeStartOutcome = Exclude<ReplyAudioDelivery, "scheduled">;
/** Synchronous, exact authority to retire one part only while it is unplayed. */
export type PendingVoiceClipRetirement = {
  canRetire(): boolean;
  retire(cutServer: boolean): void;
};
export type ReplyAudioListener = (outcome: ReplyAudioDelivery) => void;

type Timer = ReturnType<typeof setTimeout>;
type Entry = { settled: ReplyAudioListener; waitingForEvent: boolean; timer?: Timer };
const MAX_DELIVERY_TICKETS = 32;
// The Core acknowledgement already completed synthesis. This is just an
// event-delivery bound; a queued sentence may legitimately wait much longer.
const EVENT_DEADLINE_MS = 4_000;

/** Local, transcript-free state. No browser timing is evidence of speaker output. */
export function createReplyAudioDelivery(
  clock = {
    start: (callback: () => void, delay: number) => setTimeout(callback, delay),
    cancel: (timer: Timer) => clearTimeout(timer),
  },
) {
  const entries = new Map<string, Entry>();
  function settle(id: string, outcome: ReplyAudioDelivery) {
    const entry = entries.get(id);
    if (!entry) return false;
    entries.delete(id);
    if (entry.timer !== undefined) clock.cancel(entry.timer);
    entry.settled(outcome);
    return true;
  }
  return {
    add(id: string, listener: ReplyAudioListener) {
      if (entries.has(id) || entries.size >= MAX_DELIVERY_TICKETS) return false;
      entries.set(id, { settled: listener, waitingForEvent: true });
      return true;
    },
    acknowledge(id: string, onMissing: () => void) {
      const entry = entries.get(id);
      if (!entry?.waitingForEvent || entry.timer !== undefined) return;
      entry.timer = clock.start(() => {
        if (entries.get(id) !== entry || !entry.waitingForEvent) return;
        onMissing();
        settle(id, "unavailable");
      }, EVENT_DEADLINE_MS);
    },
    queued(id: string) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.waitingForEvent = false;
      if (entry.timer !== undefined) clock.cancel(entry.timer);
      entry.timer = undefined;
    },
    settle,
    clear() {
      for (const id of entries.keys()) settle(id, "interrupted");
    },
  };
}

export function observeReplyAudioBatch(signal: AbortSignal) {
  let pending = 0;
  let completed = false;
  let unavailable = false;
  let interrupted = false;
  let scheduled = false;
  type BatchDelivery = ReplyAudioDelivery | "partial";
  let resolve!: (outcome: BatchDelivery) => void;
  const settled = new Promise<BatchDelivery>(callback => { resolve = callback; });
  const flush = () => {
    if (signal.aborted || (completed && pending === 0)) {
      signal.removeEventListener("abort", flush);
      resolve(signal.aborted || interrupted ? "interrupted"
        : unavailable ? scheduled ? "partial" : "unavailable" : "scheduled");
    }
  };
  if (signal.aborted) flush();
  else signal.addEventListener("abort", flush, { once: true });
  return {
    reserve(): ReplyAudioListener {
      pending += 1;
      let done = false;
      return outcome => {
        if (done) return;
        done = true;
        pending -= 1;
        if (outcome === "unavailable") unavailable = true;
        if (outcome === "interrupted") interrupted = true;
        if (outcome === "scheduled") scheduled = true;
        flush();
      };
    },
    complete() {
      completed = true;
      flush();
      return settled;
    },
  };
}
