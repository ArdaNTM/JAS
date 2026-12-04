import * as ort from "./ort.wasm.min.mjs";
import { checkHandRgb, decodePalmCandidates, prepareHandTensor, preparePalmTensor, projectHand } from "./handRgbGeometry.mjs";

async function requireFetchDenial() {
  try {
    await fetch(new URL("./blocked-probe", import.meta.url), { redirect: "error", cache: "no-store" });
  } catch {
    return;
  }
  throw new Error("Worker has network access");
}

function readFixture(buffer) {
  const snapshot = new Uint8Array(buffer);
  const head = new TextDecoder().decode(snapshot.subarray(0, 40));
  const found = /^P6\n([1-9][0-9]{0,2}) ([1-9][0-9]{0,2})\n255\n/.exec(head);
  if (!found) throw new Error("Invalid sample");
  const frame = { width: Number(found[1]), height: Number(found[2]), rgb: snapshot.subarray(found[0].length) };
  checkHandRgb(frame);
  return frame;
}

async function outputs(session, size, data, shapes) {
  const tensor = new ort.Tensor("float32", data, [1, size, size, 3]);
  const result = await session.run({ input_1: tensor });
  if (Object.keys(result).length !== shapes.length) throw new Error("Graph outputs do not match");
  return shapes.map((shape, i) => {
    const item = result[i === 0 ? "Identity" : `Identity_${i}`];
    if (!item || item.type !== "float32" || item.dims.join() !== shape ||
        !item.data.every(Number.isFinite)) throw new Error("Graph output invalid");
    return item.data;
  });
}

async function observe(frame, palm, hand) {
  const input = preparePalmTensor(frame);
  const [shapes, scores] = await outputs(palm, 192, input.rgb, ["1,2016,18", "1,2016,1"]);
  const found = [];
  for (const candidate of decodePalmCandidates(shapes, scores, input.point)) {
    const crop = prepareHandTensor(frame, candidate);
    if (!crop) continue;
    const [positions, presence] = await outputs(hand, 224, crop.rgb, ["1,63", "1,1", "1,1", "1,63"]);
    const observation = projectHand(frame, positions, presence[0], crop.point);
    if (observation) found.push(observation);
    if (found.length === 2) break;
  }
  return found;
}

self.addEventListener("message", async ({ data }) => {
  let palm, hand;
  try {
    await requireFetchDenial();
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = new Uint8Array(data.wasm);
    palm = await ort.InferenceSession.create(new Uint8Array(data.palm), { executionProviders: ["wasm"] });
    hand = await ort.InferenceSession.create(new Uint8Array(data.landmarks), { executionProviders: ["wasm"] });
    const goodFrame = readFixture(data.positive);
    const good = await observe(goodFrame, palm, hand);
    const blank = await observe({ ...goodFrame, rgb: new Uint8Array(goodFrame.rgb.length) }, palm, hand);
    if (good.length !== 1 || good[0].points.length !== 21 ||
        new Set(good[0].points.map(point => point.join())).size !== 21 || blank.length !== 0) {
      throw new Error("Unexpected hand evidence");
    }
    self.postMessage("isolated-positive-and-blank-passed");
  } catch {
    self.postMessage("failed");
  } finally {
    await Promise.allSettled([palm?.release(), hand?.release()]);
  }
}, { once: true });
