/** A cancelled attempt cannot publish a late local transcription into review. */
export function createSingleTranscriptJob() {
  let active: AbortController | null = null;
  const cancel = () => {
    const previous = active;
    active = null;
    previous?.abort();
    return previous !== null;
  };
  return {
    cancel,
    start() {
      cancel();
      const controller = new AbortController();
      active = controller;
      return {
        signal: controller.signal,
        current: () => active === controller && !controller.signal.aborted,
        finish: () => { if (active === controller) active = null; },
      };
    },
  };
}
