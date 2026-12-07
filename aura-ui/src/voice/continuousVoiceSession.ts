import { readLocalVoiceTurn } from "./localVoiceTurnAcceptance.ts";

type RecognitionOutcome = {
  onStart: (skip: () => boolean) => void;
  onText: (text: string) => void;
  onFailure: () => void;
  onSettled: () => void;
};

/** A stopped capture cannot publish a transcript or settle another capture's UI. */
export function createContinuousVoiceSessions() {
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
          try {
            callbacks.onStart(skip);
            if (!ownsRequest()) return;
            const result = await request(requestController.signal);
            if (ownsRequest()) callbacks.onText(readLocalVoiceTurn(result.text));
          } catch {
            if (ownsRequest()) callbacks.onFailure();
          } finally {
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
