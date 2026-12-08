/** Ordered 16 kHz local PCM transport. No intentional batching delay. */
export type AcousticPcmFrame = {
  frames: ArrayBuffer;
  end: boolean;
  quietTailMs?: number;
  workletDeliveryMs?: number;
  receivedAt: number;
  epoch: number;
  possiblePlaybackEcho: boolean;
};
export type AcousticPcmResult = {
  wake_detected: boolean;
  transcript: string;
  listening: boolean;
  complete: boolean;
};
const PCM_MAX_PENDING = 12;
const PCM_MAX_AGE_MS = 1300;

export function pcmWireFrame(frame: AcousticPcmFrame): { pcm_base64: string; end: boolean } {
  const view = new Uint8Array(frame.frames);
  let binary = "";
  for (let offset = 0; offset < view.length; offset += 4096) {
    binary += String.fromCharCode(...view.subarray(offset, offset + 4096));
  }
  return { pcm_base64: btoa(binary), end: frame.end };
}

export function checkedPcmBatch(
  value: unknown, sessionId: string, sent: readonly AcousticPcmFrame[],
): AcousticPcmResult[] | null {
  if (!value || typeof value !== "object" || !("session_id" in value) || value.session_id !== sessionId
      || !("frames" in value) || !Array.isArray(value.frames) || value.frames.length !== sent.length) return null;
  const results: AcousticPcmResult[] = [];
  for (let i = 0; i < sent.length; i++) {
    const row: unknown = value.frames[i];
    if (!row || typeof row !== "object"
      || !("wake_detected" in row) || typeof row.wake_detected !== "boolean"
      || !("listening" in row) || typeof row.listening !== "boolean"
      || !("transcript" in row) || typeof row.transcript !== "string"
      || row.transcript.length > 8000 || (!sent[i].end && !!row.transcript)
      || !("complete" in row) || row.complete !== sent[i].end) return null;
    results.push({ wake_detected: row.wake_detected, listening: row.listening,
      transcript: row.transcript, complete: row.complete });
  }
  return results;
}

export function orderedAcousticPcmTransport(options: {
  maxBatch: 1 | 3;
  now: () => number;
  isCurrent: () => boolean;
  send: (frames: readonly AcousticPcmFrame[]) => Promise<void>;
  onFault: () => void;
}) {
  const queue: AcousticPcmFrame[] = [];
  let delivering = 0;
  let retired = false;

  function cancel() {
    retired = true;
    queue.length = 0;
  }
  function fault() {
    if (retired) return;
    cancel();
    options.onFault();
  }
  async function drain() {
    // When idle send immediately; only coalesce frames queued during RTT.
    while (!retired && options.isCurrent() && queue.length > 0) {
      const first = queue.shift()!;
      if (options.now() - first.receivedAt > PCM_MAX_AGE_MS) {
        fault();
        return;
      }
      const batch = [first];
      while (batch.length < options.maxBatch && !batch.at(-1)?.end
        && queue.length > 0 && queue[0].epoch === first.epoch) {
        batch.push(queue.shift()!);
      }
      delivering = batch.length;
      try {
        await options.send(batch);
      } catch {
        if (options.isCurrent()) fault();
        return;
      } finally {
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
  return { push, cancel };
}
