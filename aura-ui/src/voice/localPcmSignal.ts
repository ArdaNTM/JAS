/** Digital signal evidence for bounded, canonical mono Piper WAV only.
 * No recording, source modification, or inference about what a listener heard.
 */
export type LocalPcmSignal =
  | { kind: "digital-zero" }
  | { kind: "below-detection" }
  | { kind: "signal"; onsetMs: number; exactPrefix?: { zeroMs: number; durationMs: number } };

const MAX_SCAN_SECONDS = 8;
const WINDOW_MS = 10;
const MIN_SUSTAINED_WINDOWS = 3;
// Conservative diagnostic floor (roughly -54 dBFS), not a playback threshold.
const MIN_RMS = 0.002;

const LEAD_IN_HEADROOM_MS = 50;
const MIN_EXACT_ZERO_SKIP_MS = 50;
const MAX_EXACT_ZERO_SKIP_MS = 1_000;

export function safeFirstReplyOffsetMs(signal: LocalPcmSignal | null, decoded: AudioBuffer): number {
  const prefix = signal?.kind === "signal" ? signal.exactPrefix : undefined;
  // Accept the exact source layout only. AudioContext can resample it, but a
  // different channel layout or duration cannot prove where its zeros end.
  if (!prefix || !Number.isFinite(prefix.zeroMs) || !Number.isFinite(prefix.durationMs)
    || prefix.zeroMs >= prefix.durationMs || decoded.numberOfChannels !== 1 || !Number.isFinite(decoded.duration)
    || Math.abs(decoded.duration * 1_000 - prefix.durationMs) > 2) return 0;
  const offsetMs = Math.min(MAX_EXACT_ZERO_SKIP_MS, prefix.zeroMs - LEAD_IN_HEADROOM_MS);
  return offsetMs >= MIN_EXACT_ZERO_SKIP_MS ? offsetMs : 0;
}

export function inspectLocalPcmSignal(
  buffer: ArrayBuffer, mimeType: string, inspectExactPrefix = false,
): LocalPcmSignal | null {
  if (mimeType !== "audio/wav" || buffer.byteLength < 46
      || buffer.byteLength > 44 + 48_000 * MAX_SCAN_SECONDS * 2) return null;
  const pcm = new DataView(buffer);
  // Only Python wave's canonical RIFF/WAVE PCM layout: alternate metadata,
  // encoded audio, unknown formats and ambiguous lengths remain unclassified.
  if (pcm.getUint32(0) !== 0x52494646 || pcm.getUint32(4, true) !== pcm.byteLength - 8
      || pcm.getUint32(8) !== 0x57415645 || pcm.getUint32(12) !== 0x666d7420
      || pcm.getUint32(16, true) !== 16 || pcm.getUint16(20, true) !== 1
      || pcm.getUint16(22, true) !== 1 || pcm.getUint16(32, true) !== 2
      || pcm.getUint16(34, true) !== 16 || pcm.getUint32(36) !== 0x64617461) return null;
  const rate = pcm.getUint32(24, true);
  const bytes = pcm.getUint32(40, true);
  if (rate < 8_000 || rate > 48_000 || pcm.getUint32(28, true) !== rate * 2
      || bytes !== pcm.byteLength - 44 || bytes % 2 !== 0 || bytes > rate * MAX_SCAN_SECONDS * 2) return null;
  let firstNonZero = -1;
  let squaredSum = 0;
  let sustained = 0;
  const windowSamples = Math.round(rate * WINDOW_MS / 1_000);
  const threshold = windowSamples * (32_768 * MIN_RMS) ** 2;
  for (let frame = 0; frame < bytes / 2; frame++) {
    const sample = pcm.getInt16(44 + frame * 2, true);
    if (sample !== 0 && firstNonZero < 0) firstNonZero = frame;
    squaredSum += sample * sample;
    if ((frame + 1) % windowSamples !== 0) continue;
    sustained = squaredSum >= threshold ? sustained + 1 : 0;
    if (sustained === MIN_SUSTAINED_WINDOWS) {
      return {
        kind: "signal", onsetMs: (frame + 1 - sustained * windowSamples) * 1_000 / rate,
        ...(inspectExactPrefix ? { exactPrefix: {
          zeroMs: firstNonZero * 1_000 / rate, durationMs: (bytes / 2) * 1_000 / rate,
        } } : {}),
      };
    }
    squaredSum = 0;
  }
  return { kind: firstNonZero >= 0 ? "below-detection" : "digital-zero" };
}
