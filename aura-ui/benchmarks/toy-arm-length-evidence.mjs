import assert from "node:assert/strict";
import { Euler, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { sceneFileSubmitFixture } from "./unsupported-scene-file-evidence.mjs";
import { stageVoiceReview } from "../src/voice/reviewTranscript.ts";
import { changeToyRobot, toyRobotSceneKey } from "../src/components/toyRobotDesign.ts";
import { readToyRobotProject, serializeToyRobotProject } from "../src/components/toyRobotProject.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { exportToyArmGlb } from "../src/components/toyArmGlb.ts";
import { exportToyArmAnimation } from "../src/components/toyArmAnimation.ts";

const left = "toy.arm.left", right = "toy.arm.right";
const round = value => Math.round(value * 1e5) / 1e5 || 0;
const stateOf = history => ({ modelId: "toy-robot-v1", design: history.current });
const unedited = () => {
  let model = changeToyRobot(null, { kind: "new", color: "mavi" });
  model = changeToyRobot(model, { kind: "set-shoulder-angle", partId: left, angleDegrees: 20 });
  model = changeToyRobot(model, { kind: "set-shoulder-angle", partId: right, angleDegrees: 35 });
  return changeToyRobot(model, { kind: "set-shoulder-pitch", partId: left, angleDegrees: 15 });
};

function measureArm(scene, partId) {
  let arm;
  scene.updateMatrixWorld(true);
  scene.traverse(node => { if (node.userData.partId === partId) arm = node; });
  assert.ok(arm, partId);
  const pivot = arm.getWorldPosition(new Vector3());
  const orientation = arm.getWorldQuaternion(new Quaternion());
  const frame = orientation.clone().invert();
  const minimum = new Vector3(Infinity, Infinity, Infinity), maximum = new Vector3(-Infinity, -Infinity, -Infinity);
  let meshes = 0;
  arm.traverse(node => {
    if (!node.isMesh) return;
    meshes++;
    const vertices = node.geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      const point = new Vector3().fromBufferAttribute(vertices, i).applyMatrix4(node.matrixWorld).sub(pivot).applyQuaternion(frame);
      minimum.min(point); maximum.max(point);
    }
  });
  assert.equal(meshes, 2);
  const angles = new Euler().setFromQuaternion(orientation, "XYZ").toArray().slice(0, 3).map(a => Math.round(a * 180 / Math.PI) || 0);
  return { pivot: pivot.toArray().map(round), angles, dimensions: maximum.sub(minimum).toArray().map(round) };
}

export async function checkToyArmLength() {
  const baseline = unedited();
  const writer = sceneFileSubmitFixture(baseline);
  const initialBytes = serializeToyRobotProject(baseline);
  assert.equal(JSON.parse(initialBytes).version, 2);
  const unpitched = changeToyRobot(null, { kind: "new", color: "mavi" });
  const v1 = serializeToyRobotProject(unpitched);
  assert.equal(JSON.parse(v1).version, 1);
  assert.equal(serializeToyRobotProject((await readToyRobotProject(new Blob([v1]))).history), v1);
  assert.equal(serializeToyRobotProject((await readToyRobotProject(new Blob([initialBytes]))).history), initialBytes);
  writer.submit("Sol kolu yüzde yirmi uzat.");
  const lengthened = writer.robot().history;
  assert.notEqual(lengthened, baseline);
  assert.deepEqual(lengthened.current.armLength, { [left]: 120, [right]: 100 });
  assert.equal(lengthened.current.arms, baseline.current.arms);
  assert.equal(lengthened.current.armPitch, baseline.current.armPitch);
  assert.match(writer.read().status, /Sol kol uzunluğu güncellendi.*%120/u);
  assert.deepEqual(writer.read().forwarded, []);
  assert.notEqual(toyRobotSceneKey(stateOf(baseline)), toyRobotSceneKey(stateOf(lengthened)));
  for (const invalid of ["Sol kolu yüzde kırk uzat.", "Sol kolu yüzde yirmi virgül beş uzat.", "Sol kolun uzunluğunu %141 yap.", "Onu yüzde on uzat."]) {
    writer.submit(invalid);
    assert.equal(writer.robot().history, lengthened);
  }
  assert.deepEqual(writer.read().forwarded, []);
  const reviewed = sceneFileSubmitFixture(baseline);
  assert.equal(reviewed.review(stageVoiceReview(null, "Sol kolu yüzde yirmi uzak", "microphone"), "Sol kolu yüzde yirmi uzat."), true);
  assert.equal(reviewed.robot().history, baseline);
  reviewed.submit();
  assert.deepEqual(reviewed.robot().history, lengthened);
  const absolute = sceneFileSubmitFixture(baseline);
  absolute.submit("Sol kolun uzunluğunu yüzde yüz yirmi yap.");
  assert.deepEqual(absolute.robot().history, lengthened);

  const encoded = serializeToyRobotProject(lengthened);
  const data = JSON.parse(encoded);
  assert.equal(data.version, 3);
  assert.deepEqual(await readToyRobotProject(new Blob([encoded])), { kind: "ready", history: lengthened });
  for (const alter of [
    item => { item.version = 2; },
    item => { item.revision.current.armLength[left] = 141; },
    item => { item.revision.current.armLength[left] = 100; },
    item => { item.revision.current.armLength.code = "unsupported field"; },
    item => { item.revision.current.armLength[right] = "100"; },
  ]) {
    const copy = JSON.parse(encoded);
    alter(copy);
    assert.deepEqual(await readToyRobotProject(new Blob([JSON.stringify(copy)])), { kind: "invalid" });
  }
  const reloaded = sceneFileSubmitFixture((await readToyRobotProject(new Blob([encoded]))).history);
  reloaded.submit("Son değişikliği geri al.");
  const undone = reloaded.robot().history;
  assert.deepEqual(undone.current, baseline.current);
  assert.equal(JSON.parse(serializeToyRobotProject(undone)).version, 3);
  reloaded.submit("Son değişikliği yinele.");
  const redone = reloaded.robot().history;
  assert.deepEqual(redone, lengthened);

  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    const sample = [];
    for (const model of [baseline, lengthened, undone, redone]) {
      const { scene } = await new GLTFLoader().parseAsync(
        await exportCreativeGlb(makeCreativeScene("toy-robot-v1", "", stateOf(model))), "");
      sample.push([measureArm(scene, left), measureArm(scene, right)]);
    }
    const [before, after, restored, repeated] = sample;
    assert.deepEqual(before, restored);
    assert.deepEqual(after, repeated);
    assert.deepEqual(after[1], before[1]);
    assert.deepEqual(after[0].pivot, before[0].pivot);
    assert.deepEqual(after[0].angles, [15, 0, -20]);
    assert.deepEqual(after[0].angles, before[0].angles);
    assert.equal(after[0].dimensions[0], before[0].dimensions[0]);
    assert.equal(after[0].dimensions[2], before[0].dimensions[2]);
    assert.ok(Math.abs(after[0].dimensions[1] / before[0].dimensions[1] - 1.2) < 1e-4);
    const isolated = await new GLTFLoader().parseAsync(await exportToyArmGlb("", stateOf(lengthened), left), "");
    assert.deepEqual(measureArm(isolated.scene, left), after[0]);
    const animation = await new GLTFLoader().parseAsync(await exportToyArmAnimation("", stateOf(lengthened), left, 50, 2), "");
    assert.equal(animation.animations[0].duration, 2);
    assert.deepEqual(measureArm(animation.scene, left), after[0]);
    return { selectedPart: left, unchangedPart: right, lengthRatio: 1.2, priorAngles: after[0].angles,
      fixedPivot: true, undoRedo: true, editableVersion: 3, previousVersionsPreserved: true,
      isolatedArmAndAnimationPreserved: true, correctedReviewMatches: true, forwardedToCore: 0 };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}
