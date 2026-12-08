import { astralDraftCanSubmit } from "../src/components/astralDraftLimits.ts";
import { parseSceneFileRequest } from "../src/spatial/sceneFileRequest.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { AnimationMixer, Euler, LoopOnce, MathUtils } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { parseToyArmPitch, parseToyArmOperation } from "../src/components/toyArmOperation.ts";
import { changeToyRobot, toyRobotSceneKey } from "../src/components/toyRobotDesign.ts";
import { readToyRobotProject, serializeToyRobotProject } from "../src/components/toyRobotProject.ts";
import { exportToyArmAnimation } from "../src/components/toyArmAnimation.ts";

const initial = () => changeToyRobot(null, { kind: "new", color: "mavi" });

test("X-axis commands require one named side and one bounded signed angle in Turkish", () => {
  assert.deepEqual(parseToyArmPitch("Sağ kolu X ekseninde eksi on beş derece döndür."),
    { kind: "set-shoulder-pitch", partId: "toy.arm.right", angleDegrees: -15 });
  for (const invalid of ["Kolu X ekseninde 15 derece döndür", "Sol kolu X ekseninde 15 derece döndür; sol kola dokunma",
    "Sol kolu X ekseninde -61 derece döndür", "Sol kolu X ekseninde eksi -5 derece döndür",
    "Sol kolu X ekseninde 15 derece döndür ve öbür kolu kaldır", "Sol kolu X ekseninde 15 derece\ndöndür"]) {
    assert.equal(parseToyArmPitch(invalid), "invalid");
  }
  assert.equal(parseToyArmPitch("Sol kolu 15 derece kaldır"), null);
  const base = initial();
  const tilted = changeToyRobot(base, parseToyArmPitch("Sol kolu X ekseninde 15 derece döndür"));
  const key = design => toyRobotSceneKey({ modelId: "toy-robot-v1", design });
  assert.notEqual(key(base.current), key(tilted.current));
  assert.equal(changeToyRobot(tilted, parseToyArmPitch("Sol kolu X ekseninde 15 derece döndür")), tilted);
  assert.equal(key(changeToyRobot(tilted, parseToyArmPitch("Sol kolu X ekseninde 0 derece döndür")).current), key(base.current));
});

test("production task stages X-axis review; stale or duplicate Apply cannot touch another revision", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const ast = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set(["handleSubmit", "clearArmQuestion", "applyToyPitch"]);
  const functions = [];
  function find(node) {
    if (ts.isFunctionDeclaration(node) && names.has(node.name?.text)) functions.push(node.getText(ast));
    ts.forEachChild(node, find);
  }
  find(ast);
  assert.equal(functions.length, 3);
  assert.match(app, /onClick=\{\(\) => applyToyPitch\(toyPitchReview\)\}>X ekseni dönüşünü uygula/);
  const { outputText } = ts.transpileModule(functions.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  const bind = new Function("astralDraftCanSubmit", "parseSceneFileRequest", "parseToyArmPitch", "changeToyRobot", "setOriginal", `
    let composerMode = "task", chatDraft = "", command = "", blocked = false;
    let mainView = "hud", hologramModelId = "toy-robot-v1", hologramTarget = "Oyuncak robot";
    let shown = null, status = "", history = setOriginal;
    const pendingToyPitch = { current: null }, activeToyPitch = { current: history };
    const pendingArm = { current: null }, setArmQuestion = () => {};
    const setToyPitchReview = value => { shown = value; }, setLocalSceneStatus = value => { status = value; };
    const setToyRobotHistory = value => { history = value; }, setCommand = value => { command = value; };
    const replay = { stop() {} }, clearLampFinish = () => {}, setVoiceTaskDraft = () => {};
    const voiceHudShortcut = () => null, parseLampFinishBrief = () => null, parseDeskPlacementIntent = () => null;
    const parseToyArmChoice = () => null, isAsteroidPreviewRequest = () => false, parseLocalPanelIntent = () => null;
    const parseDecorativeReliefBrief = () => null;
    ${outputText}
    return {
      submit: value => { command = value; handleSubmit({ preventDefault() {} }); },
      apply: applyToyPitch, leave: () => { activeToyPitch.current = null; }, snapshot: () => ({ shown, status, history }),
    };
  `);
  const baseline = initial();
  const flow = bind(astralDraftCanSubmit, parseSceneFileRequest, parseToyArmPitch, changeToyRobot, baseline);
  flow.submit("Sol kolu X ekseninde 15 derece döndür.");
  const old = flow.snapshot().shown;
  assert.equal(flow.snapshot().history, baseline);
  flow.submit("Sağ kolu X ekseninde eksi on beş derece döndür.");
  flow.apply(old);
  assert.equal(flow.snapshot().history, baseline);
  const current = flow.snapshot().shown;
  flow.apply(current); flow.apply(current);
  assert.deepEqual(flow.snapshot().history.current.armPitch, { "toy.arm.left": 0, "toy.arm.right": -15 });
  assert.equal(flow.snapshot().history.past.length, 1);
  const stale = bind(astralDraftCanSubmit, parseSceneFileRequest, parseToyArmPitch, changeToyRobot, baseline);
  stale.submit("Sol kolu X ekseninde 15 derece döndür.");
  const rejected = stale.snapshot().shown; stale.leave(); stale.apply(rejected);
  assert.equal(stale.snapshot().history, baseline);
  stale.submit("Sol kolu X ekseninde 15 derece döndür.");
  assert.match(stale.snapshot().status, /önce yerel oyuncak robot/);
});

test("portable project preserves X history and rejects v1 / v2 cross-version data", async () => {
  const base = initial();
  const edited = changeToyRobot(base, parseToyArmPitch("Sol kolu X ekseninde 15 derece döndür."));
  const undone = changeToyRobot(edited, { kind: "undo" });
  assert.equal(JSON.parse(serializeToyRobotProject(base)).version, 1);
  assert.equal(JSON.parse(serializeToyRobotProject(undone)).version, 2);
  assert.deepEqual(await readToyRobotProject(new Blob([serializeToyRobotProject(undone)])), { kind: "ready", history: undone });
  const data = JSON.parse(serializeToyRobotProject(edited));
  data.version = 1;
  assert.deepEqual(await readToyRobotProject(new Blob([JSON.stringify(data)])), { kind: "invalid" });
  data.version = 2; data.revision.current.armPitch["toy.arm.left"] = 61;
  assert.deepEqual(await readToyRobotProject(new Blob([JSON.stringify(data)])), { kind: "invalid" });
});

test("reopened GLB raising animation preserves the applied X pitch while Z evolves", async () => {
  const base = changeToyRobot(initial(), parseToyArmOperation("Sol kolu yirmi derece kaldır"));
  const edited = changeToyRobot(base, parseToyArmPitch("Sol kolu X ekseninde on beş derece döndür."));
  const old = globalThis.FileReader;
  globalThis.FileReader = class { async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend?.(); } };
  try {
    const bytes = await exportToyArmAnimation("", { modelId: "toy-robot-v1", design: edited.current }, "toy.arm.left", 50, 2);
    const { scene, animations } = await new GLTFLoader().parseAsync(bytes, "");
    let arm;
    scene.traverse(node => { if (node.userData.partId === "toy.arm.left") arm = node; });
    assert.ok(arm);
    const angles = () => new Euler().setFromQuaternion(arm.quaternion, "XYZ").toArray().slice(0, 3)
      .map(angle => Math.round(MathUtils.radToDeg(angle)) || 0);
    const mixer = new AnimationMixer(scene);
    const action = mixer.clipAction(animations[0]);
    action.setLoop(LoopOnce, 1); action.clampWhenFinished = true; action.play();
    assert.deepEqual(angles(), [15, 0, -20]);
    mixer.update(1); assert.deepEqual(angles(), [15, 0, -35]);
    mixer.update(1); assert.deepEqual(angles(), [15, 0, -50]);
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
});
