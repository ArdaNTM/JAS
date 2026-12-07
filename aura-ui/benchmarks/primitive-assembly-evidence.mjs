import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as transcript from "../src/voice/reviewTranscript.ts";
import * as voice from "../src/spatial/primitiveVoicePlan.ts";
import * as plan from "../src/spatial/localPrimitivePlan.ts";
import * as viewport from "../src/spatial/primitiveViewportPick.ts";
import * as project from "../src/spatial/primitivePlanProject.ts";

import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { exportCreativeGlb, GLB_MEDIA_TYPE } from "../src/components/creativeGlb.ts";

const brief = [
  "Mavi kutu 30 × 14 × 20 mm; merkez 6,25 × 1 × 0 mm",
  "Sarı silindir 12 × 10 mm; merkez 50,1 × 13 × -4,25 mm",
  "Yeşil kutu 8 × 8 × 10 mm; merkez 0 × 73 × 30 mm",
].join("\n");

function make(text = brief) {
  const empty = plan.emptyPlanHistory(), review = plan.reviewPrimitivePlan(empty, text);
  assert.ok(review);
  return plan.applyPrimitivePlan(empty, review);
}

function productionPanel() {
  const source = readFileSync(new URL("../src/components/LocalPrimitivePlan.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const state = [], refs = [], mod = { exports: {} };
  let s, r, visible;
  const consumed = new Set();
  const jsx = (type, props) => ({ type, props });
  const noop = () => null;
  const downloads = [], blobs = new Map();
  let nextUrl = 0;
  const urlApi = {
    createObjectURL(blob) { const url = "blob:sentetik-" + ++nextUrl; blobs.set(url, blob); return url; },
    revokeObjectURL(url) { blobs.delete(url); },
  };
  const doc = { createElement(name) {
    assert.equal(name, "a");
    return { click() { downloads.push({ name: this.download, blob: blobs.get(this.href) }); } };
  } };
  new Function("require", "module", "exports", "URL", "document", "window", outputText)(id => {
    const deps = {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      react: {
        useContext: () => visible,
        useEffect(effect, dependencies) {
          const draft = dependencies?.[0];
          if (draft && typeof dependencies[1] === "function" && typeof draft.text === "string" &&
              (voice.parsePrimitiveAxisOffsetText(draft.text) || voice.parsePrimitiveQuarterTurnText(draft.text)) && !consumed.has(draft)) {
            consumed.add(draft); effect();
          }
        }, useLayoutEffect(effect) { effect(); },
        useState(initial) { const i = s++; if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
          return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }]; },
        useRef(initial) { const i = r++; if (!(i in refs)) refs[i] = { current: initial }; return refs[i]; },
      },
      "./creativeGlb": { exportCreativeGlb, GLB_MEDIA_TYPE },
      "./PrimitiveInteractiveView": { default: noop },
      "./PrimitivePairInspection": { default: noop },
      "./drawerImageVisibility": { DrawerImageVisibility: {} },
      "../spatial/localPrimitivePlan": plan, "../spatial/primitiveVoicePlan": voice,
      "../spatial/primitiveViewportPick": viewport, "../spatial/primitivePlanProject": project,
    };
    assert.ok(id in deps, id);
    return deps[id];
  }, mod, mod.exports, urlApi, doc, { setTimeout: callback => callback() });
  return { downloads, render(props, open = true) { s = r = 0; visible = open; return mod.exports.default(props); } };
}
const content = node => Array.isArray(node) ? node.map(content).join("") :
  node?.props ? content(node.props.children) : (typeof node === "string" || typeof node === "number") ? String(node) : "";
function find(node, predicate) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = find(child, predicate);
      if (match) return match;
    }
  } else if (node?.props) {
    if (predicate(node)) return node;
    return find(node.props.children, predicate);
  }
  return null;
}
const button = (tree, title) => find(tree, node => node.type === "button" && content(node) === title);

export async function checkPrimitiveMirroredAssembly() {
  const initial = make();
  let current = initial, writes = 0;
  const panel = productionPanel();
  const render = (open = true, blocked = false) => panel.render({
    blocked, appliedHistory: current, onHistoryChange(next) { writes++; current = next; },
  }, open);
  const change = (label, value) => find(find(render(), node => node.type === "label" && content(node).startsWith(label)),
    node => node.type === "select").props.onChange({ currentTarget: { value } });
  const click = title => button(render(), title).props.onClick();
  const select = () => {
    change("Düzenlenecek parça", "parca-2");
    change("Simetri referansı", "parca-1");
    change("Simetri düzlemine dik eksen", "X");
  };
  const preview = "Simetrik kopyayı önizle", apply = "Simetrik kopyayı ekle";
  select();
  const mirrorControls = tree => find(tree, node => node.type === "fieldset" && content(node).startsWith("Simetrik kopya ekle"));
  assert.equal(mirrorControls(render()).props.disabled, false);
  assert.equal(mirrorControls(render(true, true)).props.disabled, true);
  select(); click(preview);
  assert.equal(current, initial);
  assert.match(content(render()), /Simetri düzlemi: X = 6,25 mm/);
  const stale = button(render(), apply).props.onClick;
  change("Simetri düzlemine dik eksen", "Y");
  stale();
  assert.equal(writes, 0);
  change("Simetri düzlemine dik eksen", "Z");
  click(preview);
  assert.match(content(render()), /Simetrik kopyanın dış sınırları bir parçayla çakışıyor/);
  assert.equal(button(render(), apply), null);

  select(); click(preview);
  const hidden = button(render(), apply).props.onClick;
  render(false);
  hidden();
  assert.equal(writes, 0);
  select(); click(preview);
  const confirm = button(render(), apply).props.onClick;
  confirm(); confirm();
  assert.equal(writes, 1);
  assert.equal(current.current.length, 4);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  async function reopen(count) {
    click("Uygulanan modeli GLB olarak indir");
    for (let attempt = 0; attempt < 60 && panel.downloads.length < count; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(panel.downloads.length, count);
    const { name, blob } = panel.downloads[count - 1];
    assert.equal(name, "aura-geometrik-kompozisyon.glb");
    assert.equal(blob.type, GLB_MEDIA_TYPE);
    const { scene } = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), "");
    const rows = new Map();
    const mm = n => Math.round(n * 1e5) / 100;
    scene.traverse(mesh => { if (mesh.isMesh) rows.set(mesh.userData.primitivePartId, {
      center: mesh.position.toArray().map(mm),
      bounds: new Box3().setFromObject(mesh, true).getSize(new Vector3()).toArray().map(mm),
      color: mesh.material.color.getHexString(),
    }); });
    return rows;
  }
  try {
    const after = await reopen(1);
    assert.deepEqual([...after.keys()], ["parca-1", "parca-2", "parca-3", "parca-4"]);
    assert.deepEqual(after.get("parca-4"), { ...after.get("parca-2"), center: [-37.6, 13, -4.25] });
    assert.equal((after.get("parca-4").center[0] + after.get("parca-2").center[0]) / 2, 6.25);
    click("Son uygulamayı geri al");
    const undone = await reopen(2);
    assert.equal(writes, 2);
    assert.deepEqual([...undone], [...after].slice(0, 3));
    return { referencePlaneMm: 6.25, sourceCenter: after.get("parca-2").center,
      copiedCenter: after.get("parca-4").center, sameDimensionsAndColor: true,
      mirroredParts: after.size, restoredParts: undone.size, hiddenAndStaleRejected: true };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}

export async function checkPrimitivePortableAssembly({ beforeRestore, afterRestore } = {}) {
  const original = make();
  const mirrored = plan.applyPrimitivePlan(original,
    plan.reviewPrimitiveMirrorCopy(original, "parca-2", "parca-1", "X").plan);
  const writer = productionPanel();
  const writeTree = writer.render({ appliedHistory: mirrored });
  button(writeTree, "Modeli geçmişiyle indir (2 adım)").props.onClick();
  const [{ name, blob }] = writer.downloads;
  assert.equal(name, "aura-geometrik-kompozisyon-gecmis.json");
  assert.ok(blob.size <= 1024);
  const historyFile = new File([await blob.text()], name);
  assert.equal(JSON.parse(await blob.text()).version, 2);
  let current = make(brief.replace("30 × 14", "26 × 14")), writes = 0;
  const before = current, reader = productionPanel();
  const render = (visible = true) => reader.render({ appliedHistory: current, onHistoryChange(next) { writes++; current = next; } }, visible);
  const select = file => find(render(), x => x.type === "input" && x.props.type === "file")
    .props.onChange({ currentTarget: { files: [file], value: "seçildi" } });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const apply = "Modeli ve geçmişi geri yükle";
  select(historyFile);
  await flush();
  assert.equal(current, before);
  assert.match(content(render()), /Dosyada 2 geri alma adımı var.*mevcut geri alma geçmişinin yerini alır/u);
  const stale = button(render(), apply).props.onClick;
  render(false);
  stale();
  assert.equal(writes, 0);
  assert.equal(button(render(), apply), null);
  select(historyFile);
  await flush();
  await beforeRestore?.();
  assert.equal(current, before);
  const confirmed = button(render(), apply).props.onClick;
  confirmed(); confirmed();
  assert.equal(writes, 1);
  assert.deepEqual(current, mirrored);
  assert.notEqual(current, mirrored);
  const approved = current;
  await afterRestore?.();
  assert.equal(current, approved);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(value) { void value.arrayBuffer().then(data => { this.result = data; this.onloadend?.(); }); }
  };
  async function reopen(count) {
    button(render(), "Uygulanan modeli GLB olarak indir").props.onClick();
    for (let attempt = 0; attempt < 60 && reader.downloads.length < count; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(reader.downloads.length, count);
    const { scene } = await new GLTFLoader().parseAsync(await reader.downloads[count - 1].blob.arrayBuffer(), "");
    const rows = new Map();
    scene.traverse(mesh => { if (mesh.isMesh) rows.set(mesh.userData.primitivePartId,
      mesh.position.toArray().map(n => Math.round(n * 1e5) / 100)); });
    return rows;
  }
  try {
    const restored = await reopen(1);
    assert.deepEqual(restored.get("parca-4"), [-37.6, 13, -4.25]);
    button(render(), "Son uygulamayı geri al").props.onClick();
    const previous = await reopen(2);
    assert.deepEqual([...previous], [...restored].slice(0, 3));
    assert.deepEqual(current, original);
    return { version: 2, bytes: blob.size, undoSteps: approved.past.length, hiddenApplyRejected: true,
      restoredParts: restored.size, undoneParts: previous.size, mirroredCenter: restored.get("parca-4") };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}

export async function checkPrimitiveRelativeAxis({ whilePreviewed } = {}) {
  const original = make(brief.replace("50,1 × 13 × -4,25", "50,1 × 12 × -4,25"));
  let current = original, writes = 0, pending = null;
  const spoken = "Seçili parçayı X ekseninde eksi üç virgül on yedi milimetre kaydır";
  const acceptHandoff = draft => { assert.equal(draft, pending); pending = null; };
  const panel = productionPanel();
  const render = (open = true, blocked = false) => panel.render({
    blocked, axisOffsetText: pending, onAxisOffsetTextUsed: acceptHandoff, appliedHistory: current, onHistoryChange(next) { writes++; current = next; },
  }, open);
  const change = (label, type, value) => find(find(render(), node => node.type === "label" && content(node).startsWith(label)),
    node => node.type === type).props.onChange({ currentTarget: { value } });
  const click = title => button(render(), title).props.onClick();
  const fill = value => {
    change("Düzenlenecek parça", "select", "parca-2");
    change("Taşıma ekseni", "select", "X");
    change("Merkezden kaydırma", "input", value);
  };
  fill("-43,85");
  click("Taşımayı önizle");
  assert.match(content(render()), /Yeni konumda parçanın dış sınırları başka bir parçayla çakışıyor/);
  assert.equal(button(render(), "Taşımayı uygula"), null);
  fill("−3,17");
  click("Taşımayı önizle");
  assert.match(content(render()), /Parça 2 · X merkezi: 50,1 mm → 46,93 mm/);
  const stale = button(render(), "Taşımayı uygula").props.onClick;
  change("Merkezden kaydırma", "input", "-2");
  stale();
  assert.equal(writes, 0);
  fill("−3,17");
  click("Taşımayı önizle");
  const hidden = button(render(), "Taşımayı uygula").props.onClick;
  render(false);
  hidden();
  assert.equal(writes, 0);
  fill("−3,17");
  click("Taşımayı önizle");
  const blocked = button(render(), "Taşımayı uygula").props.onClick;
  const shifted = find(render(true, true), node => node.type === "fieldset" && content(node).startsWith("Parçayı bir eksen boyunca taşı"));
  assert.equal(shifted.props.disabled, true);
  blocked();
  assert.equal(writes, 0);
  fill("−3,17");
  click("Taşımayı önizle");
  change("Türkçe parça düzenleme komutu", "input", spoken);
  click("Parça değişikliğini önizle");
  assert.match(content(render()), /Parça 2 · X merkezi: 50,1 mm → 46,93 mm/);
  const oldTyped = button(render(), "Taşımayı uygula").props.onClick;
  change("Düzenlenecek parça", "select", "");
  oldTyped();
  assert.equal(writes, 0);
  pending = { base: { ...original }, text: spoken };
  render(); render();
  assert.equal(button(render(), "Seçili parçanın sesli taşımasını önizle"), null);
  pending = { base: original, text: spoken };
  render(); render();
  assert.equal(button(render(), "Seçili parçanın sesli taşımasını önizle").props.disabled, true);
  change("Düzenlenecek parça", "select", "parca-2");
  const retiredHandoff = button(render(), "Seçili parçanın sesli taşımasını önizle").props.onClick;
  change("Düzenlenecek parça", "select", "parca-3");
  retiredHandoff();
  assert.equal(button(render(), "Taşımayı uygula"), null);
  change("Düzenlenecek parça", "select", "parca-2");
  click("Seçili parçanın sesli taşımasını önizle");
  assert.match(content(render()), /Parça 2 · X merkezi: 50,1 mm → 46,93 mm/);
  assert.equal(writes, 0);
  await whilePreviewed?.();
  assert.equal(current, original);
  const confirm = button(render(), "Taşımayı uygula").props.onClick;
  confirm(); confirm();
  assert.equal(writes, 1);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  async function reopen(count) {
    click("Uygulanan modeli GLB olarak indir");
    for (let attempt = 0; attempt < 60 && panel.downloads.length < count; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(panel.downloads.length, count);
    const { blob } = panel.downloads[count - 1];
    const { scene } = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), "");
    const rows = new Map(), mm = n => Math.round(n * 1e5) / 100;
    scene.traverse(mesh => { if (mesh.isMesh) rows.set(mesh.userData.primitivePartId, {
      center: mesh.position.toArray().map(mm),
      bounds: new Box3().setFromObject(mesh, true).getSize(new Vector3()).toArray().map(mm),
      color: mesh.material.color.getHexString(),
    }); });
    return rows;
  }
  try {
    const moved = await reopen(1);
    assert.deepEqual([...moved.keys()], ["parca-1", "parca-2", "parca-3"]);
    assert.deepEqual(moved.get("parca-2").center, [46.93, 12, -4.25]);
    click("Son uygulamayı geri al");
    const undone = await reopen(2);
    assert.equal(writes, 2);
    assert.deepEqual(undone.get("parca-2"), { ...moved.get("parca-2"), center: [50.1, 12, -4.25] });
    for (const id of ["parca-1", "parca-3"]) assert.deepEqual(moved.get(id), undone.get(id));
    return { selectedPart: "parca-2", axis: "X", offsetMm: -3.17, appliedCenter: moved.get("parca-2").center,
      undoCenter: undone.get("parca-2").center, typedMatchesReviewedSpeech: true, explicitApply: true,
      staleOrMissingSelectionRejected: true, neighborsUnchanged: true };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}

function reviewedQuarterTurn(base, text, onQuarterTurnText) {
  const source = readFileSync(new URL("../src/components/VoiceTranscriptReview.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const state = [], mod = { exports: {} };
  const editor = { current: { isConnected: true, value: "" } };
  let s;
  const jsx = (type, props) => ({ type, props });
  const fail = () => assert.fail("handoff must not send chat, task or shortcut");
  new Function("require", "module", "exports", outputText)(id => {
    const deps = {
      "react/jsx-runtime": { jsx, jsxs: jsx }, react: {
        useRef: () => editor,
        useState(initial) { const i = s++; if (!(i in state)) state[i] = initial; return [state[i], value => { state[i] = value; }]; },
      }, "../voice/reviewTranscript": transcript, "../spatial/primitiveVoicePlan": voice,
    };
    return deps[id] ?? {};
  }, mod, mod.exports);
  const title = "Çeyrek dönüş metnini 3B düzenleyiciye al";
  function render(blocked = false) {
    s = 0;
    const tree = mod.exports.default({ blocked, pending: { text: "Seçili kutuyu Y ekseninde doksan derece", source: "microphone" },
      chatDraft: "", taskDraft: "", onChat: fail, onTask: fail, onDiscard: fail, onShortcut: fail,
      primitiveRevisionBase: base, onQuarterTurnText });
    const input = find(tree, node => node.type === "textarea");
    editor.current.value = input.props.value;
    return { input, action: button(tree, title) };
  }
  assert.equal(render().action, null);
  render().input.props.onChange({ currentTarget: { value: text } });
  assert.equal(render(true).action.props.disabled, true);
  const handoff = render().action.props.onClick;
  editor.current.isConnected = false; handoff();
  editor.current.isConnected = true; editor.current.value = "Seçili kutuyu Z ekseninde doksan derece döndür"; handoff();
  render().action.props.onClick();
}

export async function checkPrimitiveQuarterTurnHistory({ whileTurnPreviewed, whileRestorePreviewed, inspectGlb } = {}) {
  const initial = make();
  let current = initial, writes = 0, pending = null;
  const spoken = "Seçili kutuyu Y ekseninde doksan derece döndür";
  const acceptHandoff = draft => { assert.equal(draft, pending); pending = null; };
  let panel = productionPanel();
  const render = (open = true, blocked = false) => panel.render({
    blocked, quarterTurnText: pending, onQuarterTurnTextUsed: acceptHandoff, appliedHistory: current, onHistoryChange(next) { writes++; current = next; },
  }, open);
  const change = (label, value, type = "select") => find(find(render(), node => node.type === "label" && content(node).startsWith(label)),
    node => node.type === type).props.onChange({ currentTarget: { value } });
  const click = title => button(render(), title).props.onClick();
  const apply = "Çeyrek dönüşü uygula";
  const prepare = axis => {
    change("Düzenlenecek parça", "parca-1");
    change("Dönüş ekseni", axis);
    click("Çeyrek dönüşü önizle");
    return button(render(), apply).props.onClick;
  };
  change("Düzenlenecek parça", "parca-2");
  assert.equal(button(render(), "Çeyrek dönüşü önizle"), null);
  const stale = prepare("Y");
  change("Dönüş ekseni", "Z"); stale();
  assert.equal(current, initial);
  const hidden = prepare("Y"); render(false); hidden();
  assert.equal(current, initial);
  const blocked = prepare("Y"); render(true, true); blocked();
  assert.equal(current, initial);
  change("Düzenlenecek parça", "parca-1");
  change("Türkçe parça düzenleme komutu", "Seçili kutuyu 90 derece döndür", "input");
  click("Parça değişikliğini önizle");
  assert.equal(button(render(), apply), null);
  change("Türkçe parça düzenleme komutu", spoken, "input");
  click("Parça değişikliğini önizle");
  assert.match(content(render()), /Y ekseninde 90°: 30 × 14 × 20 mm → 20 × 14 × 30 mm/u);
  const oldTypedApply = button(render(), apply).props.onClick;
  change("Türkçe parça düzenleme komutu", "Seçili kutuyu Z ekseninde 90° döndür", "input");
  oldTypedApply();
  assert.equal(writes, 0);
  change("Düzenlenecek parça", "");
  const stage = "Seçili kutunun sesli dönüşünü önizle";
  pending = { base: { ...initial }, text: spoken };
  render(); render();
  assert.equal(button(render(), stage), null);
  reviewedQuarterTurn(initial, spoken, draft => {
    assert.equal(pending, null);
    pending = draft;
  });
  assert.deepEqual(pending, { base: initial, text: spoken });
  render(); render();
  assert.equal(button(render(), stage).props.disabled, true);
  change("Düzenlenecek parça", "parca-1");
  const retiredHandoff = button(render(), stage).props.onClick;
  change("Düzenlenecek parça", "parca-2");
  retiredHandoff();
  assert.equal(button(render(), stage).props.disabled, true);
  assert.equal(button(render(), apply), null);
  change("Düzenlenecek parça", "parca-1");
  click(stage);
  assert.equal(button(render(), stage), null);
  const approve = button(render(), apply).props.onClick;
  assert.match(content(render()), /Y ekseninde 90°: 30 × 14 × 20 mm → 20 × 14 × 30 mm/u);
  assert.equal(current, initial);
  await whileTurnPreviewed?.();
  assert.equal(current, initial);
  approve(); approve();
  assert.equal(writes, 1);
  const turnedHistory = current;
  click("Modeli geçmişiyle indir (2 adım)");
  const [copy] = panel.downloads;
  assert.equal(copy.name, "aura-geometrik-kompozisyon-gecmis.json");
  assert.ok(copy.blob.size <= 1024);
  const bytes = await copy.blob.arrayBuffer();
  const packed = JSON.parse(new TextDecoder().decode(bytes));
  assert.equal(packed.version, 2);
  assert.equal(packed.snapshots.length, 2);
  const file = new File([bytes], copy.name);
  panel = productionPanel();
  const before = current = make(brief.replace("30 × 14", "26 × 14"));
  const filePreview = () => find(render(), x => x.type === "input" && x.props.type === "file")
    .props.onChange({ currentTarget: { files: [file], value: "seçildi" } });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const restore = "Modeli ve geçmişi geri yükle";
  filePreview();
  await flush();
  const retiredRestore = button(render(), restore).props.onClick;
  render(false);
  retiredRestore();
  assert.equal(current, before);
  assert.equal(writes, 1);
  filePreview();
  await flush();
  assert.equal(current, before);
  assert.match(content(render()), /Dosyada 2 geri alma adımı var/u);
  await whileRestorePreviewed?.();
  assert.equal(current, before);
  assert.equal(writes, 1);
  const restoreConfirmed = button(render(), restore).props.onClick;
  restoreConfirmed(); restoreConfirmed();
  assert.deepEqual(current, turnedHistory);
  assert.notEqual(current, turnedHistory);
  assert.equal(writes, 2);
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  async function reopen(count) {
    click("Uygulanan modeli GLB olarak indir");
    for (let attempt = 0; attempt < 60 && panel.downloads.length < count; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(panel.downloads.length, count);
    const blob = panel.downloads[count - 1].blob;
    const { scene } = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), "");
    await inspectGlb?.(blob, count === 1 ? "applied" : "undone");
    const rows = new Map(), mm = n => Math.round(n * 1e5) / 100;
    scene.traverse(mesh => { if (mesh.isMesh) rows.set(mesh.userData.primitivePartId, {
      center: mesh.position.toArray().map(mm),
      bounds: new Box3().setFromObject(mesh, true).getSize(new Vector3()).toArray().map(mm),
      color: mesh.material.color.getHexString(),
    }); });
    return rows;
  }
  try {
    const turned = await reopen(1);
    assert.deepEqual([...turned.keys()], ["parca-1", "parca-2", "parca-3"]);
    assert.deepEqual(turned.get("parca-1").bounds, [20, 14, 30]);
    click("Son uygulamayı geri al");
    const restored = await reopen(2);
    assert.deepEqual(restored.get("parca-1"), { ...turned.get("parca-1"), bounds: [30, 14, 20] });
    assert.deepEqual([...restored].slice(1), [...turned].slice(1));
    assert.deepEqual(current, initial);
    assert.equal(writes, 3);
    return {
      selectedPart: "parca-1", axis: "Y", version: packed.version, bytes: bytes.byteLength,
      undoSteps: packed.snapshots.length, restoredBoundsMm: turned.get("parca-1").bounds,
      undoneBoundsMm: restored.get("parca-1").bounds, typedMatchesReviewedSpeech: true,
      explicitApplyAndRestore: true, hiddenAndStaleRejected: true, neighborsUnchanged: true,
    };
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
}
