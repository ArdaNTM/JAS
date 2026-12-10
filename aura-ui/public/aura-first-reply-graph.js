/* One bounded probe of AURA's own rendered first reply. No microphone,
 * raw audio messages, changes to the audible route, or physical measurement. */
class AuraFirstReplyGraph extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const settings = options.processorOptions;
    this.firstFrame = settings?.firstFrame;
    this.endFrame = settings?.endFrame;
    this.window = Math.round(sampleRate / 100);
    this.limit = this.window * .002 ** 2;
    this.valid = Number.isSafeInteger(this.firstFrame) && this.firstFrame >= 0
      && Number.isSafeInteger(this.endFrame) && this.endFrame - this.firstFrame >= 3 * this.window
      && this.endFrame - this.firstFrame <= Math.ceil(sampleRate * 8.1);
    this.nextFrame = this.firstFrame;
    this.count = 0;
    this.power = 0;
    this.rise = 0;
  }
  process(inputs, outputs) {
    for (const channel of outputs[0] ?? []) channel.fill(0);
    if (!this.valid || currentFrame >= this.endFrame) return false;
    const input = inputs[0]?.[0];
    if (!input) return currentFrame < this.firstFrame;
    const lower = Math.max(0, this.firstFrame - currentFrame);
    const upper = Math.min(input.length, this.endFrame - currentFrame);
    if (upper <= lower) return true;
    // A renderer that attaches after the planned quantum cannot know when
    // this signal started, even if its first delivered samples are loud.
    if (currentFrame + lower !== this.nextFrame) return false;
    this.nextFrame = currentFrame + upper;
    for (let i = lower; i < upper; i++) {
      const sample = input[i];
      if (!Number.isFinite(sample)) return false;
      this.power += sample * sample;
      if (++this.count !== this.window) continue;
      this.rise = this.power >= this.limit ? this.rise + 1 : 0;
      if (this.rise === 3) {
        this.valid = false;
        this.port.postMessage({ frame: currentFrame + i + 1 - 3 * this.window });
        return false;
      }
      this.power = 0;
      this.count = 0;
    }
    return true;
  }
}
registerProcessor("aura-first-reply-graph", AuraFirstReplyGraph);
