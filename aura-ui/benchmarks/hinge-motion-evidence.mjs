import assert from "node:assert/strict";
import { AnimationMixer, LoopOnce, Vector3 } from "three";
import { hingeAngleAt, reviewHingeMotion } from "../src/spatial/hingeMotionPlan.ts";
import { exportHingedBoxMotion, HINGE_PIVOT_LABEL, HINGE_LID_LENGTH } from "../src/spatial/hingedBoxScene.ts";

export async function checkHingeMotion() {
  const valid = reviewHingeMotion("45", "1,8");
  assert.equal(valid.kind, "ready");
  const invalid = reviewHingeMotion("76", "1,8");
  assert.deepEqual(invalid, { kind: "angle" });
  assert.equal(reviewHingeMotion("75", "1,8").kind, "ready");
  assert.equal(reviewHingeMotion("45", "4,1").kind, "duration");
  const forged = { ...valid.plan, keyframes: [
    valid.plan.keyframes[0], { ...valid.plan.keyframes[1], degrees: 76 }, valid.plan.keyframes[2],
  ] };
  await assert.rejects(exportHingedBoxMotion(forged), /geçersiz/);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const { scene, animations } = await new GLTFLoader().parseAsync(await exportHingedBoxMotion(valid.plan), "");
    assert.equal(animations.length, 1);
    const clip = animations[0];
    assert.equal(clip.tracks.length, 1);
    const find = name => scene.getObjectByName(name.replaceAll(" ", "_"));
    const pivot = find(HINGE_PIVOT_LABEL), base = find("Sabit alt tabla"), lid = find("Hareketli kapak");
    assert.ok(pivot && base && lid && lid.parent === pivot);
    assert.ok(clip.tracks[0].name.startsWith(pivot.name + "."));
    const rounded = n => Math.round(n * 1e5) / 1e5;
    const points = [0, .45, .9, 1.35, 1.8];
    const angles = [];
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(clip).setLoop(LoopOnce, 1).play().clampWhenFinished = true;
    const pivotBefore = pivot.position.toArray();
    const baseBefore = base.position.toArray();
    for (const seconds of points) {
      mixer.setTime(seconds);
      scene.updateMatrixWorld(true);
      const axis = new Vector3(1, 0, 0).applyQuaternion(pivot.quaternion);
      const measured = Math.atan2(axis.y, axis.x) * 180 / Math.PI;
      angles.push(rounded(measured));
      const expected = hingeAngleAt(valid.plan, seconds * 1000);
      assert.ok(Math.abs(expected - measured) < .001);
      const lidOffset = lid.getWorldPosition(new Vector3()).sub(pivot.getWorldPosition(new Vector3()));
      assert.ok(Math.abs(lidOffset.length() - HINGE_LID_LENGTH / 2) < .000001);
      assert.deepEqual(pivot.position.toArray(), pivotBefore);
      assert.deepEqual(base.position.toArray(), baseBefore);
    }
    assert.deepEqual(angles, [0, 22.5, 45, 22.5, 0]);
    return { rejectedDegrees: 76, allowedMaxDegrees: 75, sampledSeconds: points, angles, fixedBaseAndPivot: true };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}
