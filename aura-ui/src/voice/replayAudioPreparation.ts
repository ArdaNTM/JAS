const REPLAY_AUDIO_READY_MS = 5_000;

export class ReplayAudioPreparationDeadline extends Error {
  constructor() { super("Tarayıcı ses çıkışını zamanında hazırlamadı. Bu bölümden yeniden deneyebilirsin."); }
}

export class ReplayAudioBufferDeadline extends Error {
  constructor() { super("Tarayıcı bu bölümün sesini zamanında hazırlamadı."); }
}

async function settleBrowserPreparation<T>(prepare: () => Promise<T>, signal: AbortSignal,
  deadlineMs: number, timeout: () => Error): Promise<T> {
  signal.throwIfAborted();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    const result = await new Promise<T>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => reject(timeout()), deadlineMs);
      // Do not defer prepare() to a microtask: AudioContext must begin inside the gesture.
      prepare().then(resolve, reject);
    });
    signal.throwIfAborted();
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
  }
}

/** Gesture-time context readiness precedes any replay synthesis. */
export function prepareReplayAudio(prepare: () => Promise<void>, signal: AbortSignal,
  deadlineMs = REPLAY_AUDIO_READY_MS): Promise<void> {
  return settleBrowserPreparation(prepare, signal, deadlineMs, () => new ReplayAudioPreparationDeadline());
}

/** Time only preparation of this received buffer, not its playback or synthesis. */
export function prepareReplayBuffer<T>(prepare: () => Promise<T>, signal: AbortSignal,
  deadlineMs = REPLAY_AUDIO_READY_MS): Promise<T> {
  return settleBrowserPreparation(prepare, signal, deadlineMs, () => new ReplayAudioBufferDeadline());
}
