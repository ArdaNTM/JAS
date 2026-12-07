import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inspectToyArmBrief, parseToyArmChoice, resolveToyArmChoice, parseToyArmOperation, changeToyArmPose, DEFAULT_TOY_ARM_POSE } from "../src/components/toyArmOperation.ts";
import { changeToyRobot, parseToyRobotDesign, toyRobotSceneKey, toyRobotTitle } from "../src/components/toyRobotDesign.ts";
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
  const legacyHeading = "Oyuncak robot · mavi · ölçek %150 · sol kol 60° · sağ kol 60°";
  const sceneState = history => ({ modelId: "toy-robot-v1", design: history.current });
  const scene = state => makeCreativeScene("toy-robot-v1", legacyHeading, sceneState(state));
  const before = scene(history);
  const editedHistory = changeToyRobot(history, parseToyArmOperation("Sağ kolu 45 derece kaldır"));
  const edited = scene(editedHistory);
  const undo = changeToyRobot(editedHistory, { kind:"undo" });
  const redo = changeToyRobot(undo, { kind:"redo" });
  assert.equal(edited.scale.x, 1);
  assert.notEqual(toyRobotSceneKey(sceneState(history)), toyRobotSceneKey(sceneState(editedHistory)));
  assert.equal(toyRobotSceneKey(sceneState(history)), toyRobotSceneKey(sceneState(undo)));
  assert.equal(scene(undo).getObjectByName("Sağ kol").rotation.z, 0);
  assert.equal(scene(redo).getObjectByName("Sağ kol").rotation.z, Math.PI/4);
  const compatibility = makeCreativeScene("toy-robot-v1", legacyHeading);
  assert.equal(compatibility.scale.x, 1.5);
  assert.equal(compatibility.getObjectByName("Sağ kol").rotation.z, Math.PI/3);
  assert.match(toyRobotTitle(editedHistory.current), /sağ kol 45°$/);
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
  assert.match(source, /const armOperation = inspectToyArmBrief\(text\);[\s\S]*?if \(!openToyRevision\)[\s\S]*?setCommand\(""\);\s*return;/);
  assert.match(source, /<ToyArmClarification angle=\{armQuestion.question.angleDegrees\}/);
  assert.match(source, /const toyDesign = toyRobotHistory\?\.current/);
  assert.match(source, /<DynamicHologram3D [^>]+toySceneState=\{toySceneState\}/);
  assert.doesNotMatch(source, /setHologramTarget\(toyRobotTitle\(/);
  const renderer = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(renderer, /const model = makeModel\(modelId, target, toySceneState, reliefWidth, lampSceneState, deskRevision\.side\)/);
  assert.match(renderer, /const makeScene = \(\) => makeCreativeScene\(creative, target, toySceneState, reliefWidth, lampSceneState, deskRevision\.side\)/);
  assert.match(renderer, /exportCreativeGlb\(makeScene\(\)\)/);
});

test("the actual Turkish scene entry renders the revision instead of the legacy heading", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const { fileURLToPath } = await import("node:url");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Scene } = await server.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const revision = changeToyRobot(initial(), parseToyArmOperation("Sağ kolu 45 derece kaldır"));
    const props = { target: "Eski başlık", modelId: "toy-robot-v1", active: true };
    const html = renderToStaticMarkup(React.createElement(Scene, {
      ...props, toySceneState: { modelId: "toy-robot-v1", design: revision.current },
    }));
    assert.match(html, /<h2>Oyuncak robot · sarı · ölçek %100 · sol kol 0° · sağ kol 45°<\/h2>/);
    assert.doesNotMatch(html, /Eski başlık|<video/);
    const legacy = renderToStaticMarkup(React.createElement(Scene, props));
    assert.match(legacy, /<h2>Eski başlık<\/h2>/);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    await server.close();
  }
});

test("ambiguity consumes only an explicit Turkish choice in the same revision", () => {
  const revision = initial();
  const question = inspectToyArmBrief("Kolu otuz derece kaldır");
  assert.deepEqual(question, { kind: "choose-arm", angleDegrees: 30 });
  const corrected = appendReviewedText("", stageVoiceReview(null, "Sağ kolu", "microphone").text);
  const choice = parseToyArmChoice(corrected);
  const pending = { revision, question };
  assert.deepEqual(resolveToyArmChoice(pending, revision, choice),
    { kind: "set-shoulder-angle", partId: "toy.arm.right", angleDegrees: 30 });
  assert.equal(resolveToyArmChoice(pending, initial(), choice), null);
  assert.equal(resolveToyArmChoice(pending, null, choice), null);
  assert.equal(resolveToyArmChoice(null, revision, choice), null);
  assert.equal(resolveToyArmChoice(pending, revision, "unrelated"), null);
  assert.equal(parseToyArmChoice("Sol kolu seç ve paylaş"), null);
  assert.equal(parseToyArmChoice("Sol\nkolu"), null);
  assert.deepEqual(revision.current.arms, { "toy.arm.left": 0, "toy.arm.right": 0 });
});

test("production clarification renders explicit accessible Turkish controls", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const { fileURLToPath } = await import("node:url");
  const vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { ToyArmClarification } = await vite.ssrLoadModule("/src/components/ToyArmClarification.tsx");
    const render = busy => renderToStaticMarkup(React.createElement(ToyArmClarification,
      { angle: 30, busy, onChoose: () => {}, onCancel: () => {} }));
    const html = render(false);
    assert.match(html, /Hangi kolu 30 dereceye getireyim/);
    assert.match(html, /Sol kolu seç[\s\S]*Sağ kolu seç[\s\S]*Seçimi iptal et/);
    assert.match(render(true), /disabled=""[^>]*>Sol kolu seç/);
  } finally { await vite.close(); }
});
