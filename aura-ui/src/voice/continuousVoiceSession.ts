import { readLocalVoiceTurn } from "./localVoiceTurnAcceptance.ts";

type RecognitionOutcome = {
  onStart: (skip: () => boolean) => void;
  onText: (text: string) => void;
  onFailure: (reason: "timeout" | "request") => void;
  onSettled: () => void;
};

export const CONTINUOUS_RECOGNITION_LIMIT_MS = 45_000;
type RecognitionClock = {
  schedule: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  cancel: (timer: ReturnType<typeof setTimeout>) => void;
};
const wallClock: RecognitionClock = {
  schedule: (callback, delayMs) => setTimeout(callback, delayMs),
  cancel: timer => clearTimeout(timer),
};

/** A stopped capture cannot publish a transcript or settle another capture's UI. */
export function createContinuousVoiceSessions(clock: RecognitionClock = wallClock) {
  let owner: AbortController | null = null;
  return {
    stop() {
      const current = owner;
      owner = null;
      current?.abort();
    },
    start() {
      if (owner) return null;
      const controller = new AbortController();
      owner = controller;
      let inFlight: AbortController | null = null;
      const current = () => owner === controller && !controller.signal.aborted;
      return {
        current,
        busy: () => current() && inFlight !== null,
        async recognize(request: (signal: AbortSignal) => Promise<{ text: unknown }>, callbacks: RecognitionOutcome) {
          if (!current() || inFlight) return;
          const requestController = new AbortController();
          inFlight = requestController;
          const abortWithSession = () => requestController.abort();
          const unlink = () => controller.signal.removeEventListener("abort", abortWithSession);
          controller.signal.addEventListener("abort", abortWithSession, { once: true });
          const ownsRequest = () => current() && inFlight === requestController;
          function skip() {
            if (!ownsRequest()) return false;
            inFlight = null;
            unlink();
            requestController.abort();
            return true;
          }
          let timer: ReturnType<typeof setTimeout> | null = null;
          let removeCancellation = () => {};
          try {
            callbacks.onStart(skip);
            if (!ownsRequest()) return;
            const interruption = new Promise<"cancelled" | "timeout">(resolve => {
              const signal = requestController.signal;
              const cancel = () => resolve("cancelled");
              signal.addEventListener("abort", cancel, { once: true });
              removeCancellation = () => signal.removeEventListener("abort", cancel);
              timer = clock.schedule(() => resolve("timeout"), CONTINUOUS_RECOGNITION_LIMIT_MS);
            });
            const result = await Promise.race([request(requestController.signal), interruption]);
            if (!ownsRequest() || result === "cancelled") return;
            if (result === "timeout") {
              requestController.abort();
              callbacks.onFailure("timeout");
            } else {
              callbacks.onText(readLocalVoiceTurn(result.text));
            }
          } catch {
            if (ownsRequest()) callbacks.onFailure("request");
          } finally {
            if (timer !== null) clock.cancel(timer);
            removeCancellation();
            unlink();
            if (ownsRequest()) {
              inFlight = null;
              callbacks.onSettled();
            }
          }
        },
      };
    },
  };
}
