/** Ordered 16 kHz local PCM transport. No intentional batching delay. */
export type AcousticPcmFrame = {
  frames: ArrayBuffer;
  end: boolean;
  quietTailMs?: number;
  /** Same-clock estimate of time spent waiting for the DOM message. */
  workletDeliveryMs?: number;
  receivedAt: number;
  epoch: number;
  possiblePlaybackEcho: boolean;
  /** Local-only identity; never sent with the PCM body. */
  playingReplyAtReceipt?: string;
};
export type AcousticPcmResult = {
  wake_detected: boolean;
  transcript: string;
  listening: boolean;
  complete: boolean;
};
const PCM_MAX_PENDING = 12;
export const ACOUSTIC_CAPTURE_DEADLINE_MS = 1300;
type TransportClock = { arm: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clear: (handle: ReturnType<typeof setTimeout>) => void };

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_BYTES = Uint8Array.from(BASE64_ALPHABET, char => char.charCodeAt(0));
const ASCII_DECODER = new TextDecoder();

/** Encode directly from bytes without intermediate binary strings or spread arguments. */
export function pcmWireFrame(frame: AcousticPcmFrame): { pcm_base64: string; end: boolean } {
  const view = new Uint8Array(frame.frames);
  const bytes = new Uint8Array(Math.ceil(view.length / 3) * 4);
  let i = 0, j = 0;
  for (; i + 2 < view.length; i += 3) {
    const a = view[i], b = view[i + 1], c = view[i + 2];
    bytes[j++] = BASE64_BYTES[a >>> 2];
    bytes[j++] = BASE64_BYTES[((a & 3) << 4) | (b >>> 4)];
    bytes[j++] = BASE64_BYTES[((b & 15) << 2) | (c >>> 6)];
    bytes[j++] = BASE64_BYTES[c & 63];
  }
  if (i < view.length) {
    const a = view[i], hasSecond = i + 1 < view.length, b = hasSecond ? view[i + 1] : 0;
    bytes[j++] = BASE64_BYTES[a >>> 2];
    bytes[j++] = BASE64_BYTES[((a & 3) << 4) | (b >>> 4)];
    bytes[j++] = hasSecond ? BASE64_BYTES[(b & 15) << 2] : 61;
    bytes[j] = 61;
  }
  return { pcm_base64: ASCII_DECODER.decode(bytes), end: frame.end };
}

export function checkedPcmBatch(
  value: unknown, sessionId: string, sent: readonly AcousticPcmFrame[],
): AcousticPcmResult[] | null {
  if (!value || typeof value !== "object" || !("session_id" in value) || value.session_id !== sessionId
      || !("frames" in value) || !Array.isArray(value.frames) || value.frames.length !== sent.length) return null;
  const results: AcousticPcmResult[] = [];
  for (let i = 0; i < sent.length; i++) {
    const row = checkedPcmResult(value.frames[i], sent[i]);
    if (!row) return null;
    results.push(row);
  }
  return results;
}

function checkedPcmResult(value: unknown, sent: AcousticPcmFrame): AcousticPcmResult | null {
  if (!value || typeof value !== "object"
      || !("wake_detected" in value) || typeof value.wake_detected !== "boolean"
      || !("listening" in value) || typeof value.listening !== "boolean"
      || !("transcript" in value) || typeof value.transcript !== "string"
      || value.transcript.length > 8000 || (!sent.end && !!value.transcript)
      || !("complete" in value) || value.complete !== sent.end) return null;
  return { wake_detected: value.wake_detected, listening: value.listening,
    transcript: value.transcript, complete: value.complete };
}

export function checkedSinglePcm(value: unknown, sessionId: string, sent: AcousticPcmFrame): AcousticPcmResult | null {
  if (!value || typeof value !== "object" || !("session_id" in value) || value.session_id !== sessionId) return null;
  return checkedPcmResult(value, sent);
}

export function orderedAcousticPcmTransport(options: {
  maxBatch: 1 | 3;
  now: () => number;
  isCurrent: () => boolean;
  send: (frames: readonly AcousticPcmFrame[], isFresh: () => boolean) => Promise<void>;
  clock?: TransportClock;
  onFault: () => void;
}) {
  const queue: AcousticPcmFrame[] = [];
  let delivering = 0;
  let retired = false;
  let expiration: ReturnType<typeof setTimeout> | null = null;
  const clock = options.clock ?? {
    arm: (callback, delay) => setTimeout(callback, delay), clear: handle => clearTimeout(handle),
  };

  function clearDeadline() {
    if (expiration !== null) clock.clear(expiration);
    expiration = null;
  }

  function cancel() {
    retired = true;
    clearDeadline();
    queue.length = 0;
  }
  function fault() {
    if (retired) return;
    cancel();
    if (options.isCurrent()) options.onFault();
  }
  async function drain() {
    // When idle send immediately; only coalesce frames queued during RTT.
    while (!retired && options.isCurrent() && queue.length > 0) {
      const first = queue.shift()!;
      const batch = [first];
      while (batch.length < options.maxBatch && !batch.at(-1)?.end
        && queue.length > 0 && queue[0].epoch === first.epoch) {
        batch.push(queue.shift()!);
      }
      const deadline = Math.min(...batch.map(frame =>
        frame.receivedAt + ACOUSTIC_CAPTURE_DEADLINE_MS - (frame.workletDeliveryMs ?? 0)));
      if (options.now() >= deadline) {
        fault();
        return;
      }
      delivering = batch.length;
      let settled = false;
      const isFresh = () => {
        if (settled || retired || !options.isCurrent()) return false;
        // A suspended tab may process a queued HTTP completion before timers.
        if (options.now() >= deadline) {
          fault();
          return false;
        }
        return true;
      };
      // The deadline applies to in-flight requests too, even if capture
      // stalls before another worklet message can expose the aged queue.
      const expire = () => {
        if (settled || retired) return;
        const remaining = deadline - options.now();
        if (remaining > 0) expiration = clock.arm(expire, Math.ceil(remaining));
        else fault();
      };
      expiration = clock.arm(expire, Math.ceil(deadline - options.now()));
      try {
        await options.send(batch, isFresh);
      } catch {
        if (options.isCurrent()) fault();
        return;
      } finally {
        settled = true;
        clearDeadline();
        delivering = 0;
      }
    }
  }
  function push(frame: AcousticPcmFrame) {
    if (retired || !options.isCurrent()) return;
    if (delivering + queue.length >= PCM_MAX_PENDING) {
      fault();
      return;
    }
    queue.push(frame);
    if (!delivering) void drain();
  }
  // Called only by the owner of the verified current failed response.
  // The pending list has not crossed the HTTP boundary.
  return { push, cancel, discardPending: () => { queue.length = 0; } };
}

/** One clock/alarm per explicitly active acoustic session. Absence of frames
 * must release capture even when no worklet callback can report the gap. */
export function watchAcousticInput(options: {
  now: () => number;
  isCurrent: () => boolean;
  onLoss: () => void;
  clock?: TransportClock;
}) {
  const clock = options.clock ?? {
    arm: (callback, delay) => setTimeout(callback, delay),
    clear: handle => clearTimeout(handle),
  };
  const OPENING_GRACE_MS = 2400;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let expiresAt: number | null = null;
  let cancelled = false;

  function cancel() {
    cancelled = true;
    if (timer !== null) clock.clear(timer);
    timer = null;
    expiresAt = null;
  }

  function expire() {
    timer = null;
    if (cancelled || expiresAt === null || !options.isCurrent()) return;
    const remaining = expiresAt - options.now();
    if (remaining > 0) timer = clock.arm(expire, Math.ceil(remaining));
    else {
      cancel();
      options.onLoss();
    }
  }

  function begin() {
    if (cancelled || expiresAt !== null || !options.isCurrent()) return;
    expiresAt = options.now() + OPENING_GRACE_MS;
    timer = clock.arm(expire, OPENING_GRACE_MS);
  }

  function frame() {
    if (cancelled || expiresAt === null || !options.isCurrent()) return false;
    const at = options.now();
    if (at >= expiresAt) {
      // As with HTTP, a throttled renderer can dispatch this callback ahead
      // of the alarm that was supposed to expire the capture.
      cancel();
      options.onLoss();
      return false;
    }
    expiresAt = at + ACOUSTIC_CAPTURE_DEADLINE_MS;
    // The existing alarm will see the new absolute deadline. There is no
    // renderer timer allocation on every 100 ms PCM message.
    return true;
  }

  return { begin, frame, cancel };
}
