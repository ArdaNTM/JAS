import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createSceneHandInputFence, createSceneInputOwnership } from "../src/spatial/sceneInputOwnership.ts";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";
import { hasFreshSceneFrame, waitForFreshSceneFrame } from "../src/spatial/sceneFreshVideoFrame.ts";
import * as hull from "../src/spatial/orthographicSilhouette.ts";
import * as mesh from "../src/spatial/silhouetteVolumeMesh.ts";
import * as project from "../src/spatial/silhouetteVolumeProject.ts";
import * as glb from "../src/components/creativeGlb.ts";
import { decodeSilhouetteFixture, silhouetteFixturePng, silhouetteFixtureSet } from "../benchmarks/silhouette-png-fixture.mjs";

const signal = () => new AbortController().signal;
const reader = (image, active = signal()) => hull.readSilhouettePng(image, active, decodeSilhouetteFixture, bitmap => bitmap.rgba);

test("only bounded binary transparent local PNGs are read and inconsistent silhouettes fail closed", async () => {
  const sources = {};
  for (const [view, file] of Object.entries(silhouetteFixtureSet())) {
    const result = await reader(file); assert.equal(result.kind, "ready"); sources[view] = result.mask;
  }
  assert.equal((await reader(silhouetteFixturePng(25, 4, x => x === 1))).kind, "invalid");
  assert.equal((await reader(silhouetteFixturePng(3, 3, x => x === 1, 128))).kind, "invalid");
  assert.equal((await reader(silhouetteFixturePng(3, 3, () => true))).kind, "invalid");
  assert.equal((await reader(silhouetteFixturePng(3, 3, () => false))).kind, "invalid");
  const stopped = new AbortController(); stopped.abort();
  assert.equal((await reader(silhouetteFixtureSet().front, stopped.signal)).kind, "cancelled");
  assert.equal((await reader({ size: 65537, arrayBuffer() { assert.fail("boyut sınırı"); } })).kind, "invalid");
  assert.equal(hull.parseSilhouetteScale("2,5"), 2.5);
  for (const raw of ["", "0,09", "50,01", "1e1", "5 mm", "-5"]) assert.equal(hull.parseSilhouetteScale(raw), null);
  const mismatch = await reader(silhouetteFixturePng(3, 5, x => x === 1));
  assert.equal(hull.reconstructSilhouettes({ ...sources, side: mismatch.mask }, 2.5).kind, "grid");
  const invalid = await reader(silhouetteFixturePng(4, 5, (z, y) => y === 0 && z === 3));
  assert.equal(hull.reconstructSilhouettes({ ...sources, side: invalid.mask }, 2.5).kind, "inconsistent");
});

test("front extent excludes empty margins and preserves exact scale without inventing back or depth", async () => {
  const valid = await reader(silhouetteFixturePng(8, 7, (x, row) => row >= 2 && row <= 4 && x >= 2 && x <= 6));
  const measured = hull.measureFrontSilhouette(valid.mask, 1.37);
  assert.deepEqual(measured, { source:"front-mask", pixels:{ left:2, top:2, width:5, height:3 },
    scaleMmPerPixel:1.37, projectedMm:{ width:6.85, height:4.11 }, depthMm:null, backFace:null });
  for (const scale of [null, 0, NaN, Infinity, 50.01]) {
    const unscaled = hull.measureFrontSilhouette(valid.mask, scale);
    assert.deepEqual(unscaled.pixels, measured.pixels);
    assert.equal(unscaled.projectedMm, null);
  }
  assert.equal(hull.measureFrontSilhouette(undefined, 2), null);
  for (const bits of [[], [0,0,0,0], [1,1,1,1], [1,0,1,2], [1, ,0,1]]) {
    assert.equal(hull.measureFrontSilhouette({ width:2, height:2, bits }, 2), null);
  }
});

function mountStudio() {
  const raw = readFileSync(new URL("../src/components/LocalSilhouetteVolume.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(raw, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const slots = [];
  let i = 0;
  let cleanup, previousVisible, layout;
  let visible = true;
  const react = {
    useContext() { return visible; },
    useRef(initial) { const n = i++; return slots[n] ??= { current: initial }; },
    useState(initial) { const n = i++; if (!(n in slots)) slots[n] = initial; return [slots[n], next => {
      slots[n] = typeof next === "function" ? next(slots[n]) : next;
    }]; },
    useLayoutEffect(effect, [nextVisible]) {
      if (previousVisible !== nextVisible) {
        layout = () => { cleanup?.(); cleanup = effect(); previousVisible = nextVisible; };
      }
    },
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "./drawerImageVisibility": { DrawerImageVisibility: {} }, "react/jsx-runtime": { jsx, jsxs: jsx }, "../spatial/orthographicSilhouette": hull,
    "../spatial/silhouetteVolumeMesh": mesh, "../spatial/silhouetteVolumeProject": project, "./creativeGlb": glb };
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(path => { assert.ok(deps[path], path); return deps[path]; }, mod, mod.exports);
  return {
    render(nextVisible = visible) {
      visible = nextVisible;
      i = 0;
      const result = mod.exports.default();
      result.props.ref.current ??= { open: true };
      const commit = layout;
      layout = undefined;
      commit?.();
      return result;
    },
    dispose() { cleanup?.(); },
  };
}

function nodes(tree, pred) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, pred));
  if (!tree?.props) return [];
  return [...(pred(tree) ? [tree] : []), ...nodes(tree.props.children, pred)];
}
const text = tree => Array.isArray(tree) ? tree.map(text).join("") : tree?.props ? text(tree.props.children)
  : (typeof tree === "string" || typeof tree === "number") ? String(tree) : "";
const flush = () => new Promise(resolve => setImmediate(resolve));

test("production Studio accepts three local masks, requires review, edits a real download and fences closed work", async () => {
  const old = Object.fromEntries(["document", "window", "createImageBitmap", "FileReader"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis,key)]));
  const captures = [];
  let selectedBitmap;
  const timed = [];
  const fake = {
    document: { createElement(tag) {
      if (tag === "a") return { click() { captures.push({ url: this.href, name: this.download }); } };
      assert.equal(tag, "canvas");
      return { getContext() { return {
        drawImage(image) { selectedBitmap = image; },
        getImageData() { return { data: selectedBitmap.rgba }; },
      }; } };
    } },
    window: { setTimeout(handler) { timed.push(handler); } },
    createImageBitmap: decodeSilhouetteFixture,
    FileReader: class { async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend?.(); } },
  };
  for (const [key,value] of Object.entries(fake)) Object.defineProperty(globalThis, key, { value, configurable:true, writable:true });
  const m = mountStudio();
  const select = view => nodes(m.render(), n => n.type === "input" && n.props.type === "file")[view];
  const click = label => nodes(m.render(), n => n.type === "button" && text(n) === label)[0]?.props.onClick();
  const controls = label => nodes(m.render(), n => n.type === "button" && text(n) === label);
  const waitUntil = async when => { for (let i=0; i<150 && !when(); i++) await flush(); assert.ok(when()); };
  try {
    assert.equal(controls("Düzenlenen hacmi GLB olarak indir").length, 0);
    const files = Object.values(silhouetteFixtureSet());
    assert.equal(controls("Yalnız ön silüeti incele")[0].props.disabled, true);
    select(0).props.onChange({ currentTarget: { files:[files[0]], value: "seçili" } });
    await waitUntil(() => text(m.render()).match(/piksel yüklendi/g)?.length === 1);
    const choose = view => nodes(m.render(), n => n.type === "select")[0].props.onChange({ currentTarget:{ value:view } });
    const setScale = value => nodes(m.render(), n => n.type === "input" && n.props.inputMode === "decimal")[0]
      .props.onChange({ currentTarget:{ value } });
    choose("rear");
    click("Yalnız ön silüeti incele");
    assert.match(text(m.render()), /Arka yüz ölçüsünü tek ön silüetten veremem/);
    assert.match(text(m.render()), /4 × 4 piksel\. Geçerli ölçek olmadığından milimetre ölçüsü verilmedi/);
    const staleMeasure = controls("Yalnız ön silüeti incele")[0].props.onClick;
    setScale("2,5");
    staleMeasure();
    assert.doesNotMatch(text(m.render()), /Önden görünen sınır/);
    click("Yalnız ön silüeti incele");
    assert.match(text(m.render()), /4 × 4 piksel; 10 × 10 mm/);
    assert.match(text(m.render()), /Kaynak: seçtiğin Ön \(X ve Y\) silüeti/);
    assert.doesNotMatch(text(m.render()), /dolu hücre/);
    assert.equal(controls("Düzenlenen hacmi GLB olarak indir").length, 0);
    m.render(false);
    m.render(true);
    assert.doesNotMatch(text(m.render()), /Önden görünen sınır/);
    click("Yalnız ön silüeti incele");
    assert.match(text(m.render()), /4 × 4 piksel; 10 × 10 mm/);
    files.slice(1).forEach((file,i) => select(i + 1).props.onChange({ currentTarget: { files:[file], value: "seçili" } }));
    await waitUntil(() => text(m.render()).match(/piksel yüklendi/g)?.length === 3);
    assert.doesNotMatch(text(m.render()), /Önden görünen sınır/);
    const agree = nodes(m.render(), n => n.type === "input" && n.props.type === "checkbox")[0];
    agree.props.onChange({ currentTarget: { checked:true } });
    click("Yaklaşık hacmi önizle");
    assert.match(text(m.render()), /12 dolu hücre/);
    assert.match(text(m.render()), /iç boşluklar kesin değildir/);
    assert.equal(controls("Düzenlenen hacmi GLB olarak indir").length, 0);
    click("Hacmi düzenlemeye aç");
    nodes(m.render(), n => n.type === "input" && n.props.type === "range")[1].props.onChange({ currentTarget:{ value:"2" } });
    click("Üst katman kesimini uygula");
    assert.match(text(m.render()), /Hacimde 8 dolu hücre/);
    await click("Düzenlenen hacmi GLB olarak indir");
    await waitUntil(() => captures.length === 1);
    assert.equal(captures.length, 1);
    const download = captures[0];
    assert.match(download.name, /\.glb$/);
    const { scene } = await new GLTFLoader().parseAsync(await (await fetch(download.url)).arrayBuffer(), "");
    assert.deepEqual(new Box3().setFromObject(scene).getSize(new Vector3()).toArray().map(n => Math.round(n * 1e4) / 10),
      [10,5,7.5]);
    click("Düzenlenebilir silüet projesini indir");
    assert.equal(captures.length, 2);
    const saved = await (await fetch(captures[1].url)).blob();
    const savedJson = JSON.parse(await saved.text());
    assert.match(captures[1].name, /\.json$/);
    assert.equal(savedJson.cutLayers, 2);
    assert.equal(savedJson.cellHundredthsMm, 250);
    assert.deepEqual(Object.keys(savedJson), ["format", "version", "axes", "cellHundredthsMm", "cutLayers", "views"]);
    assert.doesNotMatch(await saved.text(), /örnek\.png|fileName|data:image/);

    click("İlk hacme dön");
    assert.match(text(m.render()), /Hacimde 12 dolu hücre/);
    const importFile = file => select(3).props.onChange({ currentTarget: { files:[file], value: "seçili" } });
    importFile(saved);
    await waitUntil(() => controls("Bu silüet projesini aç").length === 1);
    assert.match(text(m.render()), /Dosya önizlemesi: 8 dolu hücre/);
    assert.match(text(m.render()), /Hacimde 12 dolu hücre/);
    const staleImport = controls("Bu silüet projesini aç")[0].props.onClick;
    click("Dosya önizlemesini iptal et");
    staleImport();
    assert.match(text(m.render()), /Hacimde 12 dolu hücre/);
    importFile(saved);
    await waitUntil(() => controls("Bu silüet projesini aç").length === 1);
    click("Bu silüet projesini aç");
    assert.match(text(m.render()), /Hacimde 8 dolu hücre/);
    assert.equal(nodes(m.render(), n => n.type === "input" && n.props.inputMode === "decimal")[0].props.value, "2,5");

    // The drawer keeps the image Studio mounted on a tab switch. Both pending
    // file work and gesture epochs must fail closed even when the file completes.
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const drawer = readFileSync(new URL("../src/components/SystemDrawer.tsx", import.meta.url), "utf8");
    assert.match(app, /handInputSuspended=\{drawer\}/);
    assert.match(drawer, /DrawerImageVisibility.Provider value=\{section === "image"\}/);
    const input = createSceneInputOwnership();
    const turns = [];
    const grab = createLiveSceneGrab(change => turns.push(change));
    const fence = createSceneHandInputFence(input.handEpoch, grab.reset);
    const capture = () => {
      const current = fence.sync();
      if (current) fence.recordCapture(current);
      return current;
    };
    const emit = x => {
      if (fence.mayDeliver()) grab.consume([{ confidence: .98, thumb: { x, y: .5 }, index: { x: x + .02, y: .5 } }]);
    };
    for (let i = 0; i < 3; i++) { assert.ok(capture()); emit(.3); }
    assert.equal(turns.length, 1);
    const oldEpoch = capture();
    assert.equal(input.setHandSuspended(true), true);
    assert.equal(capture(), null);
    emit(.7);
    assert.equal(turns.length, 1);

    click("İlk hacme dön");
    importFile(saved);
    await waitUntil(() => controls("Bu silüet projesini aç").length === 1);
    const oldApply = controls("Bu silüet projesini aç")[0].props.onClick;
    const oldExport = controls("Düzenlenen hacmi GLB olarak indir")[0].props.onClick;
    const staleExport = oldExport();
    m.render(false);
    oldApply();
    await staleExport;
    assert.equal(input.handEpoch(), null, "tab change does not close the drawer");
    assert.equal(controls("Bu silüet projesini aç").length, 0);
    assert.equal(captures.length, 2, "export cannot finish in another tab");
    m.render(true);
    oldApply();
    assert.match(text(m.render()), /Hacimde 12 dolu hücre/);
    let resolveHidden;
    importFile({ size: saved.size, arrayBuffer: () => new Promise(resolve => { resolveHidden = resolve; }) });
    m.render(false);
    m.render(true);
    resolveHidden(await saved.arrayBuffer());
    await flush();
    assert.equal(controls("Bu silüet projesini aç").length, 0);
    assert.match(text(m.render()), /Hacimde 12 dolu hücre/);

    const stale = controls("Düzenlenen hacmi GLB olarak indir")[0].props.onClick;
    let finish;
    const delayed = new Promise(resolve => { finish = resolve; });
    importFile({ size:saved.size, arrayBuffer: () => delayed });
    m.render().props.ref.current.open = false;
    m.render().props.onToggle({ currentTarget: { open:false } });
    finish(await saved.arrayBuffer()); await flush(); await stale();
    assert.equal(captures.length, 2);
    assert.equal(controls("Bu silüet projesini aç").length, 0);
    assert.doesNotMatch(text(m.render()), /piksel yüklendi/);

    assert.equal(input.setHandSuspended(false), true);
    assert.notEqual(input.handEpoch(), oldEpoch);
    emit(.72);
    assert.equal(turns.length, 1, "late result captured before the drawer is ignored");
    const baseFrame = { currentTime: 3.2, videoWidth: 640, videoHeight: 480 };
    const callbacks = [];
    const video = { ...baseFrame, requestVideoFrameCallback(fn) { callbacks.push(fn); return callbacks.length; },
      cancelVideoFrameCallback() {} };
    let watchdog, wakes = 0;
    waitForFreshSceneFrame(video, 55, () => { wakes++; capture(); emit(.65); }, {
      set(fn) { watchdog = fn; return 1; }, clear() {},
    }, () => hasFreshSceneFrame(video, baseFrame));
    callbacks.shift()();
    assert.equal(wakes, 0);
    video.currentTime = .02;
    callbacks.shift()();
    watchdog();
    assert.equal(wakes, 1);
    assert.equal(turns.length, 1);
    for (let i = 0; i < 2; i++) { capture(); emit(.65); }
    assert.equal(turns.length, 2);
    assert.equal(turns.at(-1).yaw, 0, "fresh pinch only anchors the new scene control");
    capture(); emit(.71);
    assert.ok(turns.at(-1).yaw > 0);
  } finally {
    m.dispose();
    timed.forEach(cancel => cancel());
    for (const [key,value] of Object.entries(old)) {
      if (value) Object.defineProperty(globalThis,key,value); else delete globalThis[key];
    }
  }
});


test("portable project accepts only fixed keys and compatible calibrated masks, not images or unknown versions", async () => {
  const sources = {};
  for (const [key,file] of Object.entries(silhouetteFixtureSet())) sources[key] = (await reader(file)).mask;
  const encoded = project.serializeSilhouetteProject(sources, 2.5, 2);
  assert.ok(encoded);
  const reopened = await project.readSilhouetteProject(new Blob([encoded]), signal());
  assert.equal(reopened.kind, "ready");
  assert.deepEqual(reopened.project.sources, sources);
  assert.equal(reopened.project.applied.filled.length, 8);
  assert.equal(project.serializeSilhouetteProject(sources, 2.501, 2), null);
  const invalidCases = [
    p => { p.version = 2; }, p => { p.cutLayers = 6; }, p => { p.cellHundredthsMm = 1; },
    p => { p.axes = "camera"; }, p => { p.path = "not allowed"; },
    p => { p.views.front.mask = p.views.front.mask.slice(1); },
    p => { p.views.top.mask = p.views.top.mask.replace(/1/, "a"); },
    p => { p.views.front.name = "source.png"; },
  ];
  for (const corrupt of invalidCases) {
    const invalid = JSON.parse(encoded); corrupt(invalid);
    assert.equal((await project.readSilhouetteProject(new Blob([JSON.stringify(invalid)]), signal())).kind, "invalid");
  }
  assert.equal((await project.readSilhouetteProject(new Blob([Uint8Array.of(255)]), signal())).kind, "invalid");
  assert.equal((await project.readSilhouetteProject({ size:3073, arrayBuffer() { assert.fail("3 KB sınırı"); } }, signal())).kind, "invalid");
});
