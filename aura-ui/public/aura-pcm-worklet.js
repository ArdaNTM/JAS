/* Zero-output, 100ms mono PCM capture at AudioContext 16 kHz.
 * Capture requires the user's explicit microphone permission.
 * Audio is sent only through the local authenticated speech endpoint.
 */
class AuraPCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(1600);
    this.position = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.samples[this.position++] = Math.max(-1, Math.min(1, channel[i]));
        if (this.position === 1600) {
          const buffer = this.samples.buffer;
          this.port.postMessage(buffer, [buffer]);
          this.samples = new Float32Array(1600);
          this.position = 0;
        }
      }
    }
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
