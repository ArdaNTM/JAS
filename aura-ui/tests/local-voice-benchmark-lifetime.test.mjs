import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as tts from "../src/voice/localTtsBenchmark.ts";
import * as stt from "../src/voice/localSttBenchmark.ts";
import * as keys from "../src/components/drawerTabKey.ts";

const jsx = (type, props) => ({ type, props });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol("Fragment") };
const pause = () => new Promise(resolve => setImmediate(resolve));
const ready = { tts_readiness: { provider: "piper", registered: true, turkish_config_validated: true } };
const seeVoice = { Provider: Symbol("voice visibility") };
const stub = { default: () => null };
function load(path, imports, bindings = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = { exports: {} };
  new Function("require", "module", "exports", ...Object.keys(bindings), outputText)
    (name => { assert.ok(Object.hasOwn(imports, name), name); return imports[name]; },
      result, result.exports, ...Object.values(bindings));
  return result.exports.default;
}
function hooks() {
  const slots = [], effects = [];
  let i, j;
  const react = {
    visible: true,
    useContext(context) { assert.equal(context, seeVoice); return react.visible; },
    useCallback(fn, deps) {
      const n = i++, previous = slots[n];
      if (!previous || deps.some((item, index) => item !== previous.deps[index])) slots[n] = { fn, deps };
      return slots[n].fn;
    },
    useState(initial) { const n = i++; if (!(n in slots)) slots[n] = initial; return [slots[n], value => { slots[n] = value; }]; },
    useRef(initial) { const n = i++; return slots[n] ??= { current: initial }; },
    useEffect(fn, deps) {
      const n = j++, effect = effects[n];
      if (!effect || deps.some((item, index) => item !== effect.deps[index])) {
        effects[n] = { fn, deps, cleanup: effect?.cleanup };
      }
    },
  };
  react.useLayoutEffect = react.useEffect;
  return {
    react, render(fn) { i = j = 0; return fn(); },
    flush() { for (const effect of effects) if (effect.fn) {
      effect.cleanup?.(); effect.cleanup = effect.fn(); effect.fn = null;
    } },
  };
}
function find(tree, match) {
  if (Array.isArray(tree)) {
    for (const item of tree) { const selected = find(item, match); if (selected) return selected; }
  } else if (tree?.props) {
    if (match(tree)) return tree;
    return find(tree.props.children, match);
  }
  return null;
}
const button = (tree, title) => find(tree, node => node.type === "button" && node.props.children === title).props;
const status = tree => find(tree, node => node.props.role === "status")?.props.children;
function fakeWav() {
  const b = Buffer.alloc(46);
  b.write("RIFF"); b.writeUInt32LE(38, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(2, 40);
  return { mime_type: "audio/wav", audio_base64: b.toString("base64") };
}
function workingFixture() {
  const local = hooks(), nav = hooks(), readiness = [], synthesis = [], timers = new Map();
  let elapsed = 0, id = 0;
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const Component = load("../src/components/LocalTtsBenchmark.tsx", {
    react: local.react, "react/jsx-runtime": jsxRuntime, "./drawerVoiceVisibility": { DrawerVoiceVisibility: seeVoice },
    "../voice/localTtsBenchmark": tts, "../voice/localSttBenchmark": stt,
    "../api/client": {
      canBenchmarkLocalTts: () => true,
      getVoiceReadiness(signal) { return new Promise((resolve, reject) => readiness.push({ signal, resolve, reject })); },
      async requestLocalBenchmarkTts(text, signal) { synthesis.push({ text, signal }); elapsed += 37; return fakeWav(); },
      requestLocalBenchmarkStt: () => assert.fail("This is an output-only fixed TTS measurement"),
    },
  }, { document, window: { setTimeout(fn, duration) { assert.equal(duration, 65_000); timers.set(++id, fn); return id; },
    clearTimeout(handle) { timers.delete(handle); } } });
  // Load the same duration-acquisition code with a controlled monotonic clock.
  const globals = Object.getOwnPropertyDescriptor(globalThis, "performance");
  Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => elapsed } });
  const Drawer = load("../src/components/SystemDrawer.tsx", {
    react: nav.react, "react/jsx-runtime": jsxRuntime, "./drawerVoiceVisibility": { DrawerVoiceVisibility: seeVoice },
    "./drawerImageVisibility": { DrawerImageVisibility: { Provider: Symbol() } }, "./DeferredImageStudioBoundary": stub,
    "./AstralAttestorHealth": stub, "./drawerTabKey": keys, "./DrawerPlacementControl": stub, "../api/client": {},
  });
  const drawer = () => nav.render(() => Drawer({ open: true, startSection: "voice",
    sections: { voice: "Sohbet ve ses", documents: "Belgeler" }, onClose() {} }));
  const activate = id => find(drawer(), node => node.props.id === "aura-drawer-tab-" + id).props.onClick();
  return { readiness, synthesis, timers, document, activate, render(disabled = false, commit = true) {
    local.react.visible = find(drawer(), node => node.type === seeVoice.Provider).props.value;
    const tree = local.render(() => Component({ disabled }));
    if (commit) local.flush();
    return tree;
  }, restore() {
    if (globals) Object.defineProperty(globalThis, "performance", globals);
    else delete globalThis.performance;
  } };
}

test("actual voice tab hide cancels a stalled benchmark and allows an independent fixed retest on return", async t => {
  const f = workingFixture();
  t.after(() => f.restore());
  const firstView = f.render();
  const start = button(firstView, "Türkçe ses üretimini sessizce ölç");
  start.onClick();
  const firstStop = button(f.render(), "Ölçümü durdur");
  assert.equal(f.readiness.length, 1);

  f.activate("documents");
  f.render();
  assert.equal(f.readiness[0].signal.aborted, true);
  assert.match(status(f.render()), /Ses sekmesinden ayrıldın/);
  assert.equal(f.timers.size, 0);
  start.onClick(); // A stale gesture while the tab is hidden is also fenced.
  assert.equal(f.readiness.length, 1);
  f.activate("voice");
  button(f.render(), "Türkçe ses üretimini sessizce ölç").onClick();
  firstStop.onClick();
  assert.equal(f.readiness[1].signal.aborted, false, "old stop cannot stop a later measurement");
  f.readiness[0].resolve(ready);
  await pause();
  assert.deepEqual(f.synthesis, []);
  f.readiness[1].resolve(ready);
  await pause();
  assert.equal(f.synthesis.length, 3);
  assert.ok(f.synthesis.every(call => call.text === tts.LOCAL_TTS_FIXTURE && call.signal === f.readiness[1].signal));
  const result = status(f.render());
  assert.equal(result.includes(37), true);
  assert.equal(result.includes("37 / 37"), true);
  assert.equal(f.timers.size, 0);
});

test("deadline and incomplete failures release only their own exact measurement with plain Turkish", async t => {
  const f = workingFixture();
  t.after(() => f.restore());
  button(f.render(), "Türkçe ses üretimini sessizce ölç").onClick();
  const [delayedTimeout] = f.timers.values();
  delayedTimeout();
  assert.equal(f.readiness[0].signal.aborted, true);
  assert.equal(button(f.render(), "Türkçe ses üretimini sessizce ölç").disabled, false);
  assert.equal(status(f.render()), "Ölçüm zaman aşımına uğradı.");
  button(f.render(), "Türkçe ses üretimini sessizce ölç").onClick();
  delayedTimeout();
  assert.equal(f.readiness[1].signal.aborted, false);
  f.readiness[1].reject(new Error("RAW_DATA_PROVIDER_HOME"));
  f.readiness[0].resolve(ready);
  await pause();
  assert.equal(status(f.render()), "Yerel ses ölçümü alınamadı. AURA Core durumunu kontrol edip yeniden dene.");
  assert.deepEqual(f.synthesis, []);
});

test("an uncommitted hidden render does not revoke the current visible benchmark", async t => {
  const f = workingFixture();
  t.after(() => f.restore());
  button(f.render(), "Türkçe ses üretimini sessizce ölç").onClick();
  f.activate("documents");
  f.render(false, false); // Simulate an abandoned render before layout effects commit.
  f.readiness[0].resolve(ready);
  await pause();
  assert.equal(f.synthesis.length, 3);
  assert.equal(f.readiness[0].signal.aborted, false);
  f.activate("voice");
  assert.ok(status(f.render()).includes("37 / 37"));
});

test("an unused Sherpa approval expires on a committed drawer tab change, not on arrow focus", async () => {
  const panel = hooks(), nav = hooks(), starts = [];
  const Drawer = load("../src/components/SystemDrawer.tsx", {
    react: nav.react, "react/jsx-runtime": jsxRuntime, "./drawerVoiceVisibility": { DrawerVoiceVisibility: seeVoice },
    "./drawerImageVisibility": { DrawerImageVisibility: { Provider: Symbol() } }, "./DeferredImageStudioBoundary": stub,
    "./AstralAttestorHealth": stub, "./drawerTabKey": keys, "./DrawerPlacementControl": stub, "../api/client": {},
  });
  const Panel = load("../src/FullDuplexPanel.tsx", {
    react: panel.react, "react/jsx-runtime": jsxRuntime, "./components/drawerVoiceVisibility": { DrawerVoiceVisibility: seeVoice },
    "./components/LocalTtsBenchmark": stub,
    "./api/client": { async getVoiceReadiness() {
      return { tts_readiness: {}, sherpa_onnx: { enabled: true, available: true } };
    } },
  });
  const drawer = () => nav.render(() => Drawer({ open: true, startSection: "voice",
    sections: { voice: "Sohbet ve ses", documents: "Belgeler" }, onClose() {} }));
  const tab = id => find(drawer(), node => node.props.id === "aura-drawer-tab-" + id).props;
  const render = () => {
    panel.react.visible = find(drawer(), node => node.type === seeVoice.Provider).props.value;
    const value = panel.render(() => Panel({ goal: "", voice: { eventConnected: true,
      active: false, notices: [], start(...args) { starts.push(args); } } }));
    panel.flush();
    return value;
  };
  const checkbox = () => find(render(), node => node.type === "input" && node.props.checked !== undefined
    && node.props.type === "checkbox").props;
  const review = () => button(render(), "SES METNİNİ İNCELEME MODUNDA BAŞLAT");
  button(render(), "Yerel ses hazırlığını kontrol et").onClick();
  await pause();
  assert.equal(review().disabled, true);
  checkbox().onChange({ currentTarget: { checked: true } });
  assert.equal(checkbox().checked, true);
  tab("voice").onKeyDown({ key: "ArrowRight", preventDefault() {} });
  assert.equal(checkbox().checked, true);
  const oldStart = review().onClick;
  tab("documents").onClick();
  render();
  oldStart();
  assert.deepEqual(starts, []);
  tab("voice").onClick();
  assert.equal(checkbox().checked, false);
  assert.equal(review().disabled, true);
  oldStart();
  assert.deepEqual(starts, [], "returning cannot recover the old Sherpa opt-in");
  checkbox().onChange({ currentTarget: { checked: true } });
  const start = review().onClick;
  start();
  start();
  assert.deepEqual(starts, [["sherpa"]], "fresh opt-in applies once");
  assert.equal(review().disabled, true);
});
