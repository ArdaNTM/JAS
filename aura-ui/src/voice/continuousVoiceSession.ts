import { readLocalVoiceTurn } from "./localVoiceTurnAcceptance.ts";

type RecognitionOutcome = {
  onStart: () => void;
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
      let inFlight = false;
      const current = () => owner === controller && !controller.signal.aborted;
      return {
        current,
        busy: () => inFlight,
        async recognize(request: (signal: AbortSignal) => Promise<{ text: unknown }>, callbacks: RecognitionOutcome) {
          if (!current() || inFlight) return;
          inFlight = true;
          try {
            callbacks.onStart();
            if (!current()) return;
            const result = await request(controller.signal);
            if (current()) callbacks.onText(readLocalVoiceTurn(result.text));
          } catch {
            if (current()) callbacks.onFailure();
          } finally {
            inFlight = false;
            if (current()) callbacks.onSettled();
          }
        },
      };
    },
  };
}
