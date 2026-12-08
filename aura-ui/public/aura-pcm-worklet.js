/* Zero-output, 100ms mono PCM capture at AudioContext 16 kHz.
 * Capture requires the user's explicit microphone permission.
 * Audio is sent only through the local authenticated speech endpoint.
 */
/* Optional, per-wake command endpoint. These are bounded signal features,
 * not speaker recognition or a claim that the sentence is linguistically done.
 * Keep PCM delivery in the existing 100 ms units.
 */
class AuraCompactEndpoint {
  constructor(threshold) {
    this.threshold = threshold;
    this.reset();
  }
  reset() {
    this.samples = 0;
    this.energy = 0;
    this.peak = 0;
    this.windows = 0;
    this.onset = 0;
    this.firstOnsetStrong = false;
    this.voicedWindows = 0;
    this.strongWindows = 0;
    this.lastActivity = null;
    this.firstVoice = null;
    this.quiet = 0;
    this.marginalRun = 0;
    this.uncertain = false;
    this.hesitation = false;
  }
  push(sample) {
    this.samples++;
    this.energy += sample * sample;
    this.peak = Math.max(this.peak, Math.abs(sample));
    if (this.samples < 320) return;
    this.windows++;
    const rms = Math.sqrt(this.energy / this.samples);
    const quiet = rms < this.threshold * .35 && this.peak < this.threshold * .75;
    const voiced = rms >= this.threshold * .68
      || (rms >= this.threshold * .42 && this.peak >= this.threshold * 1.35);
    const strong = rms >= this.threshold * 1.12;
    this.samples = 0;
    this.energy = this.peak = 0;
    if (this.firstVoice === null) {
      if (!voiced) { this.onset = 0; return; }
      if (++this.onset === 1) { this.firstOnsetStrong = strong; return; }
      this.firstVoice = this.windows - 1;
      this.voicedWindows = 1;
      if (this.firstOnsetStrong) this.strongWindows = 1;
      else this.uncertain = true;
    }
    if (voiced) {
      if (this.quiet >= 6) this.hesitation = true; // >=120 ms inside the turn
      this.lastActivity = this.windows;
      this.voicedWindows++;
      if (strong) this.strongWindows++;
      else this.uncertain = true;
      this.quiet = 0;
      this.marginalRun = 0;
    } else {
      this.quiet++;
      if (!quiet) {
        this.uncertain = true;
        this.marginalRun++;
        // Keep short, quiet endings, but a persistent faint floor must not
        // postpone an uncertain endpoint indefinitely.
        if (this.marginalRun <= 5) this.lastActivity = this.windows;
      }
    }
  }
  tail() {
    if (this.firstVoice === null || this.lastActivity === null) return null;
    const spanMs = (this.lastActivity - this.firstVoice + 1) * 20;
    const quietMs = (this.windows - this.lastActivity) * 20;
    const compact = spanMs <= 1000 && this.voicedWindows >= 8
      && this.strongWindows / this.voicedWindows >= .75 && !this.uncertain && !this.hesitation;
    const minimum = compact ? 320 : spanMs > 1800 ? 700 : 500;
    return quietMs >= minimum ? quietMs : null;
  }
}

class AuraPCMProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const requested = options?.processorOptions?.threshold;
    this.threshold = Number.isFinite(requested) ? Math.min(0.12, Math.max(0.008, requested)) : 0.018;
    this.samples = new Float32Array(1600);
    this.position = 0;
    this.sumSquares = 0;
    this.lastFrame = null;
    this.speechBlocks = 0;
    this.quietBlocks = 0;
    this.compactEndpoint = options?.processorOptions?.acousticEndpoint === "compact"
      ? new AuraCompactEndpoint(this.threshold) : null;
    this.compactRemaining = 0;
    this.compactAlignment = 0;
    if (this.compactEndpoint) this.port.onmessage = event => {
      if (event.data?.type !== "acoustic-endpoint-arm" || typeof event.data.armed !== "boolean") return;
      this.compactRemaining = 0;
      this.compactEndpoint.reset();
      // Do not change policy halfway into a newer clause. If local capture
      // already heard it before the wake-only ACK, finish at the old rate.
      if (event.data.armed && this.speechBlocks === 0
          && this.sumSquares <= this.position * (this.threshold * .35) ** 2) {
        this.compactRemaining = 16000 * 10;
        // An ACK can arrive between audio quanta. Start at the next complete
        // 20 ms window on the wire clock rather than timing the ACK itself.
        this.compactAlignment = (320 - (this.position % 320)) % 320;
      }
    };
  }
  process(inputs, outputs) {
    for (const output of outputs[0] ?? []) output.fill(0);
    const channel = inputs[0]?.[0];
    if (!channel || (this.lastFrame !== null && this.lastFrame !== currentFrame)) {
      if (this.lastFrame !== null) {
        this.port.postMessage({ captureFault: true });
        return false;
      }
      return true;
    }
    for (let i = 0; i < channel.length; i++) {
      const current = channel[i];
      if (!Number.isFinite(current)) {
        this.port.postMessage({ captureFault: true });
        return false;
      }
      const sample = Math.max(-1, Math.min(1, current));
      this.samples[this.position++] = sample;
      this.sumSquares += sample * sample;
      if (this.compactRemaining > 0) {
        if (this.compactAlignment > 0) this.compactAlignment--;
        else this.compactEndpoint.push(sample);
        this.compactRemaining--;
      }
      if (this.position === 1600) {
        const voiced = this.sumSquares >= 1600 * this.threshold ** 2;
        if (voiced) {
          this.speechBlocks += this.quietBlocks + 1;
          this.quietBlocks = 0;
        } else if (this.speechBlocks > 0) this.quietBlocks++;
        // Use the audio sample clock, not renderer animation ticks. Quiet
        // samples ride on the same final block, so nothing can overtake it.
        const adaptive = this.compactRemaining > 0 && this.compactEndpoint.firstVoice !== null;
        const quietTailMs = adaptive ? this.compactEndpoint.tail()
          : this.speechBlocks > 0 && this.quietBlocks >= (this.speechBlocks > 18 ? 7 : 5)
            ? this.quietBlocks * 100 : null;
        const end = quietTailMs !== null;
        if (end) {
          this.speechBlocks = this.quietBlocks = this.compactRemaining = 0;
          this.compactEndpoint?.reset();
        }
        const frames = this.samples.buffer;
        this.port.postMessage(end ? { frames, end, quietTailMs,
          ...(adaptive ? { endpointPolicy: "compact" } : {}) } : { frames, end }, [frames]);
        this.samples = new Float32Array(1600);
        this.position = 0;
        this.sumSquares = 0;
      }
    }
    this.lastFrame = currentFrame + channel.length;
    return true;
  }
}
registerProcessor("aura-pcm-processor", AuraPCMProcessor);

/* Explicitly authorized local capture: send only mono samples to this renderer. */
class AuraContinuousPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.blockSize = Math.round(sampleRate / 10);
    this.frames = new Float32Array(this.blockSize);
    this.position = 0;
    this.lastEnd = null;
  }
  process(inputs, outputs) {
    for (const output of outputs[0] ?? []) output.fill(0);
    const channel = inputs[0]?.[0];
    if (!channel || this.lastEnd !== currentFrame) this.position = 0;
    if (!channel) { this.lastEnd = null; return true; }
    for (let i = 0; i < channel.length; i++) {
      this.frames[this.position++] = channel[i];
      if (this.position === this.blockSize) {
        const frames = this.frames.buffer;
        this.port.postMessage({ frames, endFrame: currentFrame + i + 1 }, [frames]);
        this.frames = new Float32Array(this.blockSize);
        this.position = 0;
      }
    }
    this.lastEnd = currentFrame + channel.length;
    return true;
  }
}
registerProcessor("aura-continuous-pcm", AuraContinuousPcm);
