import { createSpectrumPublisher } from "./audioSpectrum.ts";

type Playback = { stop: () => void };

/** Cancellable, ordered Web Audio playback for generated local speech chunks. */
export class OrderedAudioPlayback {
  private context: AudioContext | null = null;
  private tail: Promise<void> = Promise.resolve();
  private generation = 0;
  private current: Playback | null = null;

  private async audioContext(): Promise<AudioContext> {
    if (!this.context || this.context.state === "closed") this.context = new AudioContext();
    const context = this.context;
    if (context.state === "suspended") await context.resume();
    return context;
  }

  async prepare(): Promise<void> { await this.audioContext(); }

  enqueue(blob: Blob, onScheduled?: () => void, rate = 1): Promise<void> {
    const generation = this.generation;
    const valid = () => generation === this.generation;
    const job = async () => {
      if (!valid()) return;
      const context = await this.audioContext();
      if (!valid()) return;
      const data = await blob.arrayBuffer();
      if (!valid()) return;
      const decoded = await context.decodeAudioData(data);
      if (!valid()) return;
      await new Promise<void>((resolve, reject) => {
        const source = context.createBufferSource();
        const analyser = context.createAnalyser();
        let frame: number | null = null;
        let done = false;
        let scheduled = false;
        const finish = (stop: boolean) => {
          if (done) return;
          done = true;
          if (this.current === playback) this.current = null;
          if (frame !== null) cancelAnimationFrame(frame);
          source.onended = null;
          if (stop && scheduled) {
            try { source.stop(); } catch { /* already stopped */ }
          }
          source.disconnect();
          analyser.disconnect();
          if (scheduled) window.dispatchEvent(new CustomEvent("aura:audio-energy", { detail: 0 }));
        };
        const playback: Playback = { stop: () => { finish(true); resolve(); } };
        this.current = playback;
        try {
          source.buffer = decoded;
          source.playbackRate.value = Number.isFinite(rate) ? Math.min(1.25, Math.max(0.75, rate)) : 1;
          analyser.fftSize = 256;
          source.connect(analyser);
          analyser.connect(context.destination);
          const samples = new Float32Array(analyser.fftSize);
          const publishSpectrum = createSpectrumPublisher(analyser, "playback");
          const level = () => {
            if (done || !valid()) return;
            analyser.getFloatTimeDomainData(samples);
            publishSpectrum();
            const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
            window.dispatchEvent(new CustomEvent("aura:audio-energy", { detail: Math.min(1, rms * 5) }));
            if (!done && valid()) frame = requestAnimationFrame(level);
          };
          source.onended = () => { finish(false); resolve(); };
          source.start();
          scheduled = true;
          // start() accepting the buffer is not evidence that a speaker emitted sound.
          onScheduled?.();
          level();
        } catch (error) {
          finish(true);
          reject(error);
        }
      });
    };
    this.tail = this.tail.then(job, job);
    return this.tail;
  }

  cancel(): void {
    this.generation += 1;
    this.current?.stop();
    this.tail = Promise.resolve();
  }

  async close(): Promise<void> {
    const context = this.context;
    this.context = null;
    this.cancel();
    if (context && context.state !== "closed") await context.close();
  }
}
