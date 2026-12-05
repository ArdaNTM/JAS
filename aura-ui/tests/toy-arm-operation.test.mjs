import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseToyArmOperation, changeToyArmPose, DEFAULT_TOY_ARM_POSE } from "../src/components/toyArmOperation.ts";
import { changeToyRobot, parseToyRobotDesign, toyRobotTitle } from "../src/components/toyRobotDesign.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { readLocalGlbModel } from "../src/spatial/localGlbPreview.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

const initial = () => changeToyRobot(null, parseToyRobotDesign("Bir oyuncak robot tasarla"));

test("Turkish typed and corrected voice use the same validated articulation and can undo", () => {
  const spoken = stageVoiceReview(null, "Sol kolu otuz derece kaldır", "microphone");
  assert.ok(spoken);
  const typed = "Sol kolu 30 derece kaldır";
  const corrected = appendReviewedText("", spoken.text);
  assert.deepEqual(parseToyArmOperation(corrected), parseToyArmOperation(typed));
  const history = initial();
  assert.equal(changeToyRobot(null, parseToyArmOperation(typed)), null);
  const edited = changeToyRobot(history, parseToyArmOperation(corrected));
  assert.deepEqual(edited.current.arms, { "toy.arm.left":30, "toy.arm.right":0 });
  assert.equal(changeToyRobot(edited, {kind:"undo"}).current, history.current);
  assert.equal(changeToyRobot(changeToyRobot(edited, {kind:"undo"}), {kind:"redo"}).current, edited.current);
  assert.equal(parseToyArmOperation("Kolu 30 derece kaldır"), "ambiguous");
  assert.equal(parseToyArmOperation("Sağ kolu 90 derece kaldır"), "invalid");
  assert.equal(parseToyArmOperation("Sağ kolu kırk beş derece kaldır").angleDegrees, 45);
  assert.equal(parseToyArmOperation("Sağ kolu altmış bir derece kaldır"), "invalid");
  assert.equal(parseToyArmOperation("Sağ kolu 40 derece kaldır ve paylaş"), "invalid");
  assert.equal(changeToyArmPose(DEFAULT_TOY_ARM_POSE, {kind:"set-shoulder-angle",partId:"toy.arm.left", angleDegrees:-1}), DEFAULT_TOY_ARM_POSE);
});

test("actual one-arm geometry pivots at the joint and reopened GLB preserves the named transform", async () => {
  const history = initial();
  const scene = state => makeCreativeScene("toy-robot-v1", toyRobotTitle(state.current));
  const before = scene(history);
  const edited = scene(changeToyRobot(history, parseToyArmOperation("Sağ kolu 45 derece kaldır")));
  const rightBefore = before.getObjectByName("Sağ kol");
  const right = edited.getObjectByName("Sağ kol");
  assert.deepEqual(right.position, rightBefore.position);
  assert.equal(right.rotation.z, Math.PI/4);
  assert.equal(edited.getObjectByName("Sol kol").rotation.z, 0);
  assert.deepEqual(right.children[1].position, rightBefore.children[1].position);
  assert.notDeepEqual(right.localToWorld(right.children[1].position.clone()), rightBefore.localToWorld(rightBefore.children[1].position.clone()));
  const saved = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => {this.result=value;this.onloadend?.();}); }
  };
  try {
    right.userData.privateValue = "unrelated metadata";
    const bytes = await exportCreativeGlb(edited);
    assert.ok(readLocalGlbModel(bytes).assembly);
    const length = new DataView(bytes).getUint32(12,true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,length)));
    const node = json.nodes.find(item => item.name === "Sağ kol");
    assert.deepEqual(node.extras, {partId:"toy.arm.right"});
    assert.ok(node.rotation || node.matrix);
  } finally { if (saved === undefined) delete globalThis.FileReader; else globalThis.FileReader=saved; }
});

test("recognized operations enter the actual Görev submit path and never fall through on missing context", () => {
  const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(source, /insertVoiceReview\("task", reviewed\)/);
  assert.match(source, /const armOperation = parseToyArmOperation\(text\);[\s\S]*?if \(!toyOpen \|\| !toyRobotHistory\)[\s\S]*?setCommand\(""\);\s*return;/);
  assert.match(source, /Hangi kolu kaldırayım: sol kolu mu, sağ kolu mu\?/);
});
