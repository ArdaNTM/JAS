import test from "node:test";
import assert from "node:assert/strict";
import { checkHandRgb, decodePalmCandidates, prepareHandTensor, preparePalmTensor, projectHand } from "../src/spatial/handRgbGeometry.mjs";

function frame(width = 40, height = 80) {
  return { width, height, rgb: new Uint8Array(width * height * 3).fill(255) };
}

test("bounded RGB is letterboxed without losing portrait frame geometry", () => {
  const valid = frame();
  assert.throws(() => checkHandRgb({ ...valid, width: 961 }));
  assert.throws(() => checkHandRgb({ ...valid, rgb: valid.rgb.subarray(0, -1) }));
  const mapped = preparePalmTensor(valid);
  assert.equal(mapped.rgb[0], 0);
  assert.equal(mapped.rgb[(192 * 96 + 96) * 3], 1);
  assert.deepEqual(mapped.point(48, 0), [0, 0]);
  assert.deepEqual(mapped.point(144, 192), [40, 80]);
});

test("degenerate hand crops and low confidence cannot create scene observations", () => {
  assert.equal(prepareHandTensor(frame(), Array(7).fill([0, 0])), null);
  const valid = frame(90, 90);
  const crop = prepareHandTensor(valid, [[45, 54], [40, 49], [45, 40], [51, 42], [52, 48], [39, 48], [41, 46]]);
  assert.ok(crop);
  const points = Float32Array.from({ length: 63 }, (_, i) => i % 3 === 2 ? 0 : 112);
  assert.equal(projectHand(valid, points, .79, crop.point), null);
  assert.equal(projectHand(valid, points, .93, () => [0, -90]), null);
  const projected = projectHand(valid, points, .93, crop.point);
  assert.ok(projected && projected.points.length === 21);
});

test("palm decoder rejects NaN and suppresses duplicate anchors", () => {
  const delta = new Float32Array(2016 * 18);
  const score = new Float32Array(2016).fill(-100);
  assert.deepEqual(decodePalmCandidates(delta, score, (x, y) => [x, y]), []);
  delta[2] = delta[3] = delta[20] = delta[21] = 15;
  score[0] = score[1] = 2;
  const kept = decodePalmCandidates(delta, score, (x, y) => [x, y]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].length, 7);
  score[1] = NaN;
  assert.throws(() => decodePalmCandidates(delta, score, (x, y) => [x, y]));
});
