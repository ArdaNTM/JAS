export const CONTINUOUS_CAPTURE_INTERRUPTED_TR =
  "Mikrofon bağlantısı kesildi. Sürekli dinleme durdu. Mikrofonu kontrol edip yeniden başlatabilir veya yazabilirsin.";

/** Bind only this capture's devices. Detach before any intentional teardown. */
export function watchContinuousCapture(
  recorder: EventTarget,
  tracks: readonly (EventTarget & { readonly readyState: string })[],
  isCurrent: () => boolean,
  onInterrupted: () => void,
) {
  let watching = true;
  const unsubscribe = () => {
    if (!watching) return;
    watching = false;
    recorder.removeEventListener("stop", interrupted);
    recorder.removeEventListener("error", interrupted);
    tracks.forEach(track => track.removeEventListener("ended", interrupted));
  };
  function interrupted() {
    if (!watching || !isCurrent()) return;
    unsubscribe();
    onInterrupted();
  }
  recorder.addEventListener("stop", interrupted);
  recorder.addEventListener("error", interrupted);
  tracks.forEach(track => track.addEventListener("ended", interrupted));
  return {
    unsubscribe,
    verifyLive(): boolean {
      if (!tracks.length || tracks.some(track => track.readyState !== "live")) {
        interrupted();
        return false;
      }
      return watching && isCurrent();
    },
  };
}
