const ROOT = "/_aura/local-hand-runtime/";

export async function loadLocalHandAssets(signal: AbortSignal) {
  if (signal.aborted || window.location.protocol !== "http:" || window.location.hostname !== "127.0.0.1" ||
      window.top !== window || !window.isSecureContext) throw new Error("Local scene context required");
  async function read(name: string, size: number) {
    const response = await fetch(ROOT + name, {
      credentials: "omit", redirect: "error", cache: "no-store", signal,
    });
    if (!response.ok || response.headers.get("content-length") !== String(size) || !response.body) {
      throw new Error("Invalid model asset");
    }
    const reader = response.body.getReader();
    const bytes = new Uint8Array(size);
    let offset = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (chunk.value.length > size - offset) {
          void reader.cancel().catch(() => undefined);
          throw new Error("Invalid model asset");
        }
        bytes.set(chunk.value, offset);
        offset += chunk.value.length;
      }
    } finally {
      reader.releaseLock();
    }
    if (offset !== size) throw new Error("Invalid model asset");
    return bytes.buffer;
  }
  const [wasm, palm, landmarks] = await Promise.all([
    read("engine.wasm", 11210254), read("palm.onnx", 3905734), read("landmarks.onnx", 4099621),
  ]);
  return { wasm, palm, landmarks };
}

export async function checkLocalHandRuntime(external: AbortSignal): Promise<boolean> {
  if (external.aborted || window.location.protocol !== "http:" || window.location.hostname !== "127.0.0.1") {
    return false;
  }
  const life = new AbortController();
  const cancel = () => life.abort();
  external.addEventListener("abort", cancel, { once: true });
  const timer = window.setTimeout(cancel, 15000);
  let worker: Worker | null = null;
  try {
    const { wasm, palm, landmarks } = await loadLocalHandAssets(life.signal);
    if (life.signal.aborted) return false;
    const active = new Worker(ROOT + "bootstrap.mjs", { type: "module" });
    worker = active;
    return await new Promise(resolve => {
      life.signal.addEventListener("abort", () => resolve(false), { once: true });
      active.addEventListener("error", () => resolve(false), { once: true });
      active.addEventListener("messageerror", () => resolve(false), { once: true });
      active.addEventListener("message", event => resolve(event.data === "ready"), { once: true });
      active.postMessage({ kind: "check", wasm, palm, landmarks }, [wasm, palm, landmarks]);
    });
  } catch {
    return false;
  } finally {
    life.abort();
    external.removeEventListener("abort", cancel);
    window.clearTimeout(timer);
    worker?.terminate();
  }
}
