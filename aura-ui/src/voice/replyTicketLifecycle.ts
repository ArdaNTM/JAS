/** Exact browser transport correlation. Not model authorization, audited
 * spoken output, speaker timing, or conversation-history eligibility. */
type ReplyPhase = "reserved" | "requested" | "queued" | "scheduled";
export type ReplyTicket = Readonly<{ sessionId: string; requestId: string }>;
type ReplyEntry<Details> = {
  ticket: ReplyTicket;
  details?: Details;
  phase: ReplyPhase;
  since: number;
  controller?: AbortController;
};
export type ReplyArrival<Details> = Readonly<{
  ticket: ReplyTicket;
  details: Details | undefined;
  playback: AbortController;
}>;
const CLIP_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ACTIVE_LIMIT = 32;
const REQUEST_MAX_AGE = 120_000;

/**
 * One bounded lane for admitted synthesis requests and their accepted browser
 * output. A newer ticket outranks an older one only while it is outstanding.
 * Finishing or refusing one part never grants or clears a sibling's rights.
 *
 * The hook decides when it may arm requests, how to acknowledge Core and
 * whether a clip may count as heard. This lane keeps those decisions apart
 * from selecting the exact surviving target of a confirmed user cut.
 */
export function createReplyTicketLifecycle<Details>() {
  const active = new Map<string, ReplyEntry<Details>>();
  let playing: ReplyTicket | null = null;

  function find(ticket: ReplyTicket): ReplyEntry<Details> | undefined {
    const entry = active.get(ticket.requestId);
    return entry?.ticket === ticket ? entry : undefined;
  }
  function forget(entry: ReplyEntry<Details>, cancelGraph: boolean) {
    // Drop authority first; abort listeners can fire synchronously.
    if (!active.delete(entry.ticket.requestId)) return;
    if (playing === entry.ticket) playing = null;
    if (cancelGraph) entry.controller?.abort();
  }
  function expire(now: number) {
    for (const entry of active.values()) {
      if ((entry.phase === "reserved" || entry.phase === "requested")
        && (now < entry.since || now - entry.since >= REQUEST_MAX_AGE)) forget(entry, false);
    }
  }

  return {
    reserve(sessionId: string, requestId: string, now: number): ReplyTicket | null {
      if (!sessionId || requestId.length !== 36 || !CLIP_ID.test(requestId) || !Number.isFinite(now)) return null;
      expire(now);
      if (active.has(requestId) || active.size >= ACTIVE_LIMIT) return null;
      const ticket = Object.freeze({ sessionId, requestId });
      active.set(requestId, { ticket, phase: "reserved", since: now });
      return ticket;
    },
    configure(ticket: ReplyTicket, details: Details): boolean {
      const current = find(ticket);
      if (!current || current.phase !== "reserved") return false;
      current.details = details;
      return true;
    },
    issue(ticket: ReplyTicket, now: number): boolean {
      if (!Number.isFinite(now)) return false;
      expire(now);
      const current = find(ticket);
      if (!current || current.phase !== "reserved") return false;
      current.phase = "requested";
      current.since = now;
      // Order by actual dispatch, not reservation or time (two can share a tick).
      active.delete(ticket.requestId);
      active.set(ticket.requestId, current);
      return true;
    },
    accept(sessionId: string, requestId: unknown, now: number): ReplyArrival<Details> | null {
      if (typeof requestId !== "string" || !Number.isFinite(now)) return null;
      expire(now);
      const current = active.get(requestId);
      if (!current || current.phase !== "requested" || current.ticket.sessionId !== sessionId) return null;
      const playback = new AbortController();
      current.controller = playback;
      current.phase = "queued";
      return { ticket: current.ticket, details: current.details, playback };
    },
    schedule(ticket: ReplyTicket): boolean {
      const current = find(ticket);
      if (!current || current.phase !== "queued" || current.controller?.signal.aborted) return false;
      current.phase = "scheduled";
      playing = ticket;
      return true;
    },
    release(ticket: ReplyTicket): boolean {
      const current = find(ticket);
      if (!current) return false;
      forget(current, false);
      return true;
    },
    refuseTransport(ticket: ReplyTicket, negotiated: boolean): boolean {
      const current = find(ticket);
      if (!current) return false;
      // An old HTTP status cannot stop the rendering graph. Legacy playback
      // already consumed its eligibility at Ready. Both still report ACK
      // failures separately to history/privacy.
      if (current.phase === "scheduled" || (current.phase === "queued" && !negotiated)) return false;
      forget(current, true);
      return true;
    },
    stop(sessionId: string, requestId: unknown) {
      if (typeof requestId !== "string") return null;
      const current = active.get(requestId);
      if (!current || current.phase === "reserved" || current.ticket.sessionId !== sessionId) return null;
      const wasPlaying = playing === current.ticket;
      forget(current, true);
      return { details: current.details, wasPlaying };
    },
    target(sessionId: string | null, now: number): string | null {
      if (sessionId === null || !Number.isFinite(now)) return null;
      expire(now);
      let target: string | null = null;
      for (const { ticket, phase } of active.values()) {
        if (phase !== "reserved" && ticket.sessionId === sessionId) target = ticket.requestId;
      }
      return target;
    },
    playing(sessionId: string | null): string | null {
      return playing && playing.sessionId === sessionId ? playing.requestId : null;
    },
    clear() {
      const old = Array.from(active.values());
      active.clear();
      playing = null;
      for (const entry of old) entry.controller?.abort();
    },
  };
}
