import { FIRST_REPLY_GRAPH_MODULE, watchFirstReplyGraph } from "./firstReplyGraph.ts";
import { prepareReplayBuffer } from "./replayAudioPreparation.ts";
import { createSpectrumPublisher } from "./audioSpectrum.ts";

import { inspectLocalPcmSignal, safeFirstReplyOffsetMs } from "./localPcmSignal.ts";
import { acousticBoundary, acousticClockStart, armAcousticSuccessor, observeAcousticPlan,
  type AcousticBoundary, type AcousticClockObservation, type ArmedAcousticSource } from "./acousticClockHandoff.ts";

export class DigitalSilenceReply extends Error {
  constructor() { super("Gelen ses parçası tamamen sessiz."); }
}

type Playback = { stop: () => void; boundary?: AcousticBoundary };
type HeldSource = { owner: object; predecessor: Playback; handle: ArmedAcousticSource };

export class BrowserAudioInterrupted extends Error {
  constructor() { super("Tarayıcıdaki ses oynatma kesildi."); }
}
export class ReplayAudioEndDeadline extends Error {
  constructor() { super("Tarayıcı bu bölümün bittiğini bildirmedi."); }
}

function playbackEndDeadlineMs(durationSeconds: number, rate: number): number {
  const validDuration = Number.isFinite(durationSeconds) && durationSeconds >= 0;
  if (!validDuration) return 60_000;
  const expectedMs = durationSeconds * 1_000 / rate;
  // Leave browser scheduling slack; this is a lost-end guard, not a latency measurement.
  return Math.min(300_000, Math.ceil(expectedMs + Math.max(2_000, expectedMs * .25)));
}

export type BrowserAudioScheduling = Readonly<{
  waitForPreviousMs: number;
  prepareBufferMs: number;
  scheduleBufferMs: number;
  estimatedSignalOffsetMs?: number | null;
  skippedLeadInMs?: number;
  acousticClock?: AcousticClockObservation;
}>;

function measureScheduling(times: readonly [number, number, number, number]): BrowserAudioScheduling | null {
  if (times.some((time, index) => !Number.isFinite(time) || time < 0 || (index > 0 && time < times[index - 1]))) return null;
  const [enqueue, begin, decoded, started] = times;
  return { waitForPreviousMs: begin - enqueue, prepareBufferMs: decoded - begin, scheduleBufferMs: started - decoded };
}

/** Join the queue and per-request lifetimes without requiring newer AbortSignal.any browsers. */
function joinReplyCancellation(session: AbortSignal, request: AbortSignal) {
  const joined = new AbortController();
  const sessionCut = () => joined.abort(session.reason);
  const requestCut = () => joined.abort(request.reason);
  if (session.aborted) sessionCut();
  else if (request.aborted) requestCut();
  else {
    session.addEventListener("abort", sessionCut, { once: true });
    request.addEventListener("abort", requestCut, { once: true });
  }
  return {
    signal: joined.signal,
    release() {
      session.removeEventListener("abort", sessionCut);
      request.removeEventListener("abort", requestCut);
    },
  };
}

/** Cancellable, ordered Web Audio playback for generated local speech chunks. */
export class OrderedAudioPlayback {
  private context: AudioContext | null = null;
  private graphProbe: { context: AudioContext; ready: boolean } | null = null;
  private contextResume: { context: AudioContext; handoff: Promise<void> } | null = null;
  private tail: Promise<void> = Promise.resolve();
  private generation = 0;
  private replyGeneration = new AbortController();
  private current: Playback | null = null;
  private clockedNext: HeldSource | null = null;
  private prefetchWhilePlaying = false;
  private pending = new Map<object, (() => void) | null>();

  private prepareNext() {
    // At most the next segment, even if several arrive in one server burst.
    if (this.current && this.prefetchWhilePlaying) this.pending.values().next().value?.();
  }

  private retireClockedNext(allowRetry = false) {
    const next = this.clockedNext;
    if (!next) return;
    next.handle.cancel();
    // A targeted predecessor STOP may arrive after the planned successor
    // start, before the renderer has run onended. Never replay a possibly
    // emitted prefix just because the renderer bookkeeping is behind.
    if (!allowRetry || !next.handle.mayHaveEmitted()) this.clockedNext = null;
  }

  private takeClockedNext(owner: object) {
    const next = this.clockedNext;
    if (!next || next.owner !== owner) return null;
    this.clockedNext = null;
    const taken = next.handle.take();
    return taken ? { ...taken, handle: next.handle, skip: false as const }
      : next.handle.mayHaveEmitted() ? { skip: true as const } : null;
  }

  private readonly now: () => number;

  constructor(now = () => performance.now()) { this.now = now; }

  private async audioContext(): Promise<AudioContext> {
    if (!this.context || this.context.state === "closed") this.context = new AudioContext();
    const context = this.context;
    if (context.state === "suspended") {
      let pending = this.contextResume;
      if (pending?.context !== context) {
        // resume() must be invoked synchronously in prepare()'s trusted
        // gesture; the first queued clip can join this exact promise.
        pending = { context, handoff: context.resume() };
        this.contextResume = pending;
      }
      try {
        await pending.handoff;
      } finally {
        if (this.contextResume === pending) this.contextResume = null;
      }
    }
    if (this.context !== context || context.state !== "running") throw new BrowserAudioInterrupted();
    return context;
  }

  async prepare(acousticGraph = false): Promise<void> {
    const context = await this.audioContext();
    if (!acousticGraph || !context.audioWorklet || typeof context.getOutputTimestamp !== "function"
      || this.graphProbe?.context === context) return;
    const module = { context, ready: false };
    this.graphProbe = module;
    // Load only from the same existing local UI; never await it on the reply.
    void context.audioWorklet.addModule(FIRST_REPLY_GRAPH_MODULE).then(() => {
      if (this.graphProbe === module && this.context === context) module.ready = true;
    }).catch(() => undefined);
  }

  enqueue(blob: Blob, onScheduled?: (timing: BrowserAudioScheduling | null) => void, rate = 1,
    options?: { onNaturalEnd?: () => void; shouldStart?: () => boolean; failOnInterruption?: boolean; guardReplyPlayback?: boolean; replySignal?: AbortSignal; prefetchNextReply?: boolean; inspectLocalPcm?: boolean; firstAcousticClip?: boolean; onGraphSignal?: (ms: number) => void; acousticReplyScope?: string; replayPreparation?: { signal: AbortSignal; deadlineMs?: number } }): Promise<void> {
    const enqueuedAt = this.now();
    const generation = this.generation;
    const valid = () => generation === this.generation;
    const replySignal = options?.guardReplyPlayback ? options.replySignal : undefined;
    const joined = replySignal && !options?.replayPreparation
      ? joinReplyCancellation(this.replyGeneration.signal, replySignal) : undefined;
    const bounded = options?.replayPreparation ?? (options?.guardReplyPlayback
      ? { signal: joined?.signal ?? this.replyGeneration.signal, deadlineMs: undefined } : undefined);
    const failOnInterruption = options?.failOnInterruption || options?.guardReplyPlayback;
    const eligible = () => valid() && !bounded?.signal.aborted && (options?.shouldStart?.() ?? true);
    const prefetchAllowed = options?.prefetchNextReply === true && options?.guardReplyPlayback === true
      && options?.replayPreparation === undefined;
    const queueKey = {};
    const clockScope = prefetchAllowed && options?.inspectLocalPcm && replySignal && rate === 1
      ? options.acousticReplyScope : undefined;
    const inspectFirstPrefix = options?.firstAcousticClip === true && Boolean(clockScope);
    const prepare = async () => {
      const context = await this.audioContext();
      if (!eligible()) return null;
      const data = await blob.arrayBuffer();
      if (!eligible()) return null;
      const signal = options?.inspectLocalPcm ? inspectLocalPcmSignal(data, blob.type, inspectFirstPrefix) : null;
      if (signal?.kind === "digital-zero") throw new DigitalSilenceReply();
      const decoded = await context.decodeAudioData(data);
      return { context, decoded, signal };
    };
    const prepareBounded = () => bounded
      ? prepareReplayBuffer(prepare, bounded.signal, bounded.deadlineMs) : prepare();
    type Prepared = Awaited<ReturnType<typeof prepareBounded>>;
    let lookahead: Promise<{ ready: Prepared } | { error: unknown }> | null = null;
    this.pending.set(queueKey, prefetchAllowed ? () => {
      if (eligible() && !lookahead) {
        // Errors belong to this next segment. Do not cut off the current
        // segment or reject outside of the ordered queue.
        lookahead = prepareBounded().then(ready => {
          const preceding = this.current;
          if (ready?.signal?.kind === "signal" && clockScope && bounded && preceding?.boundary
            && this.pending.keys().next().value === queueKey && !this.clockedNext && eligible()) {
            const handle = armAcousticSuccessor(preceding.boundary, ready.context, clockScope, ready.decoded,
              bounded.signal, eligible);
            if (handle) this.clockedNext = { owner: queueKey, predecessor: preceding, handle };
          }
          return { ready };
        }, error => ({ error }));
      }
    } : null);
    this.prepareNext();
    const job = async () => {
      this.pending.delete(queueKey);
      if (!eligible()) {
        if (this.clockedNext?.owner === queueKey) this.retireClockedNext();
        return;
      }
      const beganAt = this.now();
      let ready: Prepared;
      if (lookahead) {
        const prepared = await lookahead;
        lookahead = null;
        if (!eligible()) {
          if (this.clockedNext?.owner === queueKey) this.retireClockedNext();
          return;
        }
        if ("error" in prepared) throw prepared.error;
        ready = prepared.ready;
      } else {
        ready = await prepareBounded();
      }
      if (!eligible() || !ready) return;
      const { context, decoded, signal } = ready;
      // This remains the preparation that blocked playback. Work completed
      // while the preceding sentence played is not counted twice.
      const decodedAt = this.now();
      const result = this.takeClockedNext(queueKey);
      if (result?.skip) throw new BrowserAudioInterrupted();
      const scheduledNext = result && "handle" in result ? result : null;
      await new Promise<void>((resolve, reject) => {
        const source = scheduledNext?.handle.source ?? context.createBufferSource();
        const analyser = scheduledNext?.handle.analyser ?? context.createAnalyser();
        let frame: number | null = null;
        let endTimer: ReturnType<typeof setTimeout> | null = null;
        let done = false;
        let scheduled = Boolean(scheduledNext);
        let stopGraphProbe: (() => void) | undefined;
        const finish = (stop: boolean) => {
          if (done) return;
          done = true;
          stopGraphProbe?.();
          if (stop && this.clockedNext?.predecessor === playback) this.retireClockedNext(true);
          if (this.current === playback) {
            this.current = null;
            this.prefetchWhilePlaying = false;
          }
          if (frame !== null) cancelAnimationFrame(frame);
          if (endTimer !== null) clearTimeout(endTimer);
          source.onended = null;
          if (failOnInterruption) context.removeEventListener("statechange", onContextState);
          replySignal?.removeEventListener("abort", onReplyCut);
          if (stop && scheduled) {
            try { source.stop(); } catch { /* already stopped */ }
          }
          source.disconnect();
          analyser.disconnect();
          if (scheduled) window.dispatchEvent(new CustomEvent("aura:audio-energy", { detail: 0 }));
        };
        const playback: Playback = { stop: () => { finish(true); resolve(); } };
        function onReplyCut() { playback.stop(); }
        function onContextState() {
          if (done || context.state === "running") return;
          finish(true);
          reject(new BrowserAudioInterrupted());
        }
        this.current = playback;
        try {
          const playbackRate = Number.isFinite(rate) ? Math.min(1.25, Math.max(0.75, rate)) : 1;
          if (!scheduledNext) {
            source.buffer = decoded;
            source.playbackRate.value = playbackRate;
            source.connect(analyser);
            analyser.connect(context.destination);
          }
          analyser.fftSize = 256;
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
          const naturalEnd = () => {
            if (done) return;
            finish(false);
            try {
              if (eligible()) options?.onNaturalEnd?.();
              resolve();
            } catch (error) { reject(error); }
          };
          source.onended = naturalEnd;
          if (!eligible()) { finish(scheduled); resolve(); return; }
          replySignal?.addEventListener("abort", onReplyCut, { once: true });
          if (failOnInterruption) {
            context.addEventListener("statechange", onContextState);
            // Audio time can stop; a source end event is not a recovery path.
            if (context.state !== "running") { onContextState(); return; }
          }
          let acousticClock;
          let graphStartAt: number | undefined;
          // On the one first negotiated reply clip, skip only an observed
          // digital-zero prefix. Keep all nonzero samples and ≥50 ms before
          // the first one; do not rewrite the WAV or shorten any later clip.
          const skippedLeadInMs = inspectFirstPrefix && !scheduledNext ? safeFirstReplyOffsetMs(signal, decoded) : 0;
          const offsetSeconds = skippedLeadInMs / 1_000;
          const remainingDuration = decoded.duration - offsetSeconds;
          if (scheduledNext) {
            playback.boundary = scheduledNext.handle.boundary;
            acousticClock = observeAcousticPlan(context.state, scheduledNext.handle.plan, context.currentTime);
          } else {
            const startAt = clockScope && signal?.kind === "signal"
              ? acousticClockStart(context, remainingDuration) : undefined;
            if (startAt === undefined) {
              if (offsetSeconds) source.start(0, offsetSeconds);
              else source.start();
            } else {
              if (offsetSeconds) source.start(startAt, offsetSeconds);
              else source.start(startAt);
              graphStartAt = startAt;
              const registeredAt = context.currentTime;
              acousticClock = observeAcousticPlan(context.state, { target: startAt, registeredAt });
              if (registeredAt < startAt && clockScope) {
                playback.boundary = acousticBoundary(clockScope, context, startAt, remainingDuration);
              }
            }
            scheduled = true;
          }
          if (bounded && !done) endTimer = setTimeout(() => {
            if (done) return;
            finish(true);
            reject(new ReplayAudioEndDeadline());
          }, playbackEndDeadlineMs(remainingDuration, playbackRate));
          // start() accepting the buffer is not evidence that a speaker emitted sound.
          const timing = measureScheduling([enqueuedAt, beganAt, decodedAt, this.now()]);
          onScheduled?.(timing && (signal || acousticClock) ? {
            ...timing,
            ...(signal ? { estimatedSignalOffsetMs: signal.kind === "signal" ? signal.onsetMs : null } : {}),
            ...(acousticClock ? { acousticClock } : {}),
            ...(skippedLeadInMs ? { skippedLeadInMs } : {}),
          } : timing);
          // Register the physical-independent diagnostic only after real
          // source.start and after the schedule event. It cannot delay either.
          const probe = this.graphProbe;
          if (!done && graphStartAt !== undefined && inspectFirstPrefix
            && options?.onGraphSignal && probe?.context === context && probe.ready) {
            stopGraphProbe = watchFirstReplyGraph(context, source, graphStartAt, remainingDuration,
              () => !done && eligible(), options.onGraphSignal);
          }
          if (scheduledNext?.ended) { naturalEnd(); return; }
          this.prefetchWhilePlaying = prefetchAllowed;
          this.prepareNext();
          level();
        } catch (error) {
          finish(true);
          reject(error);
        }
      });
    };
    this.tail = this.tail.then(job, job);
    if (joined) this.tail = this.tail.finally(joined.release);
    return this.tail;
  }

  cancel(): void {
    this.generation += 1;
    this.replyGeneration.abort();
    this.replyGeneration = new AbortController();
    this.current?.stop();
    this.retireClockedNext();
    this.pending.clear();
    this.tail = Promise.resolve();
  }

  async close(): Promise<void> {
    const context = this.context;
    this.context = null;
    this.contextResume = null;
    this.graphProbe = null;
    this.cancel();
    if (context && context.state !== "closed") await context.close();
  }
}
