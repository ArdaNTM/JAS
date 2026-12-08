import { astralDraftCanSubmit } from "../src/components/astralDraftLimits.ts";
import { parseSceneFileRequest } from "../src/spatial/sceneFileRequest.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { changeLamp, lampFinishLabel, lampSceneKey } from "../src/components/lampDesign.ts";
import { confirmLampFinish, parseLampFinishBrief, previewLampFinish } from "../src/components/lampFinishBrief.ts";
import { readLampProject, serializeLampProject } from "../src/components/lampProject.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

const source = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("Turkish text and explicitly corrected transcript produce identical bounded lamp surface proposals", () => {
  const spoken = stageVoiceReview(null, "Lambanın yüzeyini mal yap.", "microphone");
  assert.equal(parseLampFinishBrief(spoken.text), null);
  const typed = parseLampFinishBrief("Lambanın yüzeyini mat yap.");
  assert.deepEqual(parseLampFinishBrief(appendReviewedText("", "Lambanın yüzeyini mat yap.")), typed);
  for (const unsupported of ["Lambanın yüzeyini mavi yap.", "Masa lambası mat ve metalik olsun", "Mat bir masa lambası\noluştur"]) {
    assert.equal(parseLampFinishBrief(unsupported), null);
  }
  assert.deepEqual(parseLampFinishBrief("Hey AURA, METALİK BİR MASA LAMBASI OLUŞTUR!"), { kind: "new", finish: "metal" });
  assert.equal(previewLampFinish(null, typed), null);
});

test("production Turkish review controls only forward the shown plan; fresh scope and history are required", () => {
  const compiled = ts.transpileModule(source("../src/components/LampSurfaceReview.tsx"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  const jsx = (type, props) => ({ type, props });
  new Function("require", "module", "exports", compiled)(id => {
    if (id === "react/jsx-runtime") return { jsx, jsxs: jsx };
    if (id === "./lampDesign") return { lampFinishLabel };
    assert.fail(id);
  }, module, module.exports);
  let current = changeLamp(null, { kind: "new", color: "mavi" });
  let scope = { kind: "lamp", history: current };
  let pending = previewLampFinish(scope, parseLampFinishBrief("Lambanın dış yüzeyini mat yap."));
  function render(plan = pending) {
    return module.exports.default({
      plan,
      onApply(candidate) {
        assert.equal(candidate, plan);
        if (pending !== candidate) return;
        pending = null;
        const next = confirmLampFinish(scope, candidate);
        if (!next) return;
        scope = { kind: "lamp", history: current = next };
      },
      onCancel(candidate) { if (pending === candidate) pending = null; },
    });
  }
  const tree = render();
  assert.equal(tree.props["aria-label"], "Masa lambası yüzey önerisi");
  assert.equal(tree.props.children[0].props.role, "status");
  assert.equal(current.current.finish, undefined);
  const abandoned = tree.props.children[1].props.onClick;
  tree.props.children[2].props.onClick();
  pending = previewLampFinish(scope, parseLampFinishBrief("Lambanın yüzeyini metalik yap."));
  abandoned();
  assert.equal(current.current.finish, undefined);
  assert.notEqual(pending, null);
  const fresh = render().props.children[1].props.onClick;
  fresh();
  assert.equal(current.current.finish, "metal");
  assert.equal(current.current.color, "mavi");
  assert.equal(current.past.length, 1);
  fresh();
  assert.equal(current.past.length, 1);
  assert.equal(previewLampFinish(scope, parseLampFinishBrief("Lambanın yüzeyini metalik yap.")), null);
  const obsolete = previewLampFinish(scope, parseLampFinishBrief("Lambanın yüzeyini mat yap."));
  scope = { kind: "lamp", history: changeLamp(current, { kind: "color", color: "yeşil" }) };
  assert.equal(confirmLampFinish(scope, obsolete), null);
});

test("applied finish changes scene identity, uses version 2 only when needed, rejects mismatches", async () => {
  const baseline = changeLamp(null, { kind: "new", color: "mavi" });
  const scope = { kind: "lamp", history: baseline };
  const plan = previewLampFinish(scope, parseLampFinishBrief("Lambanın yüzeyini mat yap."));
  const applied = confirmLampFinish(scope, plan);
  const key = d => lampSceneKey({ modelId: "lamp-v1", design: d });
  assert.notEqual(key(applied.current), key(baseline.current));
  const undone = changeLamp(applied, { kind: "undo" });
  assert.equal(key(undone.current), key(baseline.current));
  assert.equal(JSON.parse(serializeLampProject(undone.current)).version, 1);
  const project = JSON.parse(serializeLampProject(applied.current));
  assert.equal(project.version, 2);
  assert.deepEqual(await readLampProject(new Blob([JSON.stringify(project)])), { kind: "ready", design: applied.current });
  project.version = 1;
  assert.deepEqual(await readLampProject(new Blob([JSON.stringify(project)])), { kind: "invalid" });
  project.version = 2; project.design.finish = "bilinmeyen";
  assert.deepEqual(await readLampProject(new Blob([JSON.stringify(project)])), { kind: "invalid" });
});

test("task composer and lamp panel production bindings keep the intent local and require review", () => {
  const app = source("../src/App.tsx");
  assert.match(app, /if \(blocked \|\| drawer \|\| composerMode !== "task" \|\| mainView !== "hud"\) return null/);
  assert.match(app, /const finish = parseLampFinishBrief\(text\);[\s\S]*?const plan = previewLampFinish\(activeLampFinishScope.current, finish\);[\s\S]*?setShownLampFinish\(plan\);[\s\S]*?setCommand\(""\);\s*return;/);
  assert.match(app, /<LampSurfaceReview plan=\{visibleLampFinish\} onApply=\{applyReviewedLampFinish\}/);
  assert.match(app, /if \(pendingLampFinish.current !== plan\) return;[\s\S]*?confirmLampFinish\(activeLampFinishScope.current, plan\);[\s\S]*?setLampHistory\(next\)/);
});

test("actual task form never changes the lamp until a visible review is accepted", () => {
  const app = source("../src/App.tsx");
  const ast = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set(["handleSubmit", "clearLampFinish", "applyReviewedLampFinish", "insertVoiceReview"]);
  const functions = [];
  function find(node) {
    if (ts.isFunctionDeclaration(node) && names.has(node.name?.text)) functions.push(node.getText(ast));
    ts.forEachChild(node, find);
  }
  find(ast);
  assert.equal(functions.length, 4);
  const { outputText } = ts.transpileModule(functions.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  const bind = new Function("astralDraftCanSubmit", "parseSceneFileRequest", "parseLampFinishBrief", "previewLampFinish", "confirmLampFinish", "appendReviewedText", `
    let composerMode = "task", chatDraft = "", command = "", voiceReview = null, blocked = false;
    let shown = null, status = "", lamp = null, target = "", kind = "";
    const pendingLampFinish = { current: null };
    let lampFinishScope = { kind: "empty" };
    const activeLampFinishScope = { current: lampFinishScope };
    const setShownLampFinish = value => { shown = value; }, setLocalSceneStatus = value => { status = value; };
    const setLampHistory = value => { lamp = value; }, setHologramTarget = value => { target = value; };
    const setHologramModelId = value => { kind = value; }, setToyRobotHistory = () => {};
    const replay = { stop() {} }, setVoiceTaskDraft = () => {}, voiceHudShortcut = () => null;
    const setCommand = value => { command = value; }, setComposerMode = value => { composerMode = value; };
    const setVoiceReview = value => { voiceReview = value; }, openComposer = () => {};
    // App's destination-aware writer opening is exercised with a real DOM
    // elsewhere; this harness retains the exact mode before submitting.
    const openComposerAtMode = mode => { setComposerMode(mode); openComposer(); };
    ${outputText}
    return {
      submit: (value = command) => { command = value; handleSubmit({ preventDefault() {} }); },
      review: (captured, corrected) => { voiceReview = captured; return insertVoiceReview("task", corrected); },
      apply: applyReviewedLampFinish,
      block: () => { lampFinishScope = null; activeLampFinishScope.current = null; },
      snapshot: () => ({ shown, lamp, target, kind, status }),
    };
  `);
  const flow = bind(astralDraftCanSubmit, parseSceneFileRequest, parseLampFinishBrief, previewLampFinish, confirmLampFinish, appendReviewedText);
  const utterance = stageVoiceReview(null, "Bir mat yüzeyli masa lambası oluştur.", "microphone");
  assert.equal(flow.review(utterance, "Bir mat yüzeyli masa lambası oluştur."), true);
  assert.equal(flow.snapshot().shown, null);
  flow.submit();
  const original = flow.snapshot().shown;
  assert.equal(original.intent.finish, "matte");
  assert.equal(flow.snapshot().target, "");
  flow.submit("Metalik bir masa lambası oluştur.");
  const newPlan = flow.snapshot().shown;
  flow.apply(original);
  assert.equal(flow.snapshot().target, "");
  flow.apply(newPlan);
  assert.equal(flow.snapshot().kind, "lamp-v1");
  assert.equal(flow.snapshot().lamp.current.finish, "metal");
  assert.equal(flow.snapshot().lamp.current.color, "beyaz");
  const stale = bind(astralDraftCanSubmit, parseSceneFileRequest, parseLampFinishBrief, previewLampFinish, confirmLampFinish, appendReviewedText);
  stale.submit("Mat bir masa lambası tasarla.");
  const abandoned = stale.snapshot().shown;
  stale.block();
  stale.apply(abandoned);
  assert.equal(stale.snapshot().target, "");
});
