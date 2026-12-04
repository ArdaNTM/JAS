import * as ort from "./ort.wasm.min.mjs";
import { checkHandRgb, decodePalmCandidates, prepareHandTensor, preparePalmTensor, projectHand } from "./handRgbGeometry.mjs";

let palm, hand, state = "idle";
const responds = (id, value) => self.postMessage({ id, value });

async function outputs(session, side, data, shapes) {
  const tensor = new ort.Tensor("float32", data, [1, side, side, 3]);
  const result = await session.run({ input_1: tensor });
  if (Object.keys(result).length !== shapes.length) throw new Error("Unexpected graph result");
  return shapes.map((shape, i) => {
    const item = result[i === 0 ? "Identity" : `Identity_${i}`];
    if (!item || item.type !== "float32" || item.dims.join() !== shape ||
        !item.data.every(Number.isFinite)) throw new Error("Unexpected graph result");
    return item.data;
  });
}

self.addEventListener("message", async ({ data }) => {
  const id = data?.id;
  if (!Number.isSafeInteger(id) || id < 1) return;
  if (state === "idle" && data.kind === "init") {
    state = "loading";
    try {
      if (!(data.wasm instanceof ArrayBuffer) || data.wasm.byteLength !== 11210254 ||
          !(data.palm instanceof ArrayBuffer) || data.palm.byteLength !== 3905734 ||
          !(data.landmarks instanceof ArrayBuffer) || data.landmarks.byteLength !== 4099621) throw new Error();
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmBinary = new Uint8Array(data.wasm);
      palm = await ort.InferenceSession.create(new Uint8Array(data.palm), { executionProviders: ["wasm"] });
      hand = await ort.InferenceSession.create(new Uint8Array(data.landmarks), { executionProviders: ["wasm"] });
      state = "ready";
      responds(id, "ready");
    } catch {
      state = "failed";
      responds(id, "unavailable");
    }
    return;
  }
  if (state !== "ready" || data.kind !== "frame") return;
  state = "running";
  try {
    if (!(data.rgb instanceof ArrayBuffer) || data.width > 384 || data.height > 384) throw new Error();
    const frame = { width: data.width, height: data.height, rgb: new Uint8Array(data.rgb) };
    checkHandRgb(frame);
    const palmInput = preparePalmTensor(frame);
    const [deltas, scores] = await outputs(palm, 192, palmInput.rgb, ["1,2016,18", "1,2016,1"]);
    const hands = [];
    for (const candidate of decodePalmCandidates(deltas, scores, palmInput.point)) {
      const crop = prepareHandTensor(frame, candidate);
      if (!crop) continue;
      const [points, confidence] = await outputs(hand, 224, crop.rgb, ["1,63", "1,1", "1,1", "1,63"]);
      const result = projectHand(frame, points, confidence[0], crop.point);
      if (result) hands.push(result);
      if (hands.length === 2) break;
    }
    responds(id, { schema: "aura.offline-hand-observations.v1", hands });
  } catch {
    responds(id, "unavailable");
  } finally {
    state = "ready";
  }
});
