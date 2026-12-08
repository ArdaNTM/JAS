import { astralDraftCanSubmit } from "../src/components/astralDraftLimits.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describeSceneFileRequest, parseSceneFileRequest } from "../src/spatial/sceneFileRequest.ts";
import { inspectToyArmBrief, parseToyArmChoice, resolveToyArmChoice } from "../src/components/toyArmOperation.ts";
import { changeToyRobot, parseToyRobotDesign } from "../src/components/toyRobotDesign.ts";
import { lampRenderStyle } from "../src/components/lampDesign.ts";
import { isCreativeModel } from "../src/components/creativeScenes.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = new Set(["handleSubmit", "insertVoiceReview", "clearArmQuestion", "choosePendingArm", "applyArm"]);
const functions = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && names.has(node.name?.text)) functions.push(node.getText(ast));
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(functions.length, names.size);
const { outputText } = ts.transpileModule(functions.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } });

export function sceneFileSubmitFixture(toyRevision = null, onReplayStop = () => {}) {
  const bind = new Function("astralDraftCanSubmit", "parseSceneFileRequest", "describeSceneFileRequest", "isCreativeModel", "lampRenderStyle", "appendReviewedText", "inspectToyArmBrief", "parseToyArmChoice", "resolveToyArmChoice", "changeToyRobot", "parseToyRobotDesign", "toyRevision", "onReplayStop", `
    let composerMode = "task", chatDraft = "", command = "", voiceReview = null, blocked = false, drawer = false;
    let mainView = "hud", hologramModelId = "toy-robot-v1", hologramTarget = "Oyuncak robot", status = "", lampSceneState;
    const chat = [], forwarded = [];
    let replayStops = 0, pendingArm = { current: null }, armQuestion = null;
    let openToyRevision = toyRevision, toyRobotHistory = toyRevision;
    const setArmQuestion = value => { armQuestion = value; };
    const setMainView = value => { mainView = value; }, setLampHistory = () => {};
    const setHologramModelId = value => { hologramModelId = value; }, setHologramTarget = value => { hologramTarget = value; };
    const setToyRobotHistory = value => { toyRobotHistory = value; if (openToyRevision) openToyRevision = value; };
    const activeToyPitch = { current: null }, pendingToyPitch = { current: null };
    const setToyPitchReview = () => {};
    const openComposer = () => {}; // Focus and disclosure are tested in the actual browser.
    const setLocalSceneStatus = value => { status = value; }, setVoiceTaskDraft = () => {};
    const setCommand = value => { command = value; }, setChatDraft = value => { chatDraft = value; };
    const setComposerMode = value => { composerMode = value; }, setVoiceReview = value => { voiceReview = value; };
    const replay = { stop() { replayStops++; onReplayStop(); } }, clearLampFinish = () => {};
    const sendConversation = value => { chat.push(value); };
    const voiceHudShortcut = () => null, parseLampFinishBrief = () => null, parseDeskPlacementIntent = () => null;
    const isAsteroidPreviewRequest = () => false, parseLocalPanelIntent = () => null;
    const parseDecorativeReliefBrief = () => null, parseToyArmPitch = () => null;
    const parseLampDesign = () => null, parseHologramIntent = () => null;
    const executeDirective = value => { forwarded.push(value); };
    // App's destination-aware writer opening is exercised with a real DOM
    // elsewhere; this harness retains the exact mode before submitting.
    const openComposerAtMode = mode => { setComposerMode(mode); openComposer(); };
    ${outputText}
    return {
      submit: (value = command) => { command = value; handleSubmit({ preventDefault() {} }); },
      submitChat: value => { composerMode = "chat"; chatDraft = value; handleSubmit({ preventDefault() {} }); },
      read: () => ({ status, command, composerMode, chat, forwarded, replayStops }),
      review: (captured, corrected) => { voiceReview = captured; return insertVoiceReview("task", corrected); },
      scope: value => { ({ mainView = "hud", hologramModelId = "toy-robot-v1", hologramTarget = "Oyuncak robot",
        drawer = false, blocked = false, lampSceneState } = value);
        openToyRevision = mainView === "hud" && hologramModelId === "toy-robot-v1" && hologramTarget ? toyRobotHistory : null; },
      robot: () => ({ history: toyRobotHistory, pending: pendingArm.current, armQuestion }),
    };
  `);
  return bind(astralDraftCanSubmit, parseSceneFileRequest, describeSceneFileRequest, isCreativeModel, lampRenderStyle, appendReviewedText, inspectToyArmBrief, parseToyArmChoice, resolveToyArmChoice, changeToyRobot, parseToyRobotDesign, toyRevision, onReplayStop);
}

export function checkUnsupportedSceneFile() {
  const prompt = "Export the toy robot as FBX.";
  const typed = sceneFileSubmitFixture();
  typed.submit(prompt);
  const a = typed.read();
  assert.equal(a.status, "FBX bu modelde desteklenmiyor. Kullanılabilir biçim: GLB. Dosya hazırlanmadı.");
  assert.equal(a.composerMode, "task");
  assert.equal(a.command, "");
  assert.equal(a.replayStops, 0);
  assert.deepEqual(a.forwarded, []);
  assert.deepEqual(a.chat, []);
  const reviewed = sceneFileSubmitFixture();
  assert.equal(reviewed.review(stageVoiceReview(null, "Export the toy robot as FPS.", "microphone"), prompt), true);
  assert.equal(reviewed.read().status, "");
  assert.equal(reviewed.read().command, prompt);
  reviewed.submit();
  assert.deepEqual(reviewed.read(), a);
  const supported = sceneFileSubmitFixture();
  supported.submit("Oyuncak robotu GLB olarak dışa aktar.");
  assert.match(supported.read().status, /GLB kopyasını önizle/);
  assert.deepEqual(supported.read().forwarded, []);
  return { requested: "FBX", offered: ["GLB"], status: a.status, typedAndReviewedMatch: true,
    doesNotPrepareFile: true, forwardedToCore: a.forwarded.length };
}
