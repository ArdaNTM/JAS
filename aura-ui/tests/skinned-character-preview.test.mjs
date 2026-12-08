import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { AnimationMixer, Vector3 } from "three";

const asset = readFileSync(new URL("../src/assets/aura-skinned-character.glb", import.meta.url));
const component = readFileSync(new URL("../src/components/LocalSkinnedCharacterPreview.tsx", import.meta.url), "utf8");

function documentFromGlb() {
  assert.equal(asset.toString("ascii", 0, 4), "glTF");
  assert.equal(asset.readUInt32LE(4), 2);
  assert.equal(asset.readUInt32LE(8), asset.length);
  const jsonLength = asset.readUInt32LE(12);
  return JSON.parse(asset.toString("utf8", 20, 20 + jsonLength));
}

test("character demo is the exact pinned bundled GLB, self-contained and bounded", () => {
  assert.ok(asset.length < 400 * 1024);
  assert.match(component, new RegExp(createHash("sha256").update(asset).digest("hex")));
  const manifest = documentFromGlb();
  assert.equal(manifest.buffers.length, 1);
  assert.equal(manifest.buffers[0].uri, undefined);
  assert.equal(manifest.images, undefined);
  assert.equal(manifest.textures, undefined);
  assert.equal(manifest.skins.length, 1);
  assert.equal(manifest.skins[0].joints.length, 16);
  assert.ok(manifest.meshes.some(mesh => mesh.primitives.some(primitive =>
    "JOINTS_0" in primitive.attributes && "WEIGHTS_0" in primitive.attributes)));
  assert.deepEqual(manifest.animations.map(clip => clip.name).sort(), ["Adım", "Bekleme", "Selamlama"]);
});

test("production Three loader and mixer really deform weighted vertices", async () => {
  const forbidNetwork = new (await import("three")).LoadingManager();
  forbidNetwork.setURLModifier(() => { assert.fail("The sample must not resolve another resource"); });
  const result = await new GLTFLoader(forbidNetwork).parseAsync(Uint8Array.from(asset).buffer, "");
  const meshes = [];
  result.scene.traverse(obj => { if (obj.isSkinnedMesh) meshes.push(obj); });
  assert.ok(meshes.length > 3);
  const mixer = new AnimationMixer(result.scene);
  const wave = result.animations.find(clip => clip.name === "Selamlama");
  mixer.clipAction(wave).play();
  result.scene.updateMatrixWorld(true);
  const samples = meshes.map(mesh => {
    const color = mesh.geometry.getAttribute("skinWeight");
    const j = mesh.geometry.getAttribute("skinIndex");
    const indices = [];
    for (let i = 0; i < color.count; i++) {
      if (color.getX(i) > .05 && color.getY(i) > .05 &&
          [j.getX(i),j.getY(i)].some(n => mesh.skeleton.bones[n].name.endsWith("KolR"))) indices.push(i);
    }
    return {mesh, indices, before: indices.map(i => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld))};
  });
  assert.ok(samples.some(record => record.indices.length > 5));
  mixer.update(.73);
  result.scene.updateMatrixWorld(true);
  const distance = samples.reduce((max, record) => Math.max(max,
    ...record.indices.map((i, j) => record.mesh.getVertexPosition(i, new Vector3())
      .applyMatrix4(record.mesh.matrixWorld).distanceTo(record.before[j]))), 0);
  assert.ok(distance > .15, `weighted arm vertices moved ${distance} m`);
});
