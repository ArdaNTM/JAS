import { astralDraftCanSubmit } from "../src/components/astralDraftLimits.ts";
import { parseLampFinishBrief } from "../src/components/lampFinishBrief.ts";
import { parseSceneFileRequest } from "../src/spatial/sceneFileRequest.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import * as placement from "../src/components/officeDeskRevision.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";

test("actual Turkish controls present separate A/B preview and apply, close clears draft", () => {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/components/RoomDeskPlacement.tsx", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  let calls = 0, undo = 0, revision = { ...placement.ORIGINAL_DESK };
  const state = [];
  let hook = 0;
  const module = { exports: {} };
  const make = (type, props) => ({ type, props });
  new Function("require", "module", "exports", outputText)(name => ({
    "react/jsx-runtime": { jsx: make, jsxs: make },
    react: { useState: initial => {
      const slot = hook++;
      if (!(slot in state)) state[slot] = initial;
      return [state[slot], value => { state[slot] = value; }];
    } },
    "./officeDeskRevision": placement,
  })[name], module, module.exports);
  const render = initialProposal => { hook = 0; return module.exports.default({
    revision, initialProposal, onApply(review) { ++calls; revision = placement.applyDeskPlacement(revision, review); },
    onUndo(expected) { assert.equal(expected, revision); ++undo; revision = placement.undoDeskPlacement(revision); },
  }); };
  const locate = (node, label) => {
    if (node?.type === "button" && (Array.isArray(node.props.children) ? node.props.children.join("") : node.props.children) === label) return node.props;
    for (const child of [node?.props?.children].flat()) { const hit = locateChild(child); if (hit) return hit; }
    function locateChild(child) { return child && typeof child === "object" ? locate(child, label) : undefined; }
  };
  assert.equal(locate(render(), "Masa konumunu uygula"), undefined);
  locate(render(), "Pencerenin solu için planı önizle").onClick();
  assert.equal(calls, 0);
  assert.equal(revision.side, "right");
  render().props.onToggle({ currentTarget: { open: false } });
  assert.equal(locate(render(), "Masa konumunu uygula"), undefined);
  locate(render(), "Pencerenin solu için planı önizle").onClick();
  locate(render(), "Masa konumunu uygula").onClick();
  assert.equal(calls, 1);
  assert.equal(revision.side, "left");
  locate(render(), "Masa konumunu geri al").onClick();
  assert.equal(undo, 1);
  assert.equal(revision.side, "right");
  const corrected = placement.parseDeskPlacementIntent("AURA, çalışma masasını pencerenin soluna taşır mısın?");
  const old = placement.reviewDeskPlacement(revision, corrected);
  state.length = 0;
  const fromCommand = render(old);
  assert.equal(fromCommand.props.open, true);
  assert.equal(calls, 1, "opening a command proposal cannot apply it");
  assert.ok(locate(fromCommand, "Masa konumunu uygula"));
  assert.equal(revision.side, "right");
  revision = { ...placement.ORIGINAL_DESK }; // same visible arrangement, a new exact opening
  assert.equal(locate(render(), "Masa konumunu uygula"), undefined);
  assert.equal(placement.applyDeskPlacement(revision, old), revision);
});

test("production viewport offers placement only for the existing office variant", async () => {
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const saved = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: View } = await vite.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const render = (target, active = true) => renderToStaticMarkup(createElement(View, { modelId: "room-v1", target, active }));
    assert.match(render("Modern çalışma odası"), /Çalışma masasını taşı/);
    assert.doesNotMatch(render("Modern çalışma odası"), /Masa konumunu uygula/);
    assert.doesNotMatch(render("Modern çalışma odası", false), /Çalışma masasını taşı/);
    assert.doesNotMatch(render("Küçük modern oturma odası"), /Çalışma masasını taşı/);
    assert.match(render("Modern çalışma odası"), /Masayı pencerenin soluna al/);
  } finally { if (saved === undefined) delete globalThis.window; else globalThis.window = saved; await vite.close(); }
});

test("production task submission and corrected-speech insertion hand the same local desk command to the viewport only after submit", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const ast = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set(["handleSubmit", "insertVoiceReview"]);
  const sources = [];
  function find(node) {
    if (ts.isFunctionDeclaration(node) && names.has(node.name?.text)) sources.push(node.getText(ast));
    ts.forEachChild(node, find);
  }
  find(ast);
  assert.equal(sources.length, 2);
  const { outputText } = ts.transpileModule(sources.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  const calls = [];
  let status = "";
  const bind = new Function("astralDraftCanSubmit", "parseSceneFileRequest", "parseLampFinishBrief", "parseDeskPlacementIntent", "appendReviewedText", "calls", "setLocalSceneStatus", `
    let composerMode = "task", command = "", chatDraft = "", voiceReview = null, blocked = false;
    let mainView = "hud", hologramModelId = "room-v1", hologramTarget = "Modern çalışma odası";
    const openComposer = () => {};
    const hologramControls = { current: { previewDesk(side, target) {
      calls.push({ side, target });
      return target === "Modern çalışma odası" ? "ready" : "wrong-scene";
    } } };
    const clearLampFinish = () => {};
    const replay = { stop() {} }, setVoiceTaskDraft = () => {}, voiceHudShortcut = () => null;
    const setCommand = value => { command = value; }, setComposerMode = value => { composerMode = value; };
    const setVoiceReview = value => { voiceReview = value; }, clearArmQuestion = () => {};
    // App's destination-aware writer opening is exercised with a real DOM
    // elsewhere; this harness retains the exact mode before submitting.
    const openComposerAtMode = mode => { setComposerMode(mode); openComposer(); };
    ${outputText}
    return {
      submit: input => { if (input !== undefined) command = input; handleSubmit({ preventDefault() {} }); },
      review: (captured, corrected) => { voiceReview = captured; return insertVoiceReview("task", corrected); },
      scope: value => { ({ mainView = "hud", hologramModelId = "room-v1", hologramTarget = "Modern çalışma odası", blocked = false } = value); },
    };
  `);
  const flow = bind(astralDraftCanSubmit, parseSceneFileRequest, parseLampFinishBrief, placement.parseDeskPlacementIntent, appendReviewedText, calls, value => { status = value; });
  flow.submit("Masayı pencerenin soluna al.");
  assert.deepEqual(calls, [{ side: "left", target: "Modern çalışma odası" }]);
  assert.match(status, /uygulamadan önce/);
  const speech = stageVoiceReview(null, "Masayı pencerenin altına al.", "microphone");
  assert.equal(flow.review(speech, "Masayı pencerenin soluna al."), true);
  assert.equal(calls.length, 1, "review insertion does not even preview until submitted");
  flow.submit();
  assert.deepEqual(calls[0], calls[1]);
  flow.scope({ hologramModelId: "house-v1" });
  flow.submit("Masayı pencerenin sağına koy.");
  assert.equal(calls.length, 2);
  assert.match(status, /önce 3B çalışma odası/);
  flow.scope({ mainView: "status" });
  flow.submit("Masayı pencerenin sağına koy.");
  assert.equal(calls.length, 2);
  flow.scope({ blocked: true });
  flow.submit("Masayı pencerenin sağına koy.");
  assert.equal(calls.length, 2);
  flow.scope({ hologramTarget: "Küçük modern oturma odası" });
  flow.submit("Masayı pencerenin sağına koy.");
  assert.equal(calls.length, 3);
  assert.match(status, /önce 3B çalışma odası/);
  for (const invalid of ["Masayı pencerenin altına al.", "Masa lambasını pencerenin soluna al.", "Masayı pencerenin soluna al.\nSonra uygula.", "Masayı pencerenin soluna al ve gönder."]) {
    assert.equal(placement.parseDeskPlacementIntent(invalid), null);
  }
});
