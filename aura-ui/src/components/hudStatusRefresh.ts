/** A single read at a time for the visible, interactive primary HUD.
 * Each visibility/action change fences results even when a transport ignores abort. */
export function createHudStatusRefresh<Value, Timer>(
  read: (signal: AbortSignal) => Promise<Value>,
  publish: (result: Value | null) => void,
  schedule: (callback: () => void, delay: number) => Timer,
  cancel: (timer: Timer) => void,
) {
  let active = false;
  let flight: AbortController | null = null;
  let timer: Timer | null = null;

  async function refresh() {
    if (!active || flight) return;
    const controller = new AbortController();
    flight = controller;
    let result: Value | null = null;
    try { result = await read(controller.signal); }
    catch { /* Missing status never represents confirmation. */ }
    if (!active || flight !== controller) return;
    flight = null;
    publish(result);
    timer = schedule(() => { timer = null; void refresh(); }, 5000);
  }

  return {
    setActive(next: boolean) {
      if (next === active) return;
      active = next;
      if (active) { void refresh(); return; }
      if (timer !== null) cancel(timer);
      timer = null;
      flight?.abort();
      flight = null;
      publish(null);
    },
  };
}
