import { astralDraftCanSubmit } from "../src/components/astralDraftLimits.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as plan from "../src/voice/speechReplaySegments.ts";
import * as pipeline from "../src/voice/replayPipeline.ts";
import * as preparation from "../src/voice/replayAudioPreparation.ts";
import * as deadline from "../src/voice/replaySynthesisDeadline.ts";

const raw = ["Önceki gizli not bu bölümde.", "İkinci bölümün yerel ölçüsü.", "Üçüncü bölümün küçük rafı.", "Son bölüm Türkçe."]
  .map(line => (line + " ").repeat(12).trim()).join("\n\n");
const all = plan.speechReplaySegments(raw);
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

function load(path, imports, bindings = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = { exports: {} };
  new Function("require", "module", "exports", ...Object.keys(bindings), outputText)
    (name => { assert.ok(Object.hasOwn(imports, name), name); return imports[name]; },
      result, result.exports, ...Object.values(bindings));
  return result.exports;
}
function fixture({ holdFirst = false, holdAhead = false } = {}) {
  const values = [], requested = [], spoken = [];
  let i;
  const react = {
    useCallback: fn => fn,
    useEffect() {}, // Tests intentionally exercise stale handlers before effects clean up.
    useState(initial) { const j = i++; if (!(j in values)) values[j] = initial; return [values[j], next => { values[j] = next; }]; },
    useRef(initial) { const j = i++; return values[j] ??= { current: initial }; },
  };
  let fail = all[2];
  let releaseFirst, resolveAhead, aheadSignal, firstHeld = false;
  const firstOutput = new Promise(resolve => { releaseFirst = resolve; });
  const aheadOutput = new Promise(resolve => { resolveAhead = resolve; });
  const hook = load("../src/voice/useSpeechReplay.ts", {
    react, "./speechReplaySegments": plan, "./replayPipeline": pipeline,
    "./replayAudioPreparation": preparation, "./replaySynthesisDeadline": deadline,
    "../api/client": { async synthesizeLocalSpeech(text, signal) {
      signal.throwIfAborted();
      requested.push(text);
      if (text === fail) throw new Error("Synthetic provider failure");
      if (holdAhead && text === all[1] && !aheadSignal) {
        aheadSignal = signal;
        await aheadOutput;
      }
      return { mime_type: "audio/wav", audio_base64: btoa(String.fromCharCode(all.indexOf(text))) };
    } },
    "./orderedAudioPlayback": {
      BrowserAudioInterrupted: class extends Error {},
      ReplayAudioEndDeadline: class extends Error {},
      OrderedAudioPlayback: class {
        async prepare() {}
        async close() {}
        async enqueue(audio, scheduled) {
          scheduled();
          spoken.push(all[new Uint8Array(await audio.arrayBuffer())[0]]);
          if (holdFirst && !firstHeld) { firstHeld = true; await firstOutput; }
        }
      },
    },
  }).useSpeechReplay;
  const jsx = (type, props) => ({ type, props });
  const panel = load("../src/components/SpeechReplayRetryOptions.tsx", { "react/jsx-runtime": { jsx, jsxs: jsx } }).default;
  const reply = {};
  return { render(allowed = true, source = reply) { i = 0; return hook(allowed, source); },
    panel, requested, spoken, releaseFirst, resolveAhead, aheadSignal: () => aheadSignal,
    clearFailure() { fail = null; } };
}
function find(tree, text) {
  return tree.props.children.flat(Infinity).find(node => node?.props?.children === text);
}

test("actual replay can retry only the failed chapter, then explicitly continue the unplayed suffix", async () => {
  assert.equal(all.length, 4);
  const f = fixture();
  f.render().play(raw, 1, 1, "remaining");
  await nextTurn();
  let replay = f.render();
  assert.equal(replay.state, "error");
  assert.deepEqual(replay.retryPreview, { number: 3, text: all[2], paused: false, hasFollowing: true });
  assert.deepEqual(f.requested, [all[1], all[2]]);
  assert.deepEqual(f.spoken, [all[1]]);
  const panel = view => f.panel({ preview: view.retryPreview, continuing: view.retryContinues, disabled: false,
    onRetry: () => view.retry(1), onRetryOne: () => view.retry(1, true), onDiscard: view.stop });
  const failed = panel(replay);
  assert.equal(failed.props.children[1].props.children, all[2]);
  f.clearFailure();
  find(failed, "Yalnız bu bölümü yeniden dene").props.onClick();
  await nextTurn();
  replay = f.render();
  assert.equal(replay.state, "idle");
  assert.match(replay.message, /Bölüm 3 tamamlandı. Sonraki bölümler bekliyor/);
  assert.deepEqual(replay.retryPreview, { number: 4, text: all[3], paused: true, hasFollowing: false });
  assert.deepEqual(f.requested, [all[1], all[2], all[2]], "following answer content must not be sent for synthesis");
  assert.deepEqual(f.spoken, [all[1], all[2]]);
  assert.equal(find(panel(replay), "Yalnız bu bölümü yeniden dene"), undefined);
  find(panel(replay), "Sonraki bölümden devam et").props.onClick();
  await nextTurn();
  assert.deepEqual(f.requested, [all[1], all[2], all[2], all[3]]);
  assert.deepEqual(f.spoken, [all[1], all[2], all[3]]);
  assert.equal(f.render().retryPreview, null);
});

test("one-section scope never widens; old retry handlers cannot speak after mute or a new answer", async () => {
  for (const replaceReply of [false, true]) {
    const f = fixture();
    f.render().play(raw, 1, 2, "one");
    await nextTurn();
    const stale = f.render();
    assert.deepEqual(stale.retryPreview, { number: 3, text: all[2], paused: false, hasFollowing: false });
    f.clearFailure();
    stale.retry(1, true);
    await nextTurn();
    assert.deepEqual(f.requested, [all[2]], "one-at-a-time option never changes an already single plan");
    const now = replaceReply ? f.render(true, {}) : f.render(false);
    assert.equal(now.retryPreview, null);
    stale.retry(1);
    await nextTurn();
    assert.deepEqual(f.requested, [all[2]]);
    assert.deepEqual(f.spoken, []);
  }
});

test("changing the reply during browser preparation cancels the exact old start before synthesis", async () => {
  const f = fixture();
  f.render().play(raw, 1, 0, "remaining");
  const next = {};
  assert.equal(f.render(true, next).state, "preparing");
  await nextTurn();
  assert.deepEqual(f.requested, []);
  assert.equal(f.render(true, next).state, "idle");
  assert.equal(f.render(true, next).retryPreview, null);
});

test("an explicit chapter pause preserves the next chapter without scheduling late prepared audio", async () => {
  const f = fixture({ holdFirst: true, holdAhead: true });
  f.clearFailure();
  f.render().play(raw, 1, 0, "remaining");
  await nextTurn();
  const current = f.render();
  assert.equal(current.pauseAvailable, true);
  assert.deepEqual(f.spoken, [all[0]]);
  assert.deepEqual(f.requested, all.slice(0, 2));
  current.pauseAfterChapter();
  assert.equal(f.render().pausePending, true);
  assert.match(f.render().message, /Bu bölüm bitince seslendirme duraklatılacak/);
  assert.equal(f.aheadSignal().aborted, false, "let current audio finish first");
  f.releaseFirst();
  await nextTurn();
  assert.equal(f.aheadSignal().aborted, true);
  assert.equal(f.render().pauseAvailable, false);
  assert.deepEqual(f.render().retryPreview, { number: 2, text: all[1], paused: true, hasFollowing: true });
  f.resolveAhead();
  await nextTurn();
  assert.deepEqual(f.spoken, [all[0]], "uncooperative late synthesis cannot schedule audio while parked");
  f.render().retry(1);
  current.pauseAfterChapter(); // The first chapter handler cannot pause a new session.
  await nextTurn();
  assert.deepEqual(f.requested, [all[0], all[1], ...all.slice(1)]);
  assert.deepEqual(f.spoken, all, "completed first chapter is never replayed");
  assert.equal(f.render().retryPreview, null);
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /disabled=\{replay.pausePending\} onClick=\{replay.pauseAfterChapter\}>Bölüm bitince duraklat/);
});

test("immediate stop still clears a pending chapter pause and its continuation", async () => {
  const f = fixture({ holdFirst: true, holdAhead: true });
  f.render().play(raw, 1);
  await nextTurn();
  f.render().pauseAfterChapter();
  assert.equal(f.render().pausePending, true);
  f.render().stop();
  f.releaseFirst(); f.resolveAhead();
  await nextTurn();
  assert.equal(f.aheadSignal().aborted, true);
  assert.equal(f.render().retryPreview, null);
  assert.equal(f.render().pauseAvailable, false);
  assert.deepEqual(f.spoken, [all[0]]);
});

test("the 3B task submit stops a previous reply before applying a Turkish lamp edit and saving the current GLB", async () => {
  const { changeLamp, lampSceneKey, lampRenderStyle, parseLampDesign } = await import("../src/components/lampDesign.ts");
  const { makeCreativeScene } = await import("../src/components/creativeScenes.ts");
  const { exportCreativeGlb } = await import("../src/components/creativeGlb.ts");
  const { createSceneExportGate, prepareSceneExport } = await import("../src/spatial/sceneExportGate.ts");
  const { reviewCreativeGlb } = await import("../src/components/reviewedCreativeGlb.ts");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { parseLampFinishBrief } = await import("../src/components/lampFinishBrief.ts");
  const f = fixture({ holdFirst: true, holdAhead: true });
  const denied = () => assert.fail("This is an isolated local task, no device or gateway calls");
  const oldReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    f.clearFailure();
    f.render().play(raw, 1, 0, "remaining");
    await nextTurn();
    assert.deepEqual(f.spoken, [all[0]]);
    assert.ok(f.aheadSignal() && !f.aheadSignal().aborted);
    const activeReplay = f.render();
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const ast = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let submit;
    function walk(node) {
      if (ts.isFunctionDeclaration(node) && node.name?.text === "handleSubmit") submit = node.getText(ast);
      ts.forEachChild(node, walk);
    }
    walk(ast);
    assert.ok(submit);
    const { outputText } = ts.transpileModule(submit, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
    const create = new Function("astralDraftCanSubmit", "replay", "parseLampDesign", "changeLamp", "parseLampFinishBrief", "deny", `
      const command = "Rengini yeşil yap", composerMode = "task", mainView = "hud",
        hologramModelId = "lamp-v1", hologramTarget = "Masa lambası", blocked = false;
      const parseSceneFileRequest = () => null;
      const voiceHudShortcut = () => null, parseDeskPlacementIntent = () => null, parseToyArmChoice = () => null,
        isAsteroidPreviewRequest = () => false, parseLocalPanelIntent = () => null, parseDecorativeReliefBrief = () => null,
        parseToyArmPitch = () => null, inspectToyArmBrief = () => null, parseToyRobotDesign = () => null;
      const sendConversation = deny, execute = deny, navigator = { mediaDevices: { getUserMedia: deny } };
      const clearLampFinish = () => {}, setVoiceTaskDraft = () => {}, clearArmQuestion = () => {}, setToyRobotHistory = () => {},
        setHologramModelId = () => {}, setHologramTarget = () => {}, setMainView = () => {}, setLocalSceneStatus = () => {}, setCommand = () => {};
      let lampHistory = changeLamp(null, parseLampDesign("Mavi masa lambası tasarla"));
      const setLampHistory = value => { lampHistory = value; };
      ${outputText}
      handleSubmit({ preventDefault() {} });
      return lampHistory.current;
    `);
    const changed = create(astralDraftCanSubmit, activeReplay, parseLampDesign, changeLamp, parseLampFinishBrief, denied);
    assert.equal(changed.color, "yeşil");
    assert.equal(f.aheadSignal().aborted, true);
    f.releaseFirst(); f.resolveAhead();
    await nextTurn();
    assert.deepEqual(f.spoken, [all[0]]);
    assert.equal(f.render().retryPreview, null);
    assert.match(app, /disabled=\{replay\.active \|\| !canReplay \|\| announcements\.playing\}/);

    const state = { modelId: "lamp-v1", design: changed };
    const sceneKey = lampSceneKey(state);
    const gate = createSceneExportGate();
    gate.select(sceneKey);
    const ticket = gate.begin(sceneKey);
    let bytes, review;
    await prepareSceneExport(gate, ticket, async () => async () => ({
      data: await exportCreativeGlb(makeCreativeScene("lamp-v1", "Masa lambası", undefined, undefined, state)),
      mime: "model/gltf-binary",
    }), async () => reviewCreativeGlb, (result, geometry) => {
      bytes = result.data;
      review = geometry;
    }, denied);
    assert.ok(review.path.length);
    assert.equal(gate.take(ticket), true);
    const { scene } = await new GLTFLoader().parseAsync(bytes, "");
    const shade = scene.getObjectByName("Abajur").children.find(mesh => mesh.isMesh);
    assert.equal(lampRenderStyle("", state).color, 0x43866b);
    assert.equal(shade.material.color.getHexString(), "43866b");
  } finally {
    f.releaseFirst(); f.resolveAhead();
    if (oldReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = oldReader;
  }
});

test("reviewed Turkish toy edit aborts old speech and old GLB preview; only the edited assembly can be saved", async () => {
  const { sceneFileSubmitFixture } = await import("../benchmarks/unsupported-scene-file-evidence.mjs");
  const { stageVoiceReview } = await import("../src/voice/reviewTranscript.ts");
  const { changeToyRobot, toyRobotSceneKey } = await import("../src/components/toyRobotDesign.ts");
  const { makeCreativeScene } = await import("../src/components/creativeScenes.ts");
  const { exportCreativeGlb } = await import("../src/components/creativeGlb.ts");
  const { createSceneExportGate, prepareSceneExport } = await import("../src/spatial/sceneExportGate.ts");
  const { reviewCreativeGlb } = await import("../src/components/reviewedCreativeGlb.ts");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const voice = fixture({ holdFirst: true, holdAhead: true });
  const denied = () => assert.fail("This is an isolated local task, no device or gateway calls");
  const oldReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    voice.clearFailure();
    voice.render().play(raw, 1, 0, "remaining");
    await nextTurn();
    assert.deepEqual(voice.spoken, [all[0]]);
    const before = changeToyRobot(null, { kind: "new", color: "mavi" });
    const sceneState = history => ({ modelId: "toy-robot-v1", design: history.current });
    const key = history => toyRobotSceneKey(sceneState(history));
    const encode = history => exportCreativeGlb(makeCreativeScene("toy-robot-v1", "", sceneState(history)));
    const baselineBytes = await encode(before);
    const gate = createSceneExportGate();
    gate.select(key(before));
    const previousTicket = gate.begin(key(before));
    let releaseBytes, oldPresented = 0, newPresented = 0;
    const queuedOldBytes = new Promise(resolve => { releaseBytes = resolve; });
    const old = prepareSceneExport(gate, previousTicket,
      async () => async () => ({ data: await queuedOldBytes, mime: "model/gltf-binary" }),
      async () => reviewCreativeGlb, () => { oldPresented++; }, denied);
    await nextTurn();

    const flow = sceneFileSubmitFixture(before, () => voice.render().stop());
    assert.equal(flow.review(stageVoiceReview(null, "Sol kolu yüzde yirmi uzak", "microphone"), "Sol kolu yüzde yirmi uzat."), true);
    assert.equal(flow.robot().history, before);
    assert.equal(voice.aheadSignal().aborted, false, "review alone does not interrupt or edit");
    flow.submit();
    const after = flow.robot().history;
    assert.notEqual(after, before);
    assert.match(flow.read().status, /Sol kol uzunluğu güncellendi.*%120/u);
    assert.deepEqual(flow.read().forwarded, []);
    assert.equal(voice.aheadSignal().aborted, true);
    gate.select(key(after));
    releaseBytes(baselineBytes);
    await old;
    assert.equal(oldPresented, 0);
    assert.equal(gate.take(previousTicket), false);
    voice.releaseFirst();
    voice.resolveAhead();
    await nextTurn();
    assert.deepEqual(voice.spoken, [all[0]]);

    const latestTicket = gate.begin(key(after));
    let bytes;
    await prepareSceneExport(gate, latestTicket,
      async () => async () => ({ data: await encode(after), mime: "model/gltf-binary" }),
      async () => reviewCreativeGlb, (result, review) => {
        newPresented++;
        assert.ok(review.path.length);
        bytes = result.data;
      }, denied);
    assert.equal(newPresented, 1);
    assert.equal(gate.take(latestTicket), true);
    assert.equal(gate.take(latestTicket), false);
    const { scene } = await new GLTFLoader().parseAsync(bytes, "");
    const scales = new Map();
    scene.traverse(node => { if (node.userData.partId) scales.set(node.userData.partId, node.scale.y); });
    assert.equal(scales.get("toy.arm.left"), 1.2);
    assert.equal(scales.get("toy.arm.right"), 1);
  } finally {
    voice.releaseFirst();
    voice.resolveAhead();
    if (oldReader === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = oldReader;
  }
});
