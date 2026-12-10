/** Synthetic PCM and mute-only playback fixtures. Never request native devices. */
export async function installSyntheticAcousticCapture(context, { simulateLateBatch = false, holdOutputResume = false, realEventStream = false, realWavDecode = false, offlineTimeline = "", holdCapturePreparation = false, observeGraph = false, observeInputReset = false } = {}) {
  await context.addInitScript(({ simulateLateBatch = false, holdOutputResume = false, realEventStream = false, realWavDecode = false, offlineTimeline = "", holdCapturePreparation = false, observeGraph = false, observeInputReset = false }) => {
    window.__voice = {
      captures: 0, closed: 0, outputContexts: 0, outputResumes: 0, outputCloses: 0, outputDecodes: 0, aborts: [], events: [], frames: [], tracks: [], sources: 0, stoppedSources: 0, outputs: [], ttsAborts: [],
    };
    const stats = window.__voice;
    const NativeWorkletNode = window.AudioWorkletNode;
    if (observeInputReset) stats.inputResets = [];
    if (observeGraph) Object.assign(stats, { graphModules: 0, graphTaps: 0, graphMarkers: 0 });
    if (holdCapturePreparation) {
      Object.assign(stats, { moduleGates: [], permissionGates: [], loadedInputModules: 0, inputContexts: 0, inputCloses: 0, inputConnections: 0 });
    }
    class FixtureEventSource {
      constructor() {
        stats.events.push(this);
        setTimeout(() => this.onopen?.(), 0);
      }
      close() { this.closed = true; }
    }
    class FixtureContext extends EventTarget {
      constructor(options) {
        super();
        this.sampleRate = options?.sampleRate ?? 16000;
        this.fixtureOutput = options?.sampleRate === undefined;
        if (this.fixtureOutput) {
          stats.outputContexts++;
          stats.suspendOutput = () => {
            this.state = "suspended";
            this.dispatchEvent(new Event("statechange"));
          };
        }
        this.state = this.fixtureOutput && holdOutputResume ? "suspended" : "running";
        this.currentTime = 0;
        this.destination = {};
        if (this.fixtureOutput && offlineTimeline) {
          this.offline = new OfflineAudioContext(1, 16_000 * 2, 16_000);
          stats.setOutputClock = seconds => { this.currentTime = seconds; };
          stats.clockStarts = [];
          stats.clockOffsets = [];
          stats.renderTimeline = async () => {
            const rendered = await this.offline.startRendering();
            const data = rendered.getChannelData(0);
            let lastPositive = -1, firstNegative = -1, firstPositive = -1, positiveCount = 0;
            for (let frame=0; frame<data.length; frame++) {
              if (data[frame] > .002) {
                if (firstPositive < 0) firstPositive = frame;
                positiveCount++;
                if (firstNegative < 0) lastPositive = frame;
              }
              if (firstNegative < 0 && data[frame] < -.002) firstNegative = frame;
            }
            return { lastPositive, firstNegative, firstPositive, positiveCount, sampleRate:rendered.sampleRate };
          };
          if (offlineTimeline === "clocked") {
            this.baseLatency = .004;
            this.getOutputTimestamp = () => ({contextTime:this.currentTime, performanceTime:performance.now()});
          }
        }
        this.audioWorklet = { addModule: async url => {
          if (url === "/aura-first-reply-graph.js") {
            if (!observeGraph || !this.offline || !this.fixtureOutput) throw Error("Graph tap is absent in this fixture");
            await this.offline.audioWorklet.addModule(url);
            stats.graphModules++;
            return;
          }
          if (!holdCapturePreparation || this.fixtureOutput) return;
          const gate = Promise.withResolvers();
          stats.moduleGates.push(gate);
          const actualModule = await fetch(url);
          if (!actualModule.ok || !(await actualModule.text()).includes("registerProcessor")) throw Error("No local worklet build");
          stats.loadedInputModules++;
          return gate.promise;
        } };
        if (holdCapturePreparation && !this.fixtureOutput) stats.inputContexts++;
      }
      createMediaStreamSource() {
        if (holdCapturePreparation) stats.inputConnections++;
        return { connect() {} };
      }
      createAnalyser() { return { connect() {}, disconnect() {}, frequencyBinCount: 512,
        getFloatTimeDomainData(out) { out.fill(0); }, getByteFrequencyData(out) { out.fill(0); } }; }
      createGain() {
        const owner = this;
        const nativeGraph = observeGraph && owner.offline ? owner.offline.createGain() : null;
        return { nativeGraph, gain: nativeGraph?.gain ?? { value: 1 },
          connect() { if (nativeGraph) nativeGraph.connect(owner.offline.destination); },
          disconnect() { nativeGraph?.disconnect(); } };
      }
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
          const hold = stats.holdNextDecode;
          stats.holdNextDecode = null;
          const decoded = await decode.decodeAudioData(data);
          if (hold) await new Promise(resolve => { stats.releaseHeldDecode = resolve; });
          return decoded;
        }
        return { duration: 20, fixture: new Uint8Array(data)[0] };
      }
      createBufferSource() {
        const owner = this;
        const native = owner.offline?.createBufferSource();
        return {
          connect(target) { if (target?.nativeGraph && native) native.connect(target.nativeGraph); },
          disconnect(target) { if (target?.nativeGraph && native) native.disconnect(target.nativeGraph); },
          playbackRate: { value: 1 },
          start(at, offset = 0) {
            stats.sources++; stats.outputs.push(this); stats.lastSyntheticSource = this.buffer.fixture;
            if (native) {
              native.buffer = this.buffer;
              native.playbackRate.value = this.playbackRate.value;
              native.connect(owner.offline.destination);
              const when = at ?? owner.currentTime;
              stats.clockStarts.push(when);
              stats.clockOffsets.push(offset);
              native.start(when, offset);
            }
          },
          stop() { stats.stoppedSources++; if (native) native.stop(owner.currentTime); } };
      }
      async close() {
        this.state = "closed";
        if (this.fixtureOutput) stats.outputCloses++;
        else if (holdCapturePreparation) stats.inputCloses++;
      }
    }
    class FixtureNode {
      constructor(owner, name, options) {
        if (observeGraph && name === "aura-first-reply-graph" && owner.offline) {
          this.nativeGraph = new NativeWorkletNode(owner.offline, name, options);
          const port = this.nativeGraph.port;
          port.addEventListener("message", () => { stats.graphMarkers++; });
          this.port = port;
          stats.graphTaps++;
          return;
        }
        this.port = { close() { stats.closed++; } };
        if (observeInputReset && name === "aura-pcm-processor") {
          this.port.postMessage = value => stats.inputResets.push({
            operation: value, acknowledge: id => this.port.onmessage?.({ data: { nativeTurnDiscarded: id } }),
          });
        }
        stats.frames.push(frame => this.port.onmessage?.({ data: frame }));
      }
      connect(target) { if (target?.nativeGraph && this.nativeGraph) this.nativeGraph.connect(target.nativeGraph); }
      disconnect() { this.nativeGraph?.disconnect(); }
    }
    Object.defineProperty(window, "AudioContext", { value: FixtureContext });
    Object.defineProperty(window, "AudioWorkletNode", { value: FixtureNode });
    if (!realEventStream) Object.defineProperty(window, "EventSource", { value: FixtureEventSource });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => {
      stats.captures++;
      if (holdCapturePreparation) {
        const gate = Promise.withResolvers();
        stats.permissionGates.push(gate);
        await gate.promise;
      }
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
      if (String(input).endsWith("/api/speech/sessions/speak")) {
        const { speech_request_id } = JSON.parse(init.body);
        init.signal?.addEventListener("abort", () => stats.ttsAborts.push(speech_request_id), { once: true });
      }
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
  }, { simulateLateBatch, holdOutputResume, realEventStream, realWavDecode, offlineTimeline, holdCapturePreparation, observeGraph, observeInputReset });
}
