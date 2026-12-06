const REPLAY_AUDIO_READY_MS = 5_000;

export class ReplayAudioPreparationDeadline extends Error {
  constructor() { super("Tarayıcı ses çıkışını zamanında hazırlamadı. Bu bölümden yeniden deneyebilirsin."); }
}

/** Invoke preparation during the playback gesture, but do not wait indefinitely
 * on a suspended Web Audio context. A canceled or late preparation never starts synthesis. */
export async function prepareReplayAudio(prepare: () => Promise<void>, signal: AbortSignal,
  deadlineMs = REPLAY_AUDIO_READY_MS): Promise<void> {
  signal.throwIfAborted();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => reject(new ReplayAudioPreparationDeadline()), deadlineMs);
      // Do not defer prepare() to a microtask: AudioContext must begin inside the gesture.
      prepare().then(resolve, reject);
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
  }
  signal.throwIfAborted();
}
