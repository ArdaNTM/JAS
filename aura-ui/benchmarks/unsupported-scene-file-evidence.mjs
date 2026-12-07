import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describeSceneFileRequest, parseSceneFileRequest } from "../src/spatial/sceneFileRequest.ts";
import { lampRenderStyle } from "../src/components/lampDesign.ts";
import { isCreativeModel } from "../src/components/creativeScenes.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = new Set(["handleSubmit", "insertVoiceReview"]);
const functions = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && names.has(node.name?.text)) functions.push(node.getText(ast));
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(functions.length, 2);
const { outputText } = ts.transpileModule(functions.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } });

export function sceneFileSubmitFixture() {
  const bind = new Function("parseSceneFileRequest", "describeSceneFileRequest", "isCreativeModel", "lampRenderStyle", "appendReviewedText", `
    let composerMode = "task", chatDraft = "", command = "", voiceReview = null, blocked = false, drawer = false;
    let mainView = "hud", hologramModelId = "toy-robot-v1", hologramTarget = "Oyuncak robot", status = "", lampSceneState;
    const chat = [], forwarded = [];
    let replayStops = 0;
    const commandInputRef = { current: null };
    const setLocalSceneStatus = value => { status = value; }, setVoiceTaskDraft = () => {};
    const setCommand = value => { command = value; }, setChatDraft = value => { chatDraft = value; };
    const setComposerMode = value => { composerMode = value; }, setVoiceReview = value => { voiceReview = value; };
    const replay = { stop() { replayStops++; } }, clearLampFinish = () => {}, clearArmQuestion = () => {};
    const sendConversation = value => { chat.push(value); };
    const voiceHudShortcut = () => null, parseLampFinishBrief = () => null, parseDeskPlacementIntent = () => null;
    const parseToyArmChoice = () => null, isAsteroidPreviewRequest = () => false, parseLocalPanelIntent = () => null;
    const parseDecorativeReliefBrief = () => null, parseToyArmPitch = () => null, inspectToyArmBrief = () => null;
    const parseToyRobotDesign = () => null, parseLampDesign = () => null, parseHologramIntent = () => null;
    const executeDirective = value => { forwarded.push(value); };
    ${outputText}
    return {
      submit: (value = command) => { command = value; handleSubmit({ preventDefault() {} }); },
      submitChat: value => { composerMode = "chat"; chatDraft = value; handleSubmit({ preventDefault() {} }); },
      read: () => ({ status, command, composerMode, chat, forwarded, replayStops }),
      review: (captured, corrected) => { voiceReview = captured; return insertVoiceReview("task", corrected); },
      scope: value => { ({ mainView = "hud", hologramModelId = "toy-robot-v1", hologramTarget = "Oyuncak robot",
        drawer = false, blocked = false, lampSceneState } = value); },
    };
  `);
  return bind(parseSceneFileRequest, describeSceneFileRequest, isCreativeModel, lampRenderStyle, appendReviewedText);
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
