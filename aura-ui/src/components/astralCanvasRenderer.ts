type CanvasRendererEnvironment<T> = {
  acquire(): T | null;
  isLost(context: T): boolean;
  onReadyChange(ready: boolean): void;
  invalidateBacking(): void;
};

/**
 * The SVG owns initial display, acquisition errors, lost backing and faults.
 * A returned context is not readiness: only a complete draw can publish it.
 */
export function createAstralCanvasRenderer<T>(environment: CanvasRendererEnvironment<T>) {
  let context: T | null = null;
  let waitingForNativeRestore = false;
  let ready = false;

  function setReady(next: boolean) {
    if (ready === next) return;
    ready = next;
    environment.onReadyChange(next);
  }
  function contextLost() {
    context = null;
    waitingForNativeRestore = true;
    setReady(false);
  }
  function contextRestored() {
    context = null;
    waitingForNativeRestore = false;
    environment.invalidateBacking();
    setReady(false);
  }
  function backingChanged() {
    environment.invalidateBacking();
    setReady(false);
  }
  function acquire() {
    if (waitingForNativeRestore) return false;
    try {
      if (!context) context = environment.acquire();
      if (context && environment.isLost(context)) contextLost();
    } catch {
      contextRestored();
    }
    return context !== null;
  }
  function paint(draw: (target: T) => boolean) {
    const target = context;
    if (!target || waitingForNativeRestore) return false;
    try {
      if (environment.isLost(target)) { contextLost(); return false; }
      const painted = draw(target);
      if (environment.isLost(target)) { contextLost(); return false; }
      setReady(painted);
      return painted;
    } catch {
      // A draw failure also supports recovery via a later real resize or
      // visibility signal, even if the browser did not emit contextlost.
      contextRestored();
      return false;
    }
  }

  return { hasContext: () => context !== null, acquire, paint, contextLost, contextRestored, backingChanged };
}
