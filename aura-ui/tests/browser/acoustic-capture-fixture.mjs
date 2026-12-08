/** Synthetic PCM and mute-only playback fixtures. Never request native devices. */
export async function installSyntheticAcousticCapture(context, { simulateLateBatch = false } = {}) {
  await context.addInitScript(({ simulateLateBatch = false }) => {
    window.__voice = {
      captures: 0, closed: 0, aborts: [], events: [], frames: [], sources: 0, stoppedSources: 0, outputs: [],
    };
    const stats = window.__voice;
    class FixtureEventSource {
      constructor() {
        stats.events.push(this);
        setTimeout(() => this.onopen?.(), 0);
      }
      close() { this.closed = true; }
    }
    class FixtureContext {
      constructor(options) {
        this.sampleRate = options?.sampleRate ?? 16000;
        this.state = "running";
        this.currentTime = 0;
        this.destination = {};
        this.audioWorklet = { addModule: async () => {} };
      }
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { connect() {}, disconnect() {}, frequencyBinCount: 512,
        getFloatTimeDomainData(out) { out.fill(0); }, getByteFrequencyData(out) { out.fill(0); } }; }
      createGain() { return { connect() {}, disconnect() {}, gain: { value: 1 } }; }
      async decodeAudioData(data) { return { duration: 20, fixture: new Uint8Array(data)[0] }; }
      createBufferSource() {
        return { connect() {}, disconnect() {}, playbackRate: { value: 1 },
          start() { stats.sources++; stats.outputs.push(this); stats.lastSyntheticSource = this.buffer.fixture; },
          stop() { stats.stoppedSources++; } };
      }
      addEventListener() {}
      removeEventListener() {}
      async close() {}
    }
    class FixtureNode {
      constructor() {
        this.port = { close() { stats.closed++; } };
        stats.frames.push(frame => this.port.onmessage?.({ data: frame }));
      }
      connect() {}
      disconnect() {}
    }
    Object.defineProperty(window, "AudioContext", { value: FixtureContext });
    Object.defineProperty(window, "AudioWorkletNode", { value: FixtureNode });
    Object.defineProperty(window, "EventSource", { value: FixtureEventSource });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => {
      stats.captures++;
      const track = { getSettings: () => ({ echoCancellation: true }), stop() {} };
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    } });
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (String(input).endsWith("/api/assistant/respond/stream")) {
        const { message } = JSON.parse(init.body);
        init.signal?.addEventListener("abort", () => stats.aborts.push(message), { once: true });
      }
      // Test ownership even when an already-sent response outruns abort.
      if (simulateLateBatch && String(input).endsWith("/api/speech/sessions/pcm-batch")) {
        return nativeFetch(input, { ...init, signal: undefined });
      }
      return nativeFetch(input, init);
    };
  }, { simulateLateBatch });
}
