import * as stackedFile from "../src/spatial/stackedShelfFile.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as brief from "../src/spatial/stackedShelfBrief.ts";
import * as voice from "../src/voice/reviewTranscript.ts";
import * as plan from "../src/spatial/stackedShelfPlan.ts";
import * as history from "../src/spatial/geometryRevisionHistory.ts";
import * as exporter from "../src/components/creativeGlb.ts";
import { createSceneInputOwnership, createSceneHandInputFence } from "../src/spatial/sceneInputOwnership.ts";
import { createOfflineSceneHandSession } from "../src/spatial/offlineSceneHandSession.ts";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";
import { Box3, Vector3 } from "three";

test("bounded Turkish shelf compiler requires each width, handles exact cm and never assumes missing widths", () => {
  const cue = plan.STACKED_SHELF_SAMPLE;
  assert.equal(plan.parseStackedShelfBrief(cue.replace("30, 45", "30")).kind, "count");
  assert.equal(plan.parseStackedShelfBrief(cue.replace("30", "151")).kind, "bounds");
  assert.equal(plan.parseStackedShelfBrief(cue.replace("30", "30,11")).kind, "bounds");
  assert.equal(plan.parseStackedShelfBrief(cue + " Sonra gönder.").kind, "syntax");
  const parsed = plan.parseStackedShelfBrief(cue.replace("30,", "30,5,"));
  assert.equal(parsed.kind, "ready");
  assert.deepEqual(parsed.draft.levels.map(part => part.width), [305, 450, 600]);
  assert.equal(plan.parseStackedShelfBrief("İki katlı duvar rafı oluştur; 300 ve 450 mm genişlikleri ayrı adlandır.").kind, "ready");
});

function mount(component = "LocalStackedShelf") {
  const src = readFileSync(new URL("../src/components/" + component + ".tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const state = [], refs = [], mod = { exports: {} };
  let s, r, visible;
  const jsx = (type, props) => {
    if (type === "textarea" && props.ref) props.ref.current = { value: props.value, isConnected: true };
    return typeof type === "function" ? type(props) : ({ type, props });
  };
  const nothing = { default: () => null };
  new Function("require", "module", "exports", outputText)(id => ({
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useContext: () => visible, useLayoutEffect(fn) { fn(); },
      useRef(initial) { const i = r++; if (!(i in refs)) refs[i] = { current: initial }; return refs[i]; },
      useState(initial) { const i = s++; if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
        return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }]; },
    },
    "./VoiceSelectionHandoff": nothing, "./ReviewedVoiceEdits": nothing, "./TranscriptTaskReview": nothing,
    "../voice/reviewedWordEdits": {}, "../spatial/deskShelfCommand": {}, "../spatial/primitiveVoicePlan": {},
    "../spatial/stackedShelfBrief": brief, "../spatial/stackedShelfFile": stackedFile, "../voice/reviewTranscript": voice,
    "./drawerImageVisibility": { DrawerImageVisibility: {} }, "./creativeGlb": exporter,
    "../spatial/stackedShelfPlan": plan, "../spatial/geometryRevisionHistory": history,
  }[id]), mod, mod.exports);
  return (open = true, props = {}) => {
    s = r = 0; visible = open;
    const rendered = mod.exports.default(props);
    if (!refs[0].current) refs[0].current = { open: true, isConnected: true };
    return rendered;
  };
}

function find(node, predicate) {
  if (Array.isArray(node)) {
    for (const child of node) { const match = find(child, predicate); if (match) return match; }
  } else if (node?.props) {
    if (predicate(node)) return node;
    return find(node.props.children, predicate);
  }
  return null;
}
const button = (tree, title) => find(tree, node => node.type === "button" && node.props.children === title);

test("actual lazy Studio panel reviews before applying and invalidates stale operations on edit or close", () => {
  const studio = readFileSync(new URL("../src/components/LocalImageStudio.tsx", import.meta.url), "utf8");
  assert.match(studio, /<LocalStackedShelf blocked=\{plan.blocked\} voiceDraft=\{stackedShelfVoice\}/);
  const render = mount();
  const click = title => button(render(), title).props.onClick();
  const input = value => find(render(), node => node.type === "input").props.onChange({ currentTarget: { value } });
  const section = name => find(render(), node => node.props["aria-label"] === name);
  input(plan.STACKED_SHELF_SAMPLE.replace("30, 45", "30"));
  click("Raf taslağını önizle");
  assert.equal(section("Uygulanmamış raf taslağı"), null);
  click("Örnek komutu doldur");
  click("Raf taslağını önizle");
  assert.ok(section("Uygulanmamış raf taslağı"));
  assert.equal(section("Uygulanan raf taslağı"), null);
  const stale = button(render(), "Raf taslağını uygula").props.onClick;
  input(plan.STACKED_SHELF_SAMPLE.replace("45", "47"));
  stale();
  assert.equal(section("Uygulanan raf taslağı"), null);
  click("Raf taslağını önizle");
  const hidden = button(render(), "Raf taslağını uygula").props.onClick;
  render(false); hidden();
  assert.equal(section("Uygulanan raf taslağı"), null);
  click("Örnek komutu doldur");
  click("Raf taslağını önizle");
  const applied = button(render(), "Raf taslağını uygula").props.onClick;
  applied(); applied();
  assert.ok(section("Uygulanan raf taslağı"));
  input(plan.STACKED_SHELF_SAMPLE.replace("45", "47"));
  click("Raf taslağını önizle"); click("Raf taslağını uygula");
  click("Raf değişikliğini geri al");
  const rect = find(section("Uygulanan raf taslağı"), node => node.type === "rect" && node.props.width === 450);
  assert.ok(rect);
});

test("correcting actual voice review opens only a scoped lazy shelf preview; manual input and hidden lifetime win", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const drawer = readFileSync(new URL("../src/components/SystemDrawer.tsx", import.meta.url), "utf8");
  assert.match(app, /stackedVoiceSource.current !== source/);
  assert.match(app, /setStackedShelfVoice\(parsed.draft\); setVoiceReview\(null\); showDrawer\("image"\)/);
  assert.match(app, /onLeaveImage=\{dropStackedShelfVoice\}/);
  assert.match(drawer, /section === "image" && id !== "image"\) onLeaveImage/);
  const review = mount("VoiceTranscriptReview"), studio = mount();
  const fail = () => assert.fail("not an explicit shelf handoff");
  const pending = voice.stageVoiceReview(null, "Üç katlı duvar rafı oluştur; otuz, kırk beş ve altmış metre genişlikleri ayrı adlandır.", "microphone");
  let proposed = null, handoffs = 0, consumed = 0;
  const props = { pending, blocked: false, onChat: fail, onTask: fail, onDiscard: fail, onShortcut: fail,
    chatDraft: "", taskDraft: "", onStackedShelfPreview(source, corrected) {
      assert.equal(source, pending);
      handoffs++;
      const parsed = brief.parseStackedShelfBrief(corrected);
      assert.equal(parsed.kind, "ready");
      proposed = parsed.draft;
    },
  };
  const take = "Katlı raf ses taslağını önizle";
  const renderReview = () => review(true, props);
  assert.equal(button(renderReview(), take), null);
  const change = text => find(renderReview(), node => node.type === "textarea").props.onChange({ currentTarget: { value: text } });
  change(pending.text.replace("altmış metre", "altmış santimetre"));
  const oldTake = button(renderReview(), take).props.onClick;
  change(pending.text);
  renderReview(); oldTake();
  assert.equal(handoffs, 0);
  change(pending.text.replace("altmış metre", "altmış santimetre"));
  button(renderReview(), take).props.onClick();
  assert.equal(handoffs, 1);
  const onVoiceDraftUsed = draft => { assert.equal(draft, proposed); consumed++; };
  const section = (tree, name) => find(tree, node => node.props["aria-label"] === name);
  studio();
  studio(false, { voiceDraft: proposed, onVoiceDraftUsed });
  assert.equal(consumed, 0);
  studio(true, { voiceDraft: proposed, onVoiceDraftUsed });
  studio(true, { voiceDraft: proposed, onVoiceDraftUsed });
  assert.equal(consumed, 1);
  const staged = studio();
  assert.ok(section(staged, "Uygulanmamış raf taslağı"));
  assert.equal(section(staged, "Uygulanan raf taslağı"), null);
  const confirm = button(staged, "Raf taslağını uygula").props.onClick;
  confirm(); confirm();
  assert.ok(section(studio(), "Uygulanan raf taslağı"));
  const manual = brief.STACKED_SHELF_SAMPLE.replace("45", "47");
  find(studio(), node => node.type === "input").props.onChange({ currentTarget: { value: manual } });
  studio(true, { voiceDraft: proposed, onVoiceDraftUsed });
  assert.equal(consumed, 2);
  assert.equal(find(studio(), node => node.type === "input").props.value, manual);
  assert.equal(section(studio(), "Uygulanmamış raf taslağı"), null);
});

test("joint workflow protects the old scene while reviewed speech becomes an explicit shelf GLB", async () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const sceneSource = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(app, /active=\{true\} handInputSuspended=\{drawer\}/);
  assert.match(sceneSource, /if \(!input.setHandSuspended\(suspended\)\) return;\s*clearHandMotion\(\);\s*paintHandCursor\(null\)/);
  assert.match(sceneSource, /handMayMove = \(\) => !disposed && active && !document.hidden && input.acceptsHand\(\)/);
  let t = 0, angle = 0, draws, resolveFrame, held = false, x = .5, dropped = 0, closed = 0;
  const ownership = createSceneInputOwnership();
  const motion = createSceneGestureMotion(change => { if (!change.selection) angle += change.yaw; });
  const scene = createAstralFrameScheduler({
    request: draw => { draws = draw; return 1; }, cancel: () => { draws = null; },
    hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const grab = createLiveSceneGrab(change => {
    if (ownership.acceptsHand() && motion.observe(change, t)) scene.invalidate();
  }, cursor => { if (!cursor?.grabbed) motion.reset(); });
  const fence = createSceneHandInputFence(() => ownership.handEpoch(), grab.reset);
  const detector = createOfflineSceneHandSession({ allowed: () => true, cadence: "adaptive-local", clock: () => t,
    async detect() {
      const points = Array.from({ length: 21 }, () => [.5, .5]);
      points[4] = [x - .015, .5]; points[8] = [x + .015, .5];
      const data = { schema: "aura.offline-hand-observations.v1", hands: [{ confidence: .92, points }] };
      if (held) return new Promise(resolve => { resolveFrame = () => resolve(data); });
      t += 8;
      return data;
    },
    publish(hands, reason) {
      if (!fence.mayDeliver()) return;
      if (reason === "sample") grab.consume(hands);
      else grab.reset();
    },
    onSlowFrame() { dropped++; },
  });
  const capture = (sampled, nextX, preparation = 12) => {
    t = sampled + preparation; x = nextX;
    const epoch = fence.sync();
    if (!epoch) return null;
    fence.recordCapture(epoch);
    return detector.submit({ close() { closed++; } }, sampled, sampled);
  };
  const drawAt = now => { const draw = draws; draws = null; draw?.(now); };
  assert.equal(detector.start(), true);
  for (const start of [0, 60, 120]) assert.equal(await capture(start, .5), true);
  assert.equal(await capture(180, .54), true);
  drawAt(216);
  const stoppedPose = angle;
  assert.ok(stoppedPose > 0);
  held = true;
  const pendingFrame = capture(240, .82, 126);
  assert.equal(typeof resolveFrame, "function");

  const review = mount("VoiceTranscriptReview"), studio = mount();
  const pending = voice.stageVoiceReview(null, "Üç katlı duvar rafı oluştur; otuz, kırk beş ve altmış metre genişlikleri ayrı adlandır.", "microphone");
  const take = "Katlı raf ses taslağını önizle";
  let staged = null, downloaded = null;
  const leaveScene = () => {
    assert.equal(ownership.setHandSuspended(true), true);
    motion.reset();
  };
  const expectNoSend = () => assert.fail("transcript cannot dispatch");
  const props = { pending, blocked: false, chatDraft: "", taskDraft: "", onChat: expectNoSend, onTask: expectNoSend,
    onDiscard: expectNoSend, onShortcut: expectNoSend, onStackedShelfPreview(source, corrected) {
      assert.equal(source, pending);
      const parsed = brief.parseStackedShelfBrief(corrected);
      assert.equal(parsed.kind, "ready");
      staged = parsed.draft;
      leaveScene();
    },
  };
  const readVoice = () => review(true, props);
  assert.equal(button(readVoice(), take), null);
  find(readVoice(), node => node.type === "textarea").props.onChange({
    currentTarget: { value: pending.text.replace("altmış metre", "altmış santimetre") },
  });
  button(readVoice(), take).props.onClick();
  assert.ok(staged);
  const shelfProps = { voiceDraft: staged, onVoiceDraftUsed: draft => { assert.equal(draft, staged); } };
  studio(); studio(true, shelfProps);
  assert.equal(button(studio(), "Uygulanan rafı GLB olarak indir"), null);
  t = 491; resolveFrame();
  assert.equal(await pendingFrame, false);
  assert.equal(dropped, 1);
  assert.equal(capture(510, .85), null);
  drawAt(540);
  assert.equal(angle, stoppedPose);

  const old = { window: globalThis.window, document: globalThis.document, FileReader: globalThis.FileReader };
  globalThis.window = { setTimeout: () => 1 };
  globalThis.document = { createElement: () => ({ click() { downloaded = this.href; } }) };
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    button(studio(), "Raf taslağını uygula").props.onClick();
    button(studio(), "Uygulanan rafı GLB olarak indir").props.onClick();
    for (let attempt = 0; !downloaded && attempt < 30; attempt++) await new Promise(resolve => setImmediate(resolve));
    assert.match(downloaded, /^blob:/);
    const saved = await (await fetch(downloaded)).arrayBuffer();
    const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const { scene: readBack } = await new GLTFLoader().parseAsync(saved, "");
    const dimensions = [];
    readBack.traverse(node => {
      if (!node.isMesh) return;
      const width = new Box3().setFromObject(node, true).getSize(new Vector3()).x;
      dimensions.push([node.userData.stackedShelfPartId, Math.round(width * 1000)]);
    });
    assert.deepEqual(dimensions, [["raf-kat-1", 300], ["raf-kat-2", 450], ["raf-kat-3", 600]]);
    assert.equal(angle, stoppedPose);
  } finally {
    if (downloaded) URL.revokeObjectURL(downloaded);
    for (const key of ["window", "document", "FileReader"]) {
      if (old[key] === undefined) delete globalThis[key]; else globalThis[key] = old[key];
    }
  }
  studio(false);
  assert.equal(ownership.setHandSuspended(false), true);
  held = false;
  for (const start of [600, 660, 720]) assert.equal(await capture(start, .8), true);
  assert.equal(angle, stoppedPose);
  assert.equal(await capture(780, .84), true);
  drawAt(816);
  assert.ok(angle > stoppedPose);
  assert.equal(closed, 9);
  detector.stop();
});

test("one explicit local raf project roundtrip restores editable dimensions; late files do not change another view", async () => {
  const panel = mount();
  const click = title => button(panel(), title).props.onClick();
  panel();
  click("Örnek komutu doldur");
  click("Raf taslağını önizle");
  assert.equal(button(panel(), "Düzenlenebilir raf projesini kaydet"), null);
  click("Raf taslağını uygula");
  let link;
  const oldDoc = globalThis.document, oldWindow = globalThis.window;
  globalThis.document = { createElement: () => ({ click() { link = { href: this.href, name: this.download }; } }) };
  globalThis.window = { setTimeout: () => 1 };
  let saved;
  try {
    click("Düzenlenebilir raf projesini kaydet");
    assert.equal(link.name, "aura-katli-duvar-rafi.json");
    saved = await (await fetch(link.href)).blob();
    assert.deepEqual(JSON.parse(await saved.text()), {
      format: "aura-katli-duvar-rafi", version: 1, unit: "mm", widths: [300, 450, 600],
    });
  } finally {
    if (link) URL.revokeObjectURL(link.href);
    if (oldDoc === undefined) delete globalThis.document; else globalThis.document = oldDoc;
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
  }
  const reopen = mount();
  const locateInput = () => find(reopen(), node => node.type === "input" && node.props.type === "file");
  const select = file => {
    const currentTarget = { value: "private-name.json", files: [file] };
    locateInput().props.onChange({ currentTarget });
    assert.equal(currentTarget.value, "");
  };
  const drain = () => new Promise(resolve => setImmediate(resolve));
  let resolveFile;
  const bytes = await saved.arrayBuffer();
  select({ size: saved.size, arrayBuffer() { return new Promise(resolve => { resolveFile = resolve; }); } });
  assert.ok(button(reopen(), "Hazırlığı iptal et"));
  reopen(false);
  resolveFile(bytes);
  await drain();
  assert.equal(button(reopen(), "Raf taslağını uygula"), null);
  select(saved);
  await drain();
  const confirm = button(reopen(), "Raf taslağını uygula").props.onClick;
  assert.equal(button(reopen(), "Uygulanan rafı GLB olarak indir"), null);
  confirm(); confirm();
  assert.ok(button(reopen(), "Uygulanan rafı GLB olarak indir"));
  button(reopen(), "Uygulanan ölçüleri boş komut alanına al").props.onClick();
  const textbox = () => find(reopen(), node => node.type === "input" && node.props.type === "text");
  assert.match(textbox().props.value, /300, 450 ve 600 mm/);
  textbox().props.onChange({ currentTarget: { value: textbox().props.value.replace("450", "475") } });
  button(reopen(), "Raf taslağını önizle").props.onClick();
  button(reopen(), "Raf taslağını uygula").props.onClick();
  assert.ok(find(reopen(), node => node.type === "rect" && node.props.width === 475));
  button(reopen(), "Raf değişikliğini geri al").props.onClick();
  assert.ok(find(reopen(), node => node.type === "rect" && node.props.width === 450));
  assert.equal(find(reopen(), node => node.type === "rect" && node.props.width === 475), null);
});

test("production shelf saves only selected numeric history and explicitly restores undo and redo in a fresh scope", async () => {
  const original = mount();
  const restored = mount();
  const width = (view, n) => Boolean(find(view, node => node.type === "rect" && node.props.width === n));
  const section = (view, name) => find(view, node => node.props["aria-label"] === name);
  const baseline = "İki katlı duvar rafı oluştur; 300 ve 450 mm genişlikleri ayrı adlandır.";
  function apply(text) {
    find(original(), node => node.type === "input" && node.props.type === "text").props.onChange({ currentTarget: { value: text } });
    button(original(), "Raf taslağını önizle").props.onClick();
    button(original(), "Raf taslağını uygula").props.onClick();
  }
  apply(baseline);
  apply(baseline.replace("450","475"));
  apply(baseline.replace("450","500"));
  button(original(), "Raf değişikliğini geri al").props.onClick();
  const downloads = [];
  const doc = globalThis.document, win = globalThis.window, create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  let latest;
  globalThis.document = { createElement: () => ({ click() { downloads.push({ file: latest, filename: this.download }); } }) };
  globalThis.window = { setTimeout(call) { call(); } };
  URL.createObjectURL = blob => { latest = blob; return "blob:stacked"; };
  URL.revokeObjectURL = () => {};
  const wait = () => new Promise(resolve => setImmediate(resolve));
  try {
    button(original(), "Düzenlenebilir raf projesini kaydet").props.onClick();
    button(original(), "Raf projesini düzenleme geçmişiyle kaydet").props.onClick();
    assert.equal(JSON.parse(await downloads[0].file.text()).version, 1);
    assert.deepEqual(JSON.parse(await downloads[1].file.text()), {
      format: "aura-katli-duvar-rafi", version: 2, unit: "mm", revisions: [[300,450],[300,475],[300,500]], cursor: 1,
    });
    original().props.onToggle({ currentTarget: { open: false } });
    const file = new File([downloads[1].file], downloads[1].filename, { type:"application/json" });
    const open = view => find(view(), node => node.type === "input" && node.props.type === "file")
      .props.onChange({ currentTarget: { files: [file], value: file.name } });
    open(restored); await wait();
    assert.ok(section(restored(), "Uygulanmamış raf taslağı"));
    assert.equal(section(restored(), "Uygulanan raf taslağı"), null);
    const stale = button(restored(), "Dosyadaki rafı ve geçmişi uygula").props.onClick;
    restored().props.onToggle({ currentTarget: { open: false } });
    stale();
    assert.equal(section(restored(), "Uygulanan raf taslağı"), null);
    open(restored); await wait();
    button(restored(), "Dosyadaki rafı ve geçmişi uygula").props.onClick();
    assert.equal(width(section(restored(), "Uygulanan raf taslağı"), 475), true);
    button(restored(), "Raf değişikliğini geri al").props.onClick();
    assert.equal(width(section(restored(), "Uygulanan raf taslağı"), 450), true);
    button(restored(), "Raf değişikliğini yinele").props.onClick();
    button(restored(), "Raf değişikliğini yinele").props.onClick();
    assert.equal(width(section(restored(), "Uygulanan raf taslağı"), 500), true);
  } finally {
    URL.createObjectURL = create; URL.revokeObjectURL = revoke;
    if (doc === undefined) delete globalThis.document; else globalThis.document = doc;
    if (win === undefined) delete globalThis.window; else globalThis.window = win;
  }
});
