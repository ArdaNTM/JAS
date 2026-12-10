/* Zero-output, 100ms mono PCM capture at AudioContext 16 kHz.
 * Capture requires the user's explicit microphone permission.
 * Audio is sent only through the local authenticated speech endpoint.
 */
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
    this.lastRetiredTurn = 0;
    this.port.onmessage = ({ data }) => {
      const turn = data?.discardAfterNativeTurn;
      if (!Number.isSafeInteger(turn) || turn !== this.lastRetiredTurn + 1) return;
      this.lastRetiredTurn = turn;
      // Drop samples and the end detector state from the failed turn,
      // without changing the continuous input clock/device connection.
      this.samples.fill(0);
      this.position = 0;
      this.sumSquares = 0;
      this.speechBlocks = 0;
      this.quietBlocks = 0;
      this.port.postMessage({ nativeTurnDiscarded: turn });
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
      if (this.position === 1600) {
        const voiced = this.sumSquares >= 1600 * this.threshold ** 2;
        if (voiced) {
          this.speechBlocks += this.quietBlocks + 1;
          this.quietBlocks = 0;
        } else if (this.speechBlocks > 0) this.quietBlocks++;
        // Use the audio sample clock, not renderer animation ticks. Quiet
        // samples ride on the same final block, so nothing can overtake it.
        const end = this.speechBlocks > 0 && this.quietBlocks >= (this.speechBlocks > 18 ? 7 : 5);
        const quietTailMs = end ? this.quietBlocks * 100 : null;
        if (end) this.speechBlocks = this.quietBlocks = 0;
        const frames = this.samples.buffer;
        const endFrame = currentFrame + i + 1;
        this.port.postMessage(end ? { frames, end, endFrame, quietTailMs } : { frames, end, endFrame }, [frames]);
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
