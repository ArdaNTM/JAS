import assert from "node:assert/strict";
import { Box3, Vector3 } from "three";
import { createSceneExportGate, prepareSceneExport } from "../src/spatial/sceneExportGate.ts";
import { changeLamp, lampSceneKey, lampRenderStyle, parseLampDesign } from "../src/components/lampDesign.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { reviewCreativeGlb } from "../src/components/reviewedCreativeGlb.ts";

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

export async function checkLampExportCancellation() {
  const started = deferred(), releaseOld = deferred(), reachedNewReview = deferred(), releaseNewReview = deferred();
  const gate = createSceneExportGate();
  let published = null, calls = 0, oldReviews = 0, failures = 0;
  const blue = changeLamp(null, parseLampDesign("Mavi masa lambası tasarla"));
  const green = changeLamp(blue, parseLampDesign("Rengini yeşil yap"));
  assert.equal(blue.current.color, "mavi");
  assert.equal(green.current.color, "yeşil");
  const lampState = history => ({ modelId: "lamp-v1", design: history.current });
  const sceneKey = history => "lamp-v1:design:" + lampSceneKey(lampState(history));
  const encode = history => exportCreativeGlb(makeCreativeScene("lamp-v1", "", undefined, undefined, lampState(history)));
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const oldRaw = await encode(blue);
    gate.select(sceneKey(blue));
    const previous = gate.begin(sceneKey(blue));
    const oldJob = prepareSceneExport(gate, previous, async () => async () => {
      started.resolve();
      await releaseOld.promise;
      return { data: oldRaw, mime: "model/gltf-binary" };
    }, async () => {
      oldReviews++;
      return reviewCreativeGlb;
    }, () => { calls++; }, () => { failures++; });
    await started.promise;
    assert.equal(gate.cancel(previous), true);
    assert.equal(gate.cancel(previous), false);
    assert.equal(gate.take(previous), false);
    // A user could retry immediately with the same design, even before changing the color.
    const retry = gate.begin(sceneKey(blue));
    assert.ok(retry);
    assert.equal(gate.cancel(previous), false);
    assert.equal(gate.preparing(retry), true);

    gate.select(sceneKey(green));
    const current = gate.begin(sceneKey(green));
    const newJob = prepareSceneExport(gate, current, async () => async () =>
      ({ data: await encode(green), mime: "model/gltf-binary" }), async () => {
      reachedNewReview.resolve();
      await releaseNewReview.promise;
      return reviewCreativeGlb;
    }, (artifact, review) => {
      calls++;
      published = { artifact, review };
    }, () => { failures++; });
    await Promise.race([reachedNewReview.promise, newJob.then(() => {
      if (!published && failures) throw new Error("Yeni sahne dosyası hazırlanamadı.");
    })]);
    releaseOld.resolve();
    await oldJob;
    assert.equal(oldReviews, 0);
    assert.equal(calls, 0);
    assert.equal(failures, 0);
    assert.equal(gate.preparing(current), true);
    releaseNewReview.resolve();
    await newJob;
    assert.equal(calls, 1);
    assert.equal(failures, 0);
    assert.ok(published.review.path.length);
    assert.equal(gate.take(previous), false);
    assert.equal(gate.take(current), true);
    assert.equal(gate.take(current), false);

    const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const loader = new GLTFLoader();
    async function read(data, expected) {
      const { scene } = await loader.parseAsync(data, "");
      const dims = new Box3().setFromObject(scene, true).getSize(new Vector3()).toArray();
      const mesh = scene.getObjectByName("Abajur").children.find(child => child.isMesh);
      assert.equal(mesh.material.color.getHexString(), Number(lampRenderStyle("", lampState(expected)).color).toString(16).padStart(6,"0"));
      return { dims: dims.map(value => Math.round(value * 1000) / 1000), shade: mesh.material.color.getHexString() };
    }
    const before = await read(oldRaw, blue), after = await read(published.artifact.data, green);
    assert.deepEqual(before.dims, after.dims);
    assert.notEqual(before.shade, after.shade);
    return { previousColor: before.shade, lastColor: after.shade, extents: after.dims,
      cancelledResultReviewed: false, acceptedPreviews: calls, staleSaveRejected: true };
  } finally {
    releaseOld.resolve();
    releaseNewReview.resolve();
    if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old;
  }
}
