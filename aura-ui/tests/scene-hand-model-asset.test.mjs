import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canVerifySceneHandModel, SCENE_HAND_MODEL, verifySceneHandModelAsset } from "../src/spatial/sceneHandModelAsset.ts";
test("rejects filenames and lengths before reading; rejects lying input lengths", async () => {
  const size = SCENE_HAND_MODEL.size;
  const noRead = async () => { throw new Error("should not read"); };
  assert.equal(canVerifySceneHandModel("other.task", size), false);
  assert.equal(await verifySceneHandModelAsset({name:"other.task",size,arrayBuffer:noRead}),false);
  assert.equal(await verifySceneHandModelAsset({name:SCENE_HAND_MODEL.name,size:size+1,arrayBuffer:noRead}),false);
  assert.equal(await verifySceneHandModelAsset({name:SCENE_HAND_MODEL.name,size,arrayBuffer:async()=>new ArrayBuffer(4)}),false);
});
test("rejects a same-size different file and accepts only exact digest output", async () => {
  const {name,size,sha256} = SCENE_HAND_MODEL;
  const asset = {name,size,arrayBuffer:async()=>new ArrayBuffer(size)};
  assert.equal(await verifySceneHandModelAsset(asset),false);
  assert.equal(await verifySceneHandModelAsset(asset,{digest:async (algorithm, bytes) => {
    assert.equal(algorithm,"SHA-256"); assert.equal(bytes.byteLength,size);
    return Uint8Array.from(Buffer.from(sha256,"hex")).buffer;
  }}),true);
});
test("explicit UI check does not connect detection, camera, storage, or a network source", () => {
  const src = readFileSync(new URL("../src/components/SceneHandModelCheck.tsx", import.meta.url), "utf8");
  assert.match(src,/onClick=\{\(\) => void check\(\)\}/);
  assert.doesNotMatch(src,/fetch\(|localStorage|getUserMedia|createFromModel|ipcRenderer/);
});
