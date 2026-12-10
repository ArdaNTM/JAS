/** Passive branch for AURA's own exact first output source only.
 * Availability is opportunistic and never blocks the real playback lane. */
export const FIRST_REPLY_GRAPH_MODULE = "/aura-first-reply-graph.js";

export function watchFirstReplyGraph(context: AudioContext, source: AudioBufferSourceNode,
  startAt: number, duration: number, current: () => boolean, report: (milliseconds: number) => void): () => void {
  let tap: AudioWorkletNode | undefined;
  let silence: GainNode | undefined;
  let stopped = false;
  const close = () => {
    if (stopped) return;
    stopped = true;
    if (tap) {
      tap.port.onmessage = null;
      tap.port.close();
      try { source.disconnect(tap); } catch { /* diagnostic branch may not have connected */ }
      try { tap.disconnect(); } catch { /* optional branch */ }
    }
    try { silence?.disconnect(); } catch { /* optional branch */ }
  };
  if (!current() || context.state !== "running" || !Number.isFinite(startAt) || startAt <= context.currentTime
    || !Number.isFinite(duration) || duration < .03 || duration > 8.1
    || !Number.isFinite(context.sampleRate) || context.sampleRate < 16_000 || context.sampleRate > 96_000
    || typeof AudioWorkletNode === "undefined") return close;
  const firstFrame = Math.round(startAt * context.sampleRate);
  const endFrame = firstFrame + Math.ceil(duration * context.sampleRate);
  const minimumDetectionFrames = 3 * Math.round(context.sampleRate / 100);
  if (!Number.isSafeInteger(firstFrame) || !Number.isSafeInteger(endFrame)) return close;
  try {
    tap = new AudioWorkletNode(context, "aura-first-reply-graph", {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1,
      channelCountMode: "explicit", processorOptions: { firstFrame, endFrame },
    });
    silence = context.createGain();
    silence.gain.value = 0;
    tap.port.onmessage = ({ data }) => {
      if (stopped || !current() || context.state !== "running") return close();
      const frame = data?.frame;
      if (!Number.isSafeInteger(frame) || frame < firstFrame || frame + minimumDetectionFrames > endFrame) return close();
      const elapsed = (frame - firstFrame) * 1_000 / context.sampleRate;
      close();
      report(elapsed);
    };
    source.connect(tap);
    tap.connect(silence);
    silence.connect(context.destination);
    // Constructing the optional branch must never leave a late tap attached.
    if (!current() || context.currentTime >= startAt) close();
  } catch { close(); }
  return close;
}
