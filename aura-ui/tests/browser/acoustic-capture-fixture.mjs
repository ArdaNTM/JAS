/** Synthetic PCM and mute-only playback fixtures. Never request native devices. */
export async function installSyntheticAcousticCapture(context, { simulateLateBatch = false, holdOutputResume = false, realEventStream = false, realWavDecode = false } = {}) {
  await context.addInitScript(({ simulateLateBatch = false, holdOutputResume = false, realEventStream = false, realWavDecode = false }) => {
    window.__voice = {
      captures: 0, closed: 0, outputContexts: 0, outputResumes: 0, outputCloses: 0, outputDecodes: 0, aborts: [], events: [], frames: [], tracks: [], sources: 0, stoppedSources: 0, outputs: [],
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
        this.fixtureOutput = options?.sampleRate === undefined;
        if (this.fixtureOutput) stats.outputContexts++;
        this.state = this.fixtureOutput && holdOutputResume ? "suspended" : "running";
        this.currentTime = 0;
        this.destination = {};
        this.audioWorklet = { addModule: async () => {} };
      }
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { connect() {}, disconnect() {}, frequencyBinCount: 512,
        getFloatTimeDomainData(out) { out.fill(0); }, getByteFrequencyData(out) { out.fill(0); } }; }
      createGain() { return { connect() {}, disconnect() {}, gain: { value: 1 } }; }
      resume() {
        if (this.fixtureOutput) stats.outputResumes++;
        if (!holdOutputResume || !this.fixtureOutput) { this.state = "running"; return Promise.resolve(); }
        return new Promise(resolve => {
          stats.releaseOutputResume = () => {
            if (this.state !== "closed") this.state = "running";
            resolve();
          };
        });
      }
      async decodeAudioData(data) {
        if (this.fixtureOutput) stats.outputDecodes++;
        if (realWavDecode && this.fixtureOutput) {
          // Browser WAV decoding only. The offline graph is never rendered or
          // connected to a physical destination, even by the fixture.
          const decode = new OfflineAudioContext(1, 16_000, 16_000);
          return await decode.decodeAudioData(data);
        }
        return { duration: 20, fixture: new Uint8Array(data)[0] };
      }
      createBufferSource() {
        return { connect() {}, disconnect() {}, playbackRate: { value: 1 },
          start() { stats.sources++; stats.outputs.push(this); stats.lastSyntheticSource = this.buffer.fixture; },
          stop() { stats.stoppedSources++; } };
      }
      addEventListener() {}
      removeEventListener() {}
      async close() { this.state = "closed"; if (this.fixtureOutput) stats.outputCloses++; }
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
    if (!realEventStream) Object.defineProperty(window, "EventSource", { value: FixtureEventSource });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => {
      stats.captures++;
      class FixtureTrack extends EventTarget {
        readyState = "live";
        stops = 0;
        getSettings() { return { echoCancellation: true }; }
        stop() { this.readyState = "ended"; this.stops++; }
        // Test simulation of adapter removal, not a physical media action.
        deliverDeviceEnd() { this.readyState = "ended"; this.dispatchEvent(new Event("ended")); }
      }
      const track = new FixtureTrack();
      stats.tracks.push(track);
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
  }, { simulateLateBatch, holdOutputResume, realEventStream, realWavDecode });
}
