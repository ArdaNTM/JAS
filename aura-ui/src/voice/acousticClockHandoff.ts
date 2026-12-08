/** A single lookahead on the already-approved Web Audio output graph.
 * Scheduling a sample time is not proof of speaker output.
 */
export type AcousticBoundary = Readonly<{
  scope: string;
  context: AudioContext;
  endTime: number;
}>;

export type AcousticClockObservation = Readonly<{
  plannedLeadMs: number;
  handoffRelativeToPlanMs?: number;
}>;

export interface AcousticStartPlan {
  target: number;
  registeredAt: number;
}

export type ArmedAcousticSource = Readonly<{
  source: AudioBufferSourceNode;
  analyser: AnalyserNode;
  boundary?: AcousticBoundary;
  plan: AcousticStartPlan;
  take(): { ended: boolean } | null;
  cancel(): void;
  mayHaveEmitted(): boolean;
}>;

const RENDER_QUANTUM = 128;
const MAX_ACOUSTIC_DURATION = 8.1;

/** Known running output clocks only. Add at most two render blocks to the
 * first clocked clip so Web Audio receives an explicit future sample time. */
export function acousticClockStart(context: AudioContext, duration: number): number | undefined {
  const { currentTime, sampleRate } = context;
  if (context.state !== "running" || typeof context.getOutputTimestamp !== "function"
    || !Number.isFinite(context.baseLatency) || context.baseLatency <= 0
    || !Number.isFinite(sampleRate) || sampleRate < 16_000 || sampleRate > 96_000
    || !Number.isFinite(currentTime) || currentTime < 0
    || !Number.isFinite(duration) || duration <= 0 || duration > MAX_ACOUSTIC_DURATION) return;
  return currentTime + 2 * RENDER_QUANTUM / sampleRate;
}

/** These are estimates on the output graph's sample clock. Neither
 * observation says the signal reached the physical audio device. */
export function observeAcousticPlan(
  contextState: AudioContextState, plan: AcousticStartPlan, adoptedAt?: number,
): AcousticClockObservation | undefined {
  const { target, registeredAt } = plan;
  if (contextState !== "running" || !Number.isFinite(registeredAt) || registeredAt < 0
    || !Number.isFinite(target) || target <= registeredAt
    || target - registeredAt > MAX_ACOUSTIC_DURATION) return;
  const plannedLeadMs = (target - registeredAt) * 1_000;
  if (adoptedAt === undefined) return { plannedLeadMs };
  if (!Number.isFinite(adoptedAt) || adoptedAt < registeredAt
    || Math.abs(adoptedAt - target) > MAX_ACOUSTIC_DURATION) return;
  return { plannedLeadMs, handoffRelativeToPlanMs: (adoptedAt - target) * 1_000 };
}

export function acousticBoundary(
  scope: string, context: AudioContext, startTime: number, duration: number,
): AcousticBoundary {
  return { scope, context, endTime: startTime + duration };
}

export function armAcousticSuccessor(
  predecessor: AcousticBoundary, context: AudioContext, scope: string, decoded: AudioBuffer,
  owned: AbortSignal, eligible: () => boolean,
): ArmedAcousticSource | null {
  const safeStart = acousticClockStart(context, decoded.duration);
  if (predecessor.context !== context || predecessor.scope !== scope || owned.aborted || !eligible()
    || safeStart === undefined || !Number.isFinite(predecessor.endTime)
    || predecessor.endTime < safeStart || predecessor.endTime - context.currentTime > MAX_ACOUSTIC_DURATION) return null;
  let source: AudioBufferSourceNode;
  let analyser: AnalyserNode;
  try {
    source = context.createBufferSource();
    analyser = context.createAnalyser();
  } catch {
    return null;
  }
  let active = true;
  let ended = false;
  let armed = false;
  let reachedStart = false;
  const release = () => {
    owned.removeEventListener("abort", cancel);
    context.removeEventListener("statechange", contextChanged);
    source.onended = null;
  };
  function cancel() {
    if (!active) return;
    active = false;
    release();
    reachedStart = armed && (ended || !Number.isFinite(context.currentTime)
      || context.currentTime >= predecessor.endTime);
    if (armed && !ended) {
      try { source.stop(); } catch { /* a closing output graph may already be stopped */ }
    }
    source.disconnect();
    analyser.disconnect();
  }
  function contextChanged() { if (context.state !== "running") cancel(); }

  try {
    source.buffer = decoded;
    source.playbackRate.value = 1;
    source.connect(analyser);
    analyser.connect(context.destination);
    source.onended = () => { ended = true; };
    owned.addEventListener("abort", cancel, { once: true });
    context.addEventListener("statechange", contextChanged);
    if (!eligible() || owned.aborted || context.state !== "running") { cancel(); return null; }
    source.start(predecessor.endTime);
    armed = true;
    const registeredAt = context.currentTime;
    return {
      source, analyser, plan: { target: predecessor.endTime, registeredAt },
      // If the renderer was descheduled across start(), this clip may
      // still play safely, but it no longer supplies an exact next anchor.
      boundary: registeredAt < predecessor.endTime
        ? acousticBoundary(scope, context, predecessor.endTime, decoded.duration) : undefined,
      cancel,
      mayHaveEmitted: () => reachedStart,
      take() {
        if (!active || owned.aborted || !eligible() || context.state !== "running") { cancel(); return null; }
        active = false;
        release();
        return { ended };
      },
    };
  } catch {
    cancel();
    return null; // ordinary ordered playback still owns recovery
  }
}
