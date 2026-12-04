import * as ort from "./ort.wasm.min.mjs";

async function checkBlank(asset, side, shapes, blankLimit) {
  const session = await ort.InferenceSession.create(new Uint8Array(asset), { executionProviders: ["wasm"] });
  try {
    const tensor = new ort.Tensor("float32", new Float32Array(side * side * 3), [1, side, side, 3]);
    const result = await session.run({ input_1: tensor });
    if (Object.keys(result).length !== shapes.length) throw new Error("Unexpected graph result");
    for (const [index, dims] of shapes.entries()) {
      const field = index === 0 ? "Identity" : `Identity_${index}`;
      const item = result[field];
      if (!item || item.type !== "float32" || item.dims.join() !== dims || !item.data.every(Number.isFinite) ||
          (index === 1 && !item.data.every(n => n < blankLimit))) throw new Error("Unexpected graph result");
    }
  } finally {
    await session.release();
  }
}

self.addEventListener("message", async ({ data }) => {
  try {
    if (data?.kind !== "check" || !(data.wasm instanceof ArrayBuffer) || data.wasm.byteLength !== 11210254 ||
        !(data.palm instanceof ArrayBuffer) || data.palm.byteLength !== 3905734 ||
        !(data.landmarks instanceof ArrayBuffer) || data.landmarks.byteLength !== 4099621) {
      throw new Error("Invalid local runtime check");
    }
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = new Uint8Array(data.wasm);
    await checkBlank(data.palm, 192, ["1,2016,18", "1,2016,1"], 0);
    await checkBlank(data.landmarks, 224, ["1,63", "1,1", "1,1", "1,63"], .5);
    self.postMessage("ready");
  } catch {
    self.postMessage("unavailable");
  }
}, { once: true });
