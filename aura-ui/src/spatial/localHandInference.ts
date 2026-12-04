import { loadLocalHandAssets } from "./checkLocalHandRuntime";

export async function openLocalHandInference(life: AbortSignal) {
  const boot = new AbortController();
  const bootTimer = setTimeout(() => boot.abort(), 15000);
  const closeBoot = () => boot.abort();
  if (life.aborted) closeBoot();
  life.addEventListener("abort", closeBoot, { once: true });
  let worker: Worker | null = null;
  let seq = 0;
  let inflight: { id: number; finish: (value: unknown) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    if (inflight) {
      clearTimeout(inflight.timer);
      inflight.finish(null);
      inflight = null;
    }
    worker?.terminate();
    life.removeEventListener("abort", close);
  }
  function send(message: Record<string, unknown>, transfers: Transferable[], timeout: number) {
    if (!worker || closed || life.aborted || inflight) return Promise.resolve(null);
    const active = worker, id = ++seq;
    return new Promise<unknown>(finish => {
      inflight = { id, finish, timer: setTimeout(close, timeout) };
      try { active.postMessage({ ...message, id }, transfers); } catch { close(); }
    });
  }
  try {
    const { wasm, palm, landmarks } = await loadLocalHandAssets(boot.signal);
    if (boot.signal.aborted) return null;
    const active = new Worker("/_aura/local-hand-runtime/scene-worker.mjs", { type: "module" });
    worker = active;
    life.addEventListener("abort", close, { once: true });
    boot.signal.addEventListener("abort", close, { once: true });
    active.addEventListener("error", close);
    active.addEventListener("messageerror", close);
    active.addEventListener("message", ({ data }) => {
      if (!inflight || data?.id !== inflight.id) return;
      const current = inflight;
      inflight = null;
      clearTimeout(current.timer);
      current.finish(data.value);
    });
    if (await send({ kind: "init", wasm, palm, landmarks }, [wasm, palm, landmarks], 12000) !== "ready") {
      close();
      return null;
    }
    return {
      close,
      active: () => !closed,
      async detect(frame: { width: number; height: number; rgb: ArrayBuffer }): Promise<unknown> {
        const { width, height, rgb } = frame;
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 16 || height < 16 ||
            width > 384 || height > 384 || rgb.byteLength !== width * height * 3) return null;
        const result = await send({ kind: "frame", width, height, rgb }, [rgb], 1000);
        if (!result || result === "unavailable") {
          close();
          throw new Error("Local hand detector unavailable");
        }
        return result;
      },
    };
  } catch {
    close();
    return null;
  } finally {
    clearTimeout(bootTimer);
    life.removeEventListener("abort", closeBoot);
    boot.signal.removeEventListener("abort", close);
  }
}
