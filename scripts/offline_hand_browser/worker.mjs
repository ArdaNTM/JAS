import * as ort from "./ort.wasm.min.mjs";

async function requireFetchDenial() {
  try {
    await fetch(new URL("./blocked-probe", import.meta.url), { redirect: "error", cache: "no-store" });
  } catch {
    return;
  }
  throw new Error("Worker has network access");
}

async function runAsset(model, size, dims, maxSignal) {
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"] });
  try {
    const tensor = new ort.Tensor("float32", new Float32Array(size * size * 3), [1, size, size, 3]);
    const output = await session.run({ input_1: tensor });
    if (Object.keys(output).length !== dims.length) throw new Error("Graph outputs do not match");
    for (const [i, expected] of dims.entries()) {
      const field = i === 0 ? "Identity" : `Identity_${i}`;
      const item = output[field];
      if (!item || item.type !== "float32" || item.dims.join() !== expected ||
          !item.data.every(Number.isFinite)) throw new Error("Graph output invalid");
      if (i === 1 && !item.data.every(n => n < maxSignal)) throw new Error("Unexpected blank detection");
    }
  } finally {
    await session.release();
  }
}

self.addEventListener("message", async ({ data }) => {
  try {
    await requireFetchDenial();
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = new Uint8Array(data.wasm);
    await runAsset(data.palm, 192, ["1,2016,18", "1,2016,1"], 0);
    await runAsset(data.landmarks, 224, ["1,63", "1,1", "1,1", "1,63"], 0.5);
    self.postMessage("isolated-blank-graphs-passed");
  } catch {
    self.postMessage("failed");
  }
}, { once: true });
