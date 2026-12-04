export type DiskBand = "unavailable" | "low" | "in_band" | "recovered";
export type DiskReading = { band: DiskBand; warning: boolean };
const PERIOD_MS = 30_000;

export function nextDiskReading(previous: DiskReading, value: unknown): DiskReading {
  const valid = value === "low" || value === "in_band" || value === "recovered";
  const band = valid ? value : "unavailable";
  return { band, warning: band === "low" || (band !== "recovered" && previous.warning) };
}

const defaultLater = (callback: () => void, delay: number) => {
  const timer = setTimeout(callback, delay);
  return () => clearTimeout(timer);
};

export function startDiskWarning(
  read: (signal: AbortSignal) => Promise<unknown>,
  update: (reading: DiskReading) => void,
  later = defaultLater,
) {
  const controller = new AbortController();
  let cancelTimer: (() => void) | undefined;
  let previous: DiskReading = { band: "unavailable", warning: false };
  async function poll() {
    if (controller.signal.aborted) return;
    let value: unknown;
    try {
      value = await read(AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]));
    } catch {
      value = "unavailable";
    }
    if (controller.signal.aborted) return;
    previous = nextDiskReading(previous, value);
    update(previous);
    if (!controller.signal.aborted) cancelTimer = later(() => { void poll(); }, PERIOD_MS);
  }
  void poll();
  return () => {
    controller.abort();
    cancelTimer?.();
  };
}
