/** Developer fixture only: consumes a bounded private pipe, emits fixed results. */
import { createOfflineSceneHandSession } from "../src/spatial/offlineSceneHandSession.ts";
import { reviewHandFrames } from "../src/spatial/sceneHandPreview.ts";

function requireCheck(ok) {
  if (!ok) throw new Error("Offline scene hand proof failed");
}
let bytes = 0;
const chunks = [];
for await (const chunk of process.stdin) {
  bytes += chunk.length;
  requireCheck(bytes <= 8192);
  chunks.push(chunk);
}
const samples = JSON.parse(Buffer.concat(chunks).toString("utf8"));
requireCheck(Array.isArray(samples) && samples.length === 2);
let index = 0, closed = 0;
const history = [];
const session = createOfflineSceneHandSession({
  allowed: () => true,
  detect: async () => samples[index++],
  publish: hands => history.push(hands[0] ?? null),
});
const frame = () => ({ close: () => { closed++; } });
requireCheck(!(await session.submit(frame(), 0)) && index === 0);
requireCheck(session.start());
requireCheck(await session.submit(frame(), 0));
requireCheck(await session.submit(frame(), 90));
session.stop();
requireCheck(history.length === 2 && history[0] !== null && history[1] === null);
requireCheck(Object.keys(history[0]).sort().join(",") === "confidence,index,thumb");
const review = reviewHandFrames(history, true);
requireCheck(review.lost && !review.selection && review.yaw === 0 && review.pitch === 0 && closed === 3);
console.log("offline-scene-hand-proof: passed");
