import test from "node:test";
import assert from "node:assert/strict";
import { adaptSceneDetectorFrames } from "../src/spatial/sceneDetectorFrames.ts";
import { reviewHandFrames } from "../src/spatial/sceneHandPreview.ts";
const candidate = (x=.5, confidence=.95) => ({
  confidence, points: Array.from({length: 21}, (_,i) => i===4 ? {x:x-.01,y:.5,z:100} : i===8 ? {x:x+.01,y:.5,z:200} : null),
});
const item = (timeMs, ...hands) => ({timeMs,hands,source:"not propagated"});
test("bounded adapter yields only needed, fresh scene landmarks", () => {
  const values = [item(10,candidate()),item(20,candidate(.45),candidate(.75))];
  assert.deepEqual(adaptSceneDetectorFrames(values,false), []);
  const parsed = adaptSceneDetectorFrames(values,true);
  assert.deepEqual(parsed[0],[{confidence:.95,thumb:{x:.49,y:.5},index:{x:.51,y:.5}}]);
  assert.equal(parsed[1].length,2);
  assert.throws(() => adaptSceneDetectorFrames(Array(25).fill(null),true));
});
test("timestamp gaps, replays, and malformed landmarks break a continuous interaction", () => {
  const parsed = adaptSceneDetectorFrames([
    item(0,candidate()),item(40,candidate()),item(340,candidate()),item(340,candidate(.9)),
    item(370,candidate(.9,.6)),item(400,candidate(.99)),item(430,candidate(1.2)),
    item(460,candidate(),candidate(),candidate()),
  ],true);
  assert.deepEqual(parsed.map(hands=>hands.length),[1,1,0,1,0,0,1,0,0]);
  assert.equal(reviewHandFrames(parsed.map(hands=>hands[0]??null),true).selection,null);
});
