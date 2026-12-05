type FrameEnvironment = {
  request: (run: (timestamp: number) => void) => number;
  cancel: (frame: number) => void;
  hidden: () => boolean;
  staticFrame: () => boolean;
};

export function createAstralFrameScheduler(environment: FrameEnvironment, draw: (timestamp: number) => void) {
  let pending: number | null = null;
  let disposed = false;

  function invalidate() {
    if (disposed || environment.hidden() || pending !== null) return;
    pending = environment.request(timestamp => {
      pending = null;
      if (disposed || environment.hidden()) return;
      draw(timestamp);
      if (!environment.staticFrame()) invalidate();
    });
  }

  function cancelPending() {
    if (pending !== null) environment.cancel(pending);
    pending = null;
  }

  return {
    invalidate,
    visibilityChanged() {
      if (environment.hidden()) cancelPending();
      else invalidate();
    },
    dispose() {
      disposed = true;
      cancelPending();
    },
  };
}
