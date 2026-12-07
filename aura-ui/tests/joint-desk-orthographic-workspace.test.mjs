import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { withOrthographicPngFixture } from "../benchmarks/ortho-png-fixture.mjs";
import * as still from "../src/spatial/orthographicStill.ts";
import * as envelope from "../src/spatial/orthographicEnvelope.ts";
import * as desk from "../src/components/officeDeskRevision.ts";
import { appendReviewedText, stageVoiceReview } from "../src/voice/reviewTranscript.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// Invoke the production components' actual callbacks with isolated state slots.
function mount(name, imports) {
  const jsx = (type, props, key) => ({ type, props, key });
  const hooks = [];
  let i;
  const react = { useState(initial) {
    const n = i++;
    if (!(n in hooks)) hooks[n] = typeof initial === "function" ? initial() : initial;
    return [hooks[n], next => {
      hooks[n] = typeof next === "function" ? next(hooks[n]) : next;
    }];
  } };
  const path = new URL(`../src/components/${name}.tsx`, import.meta.url);
  const compiled = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  const deps = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, ...imports };
  new Function("require", "module", "exports", compiled)(id => {
    assert.ok(id in deps, id);
    return deps[id];
  }, module, module.exports);
  return { render(props) { i = 0; return module.exports.default(props); }, ...module.exports };
}

function find(node, match) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const result = find(child, match);
      if (result) return result;
    }
  } else if (node?.props) {
    if (match(node)) return node;
    return find(node.props.children, match);
  }
  return null;
}
const show = node => Array.isArray(node) ? node.map(show).join("") :
  node?.props ? show(node.props.children) : typeof node === "string" ? node : "";
const button = (tree, label) => find(tree, node => node.type === "button" && show(node) === label);
const stop = { preventDefault() {} };

test("one Turkish workspace keeps duplicate PNG review separate from a reversible office edit and its exported GLB", async () => {
  const Picker = () => null;
  const imported = mount("LocalOrthographicEnvelope", {
    "./EnvelopeMockupEditor": { default: () => null }, "./OrthographicStillRegion": { default: Picker },
    "../spatial/orthographicStill": still, "../spatial/orthographicEnvelope": envelope,
  });
  const scenePanel = mount("RoomDeskPlacement", { "./officeDeskRevision": desk });
  const renderEnvelope = () => imported.render();
  const outcome = () => find(renderEnvelope(), node => node.type === imported.OrthographicEnvelopeResult)?.props.outcome;
  const pick = () => find(renderEnvelope(), node => node.type === Picker);
  const view = id => find(renderEnvelope(), node => node.type === "select").props.onChange({ currentTarget: { value: id } });
  const estimate = () => find(renderEnvelope(), node => node.type === "form").props.onSubmit(stop);
  const measure = (source, width, height) => {
    const region = { x: 0, y: 1, width, height, refX: 2, refY: 19, refWidth: 10 };
    const measured = still.measureStillRegion(source, region);
    assert.ok(measured);
    pick().props.onMeasure(measured, source);
  };

  let current = { ...desk.ORIGINAL_DESK };
  const review = stageVoiceReview(null, "Masayı pencerenin soluna alt.", "microphone");
  assert.equal(desk.parseDeskPlacementIntent(review.text), null);
  const command = desk.parseDeskPlacementIntent(appendReviewedText("", "Masayı pencerenin soluna al."));
  const proposal = desk.reviewDeskPlacement(current, command);
  const renderDesk = () => scenePanel.render({
    revision: current, initialProposal: proposal,
    onApply(candidate) { current = desk.applyDeskPlacement(current, candidate); },
    onUndo(revision) { assert.equal(current, revision); current = desk.undoDeskPlacement(current); },
  });
  assert.equal(renderDesk().props.open, true);
  assert.equal(current.side, "right");

  const old = Object.getOwnPropertyDescriptor(globalThis, "FileReader");
  Object.defineProperty(globalThis, "FileReader", { configurable: true, value: class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  } });
  async function deskExport() {
    const data = await exportCreativeGlb(makeCreativeScene(
      "room-v1", "Modern çalışma odası", undefined, undefined, undefined, current.side));
    const { scene } = await new GLTFLoader().parseAsync(data, "");
    scene.updateMatrixWorld(true);
    let group;
    scene.traverse(node => { if (node.userData?.roomDeskId === desk.ROOM_DESK_ID) group = node; });
    assert.ok(group);
    const meshes = group.children.filter(node => node.isMesh);
    return { id: group.userData.roomDeskId, x: meshes[0].matrixWorld.elements[12], meshCount: meshes.length };
  }
  try {
    const before = await deskExport();
    await withOrthographicPngFixture(async ({ first, sameView, differentView, decode }) => {
      const sources = [];
      for (const png of [first, sameView, differentView]) {
        const response = await still.readOrthographicStill(png, new AbortController().signal, decode);
        assert.equal(response.kind, "ready");
        sources.push(response.source);
      }
      const reference = find(renderEnvelope(), node => node.type === "input" && node.props.inputMode === "decimal");
      reference.props.onChange({ currentTarget: { value: "20" } });
      view("front"); measure(sources[0], 20, 17);
      const oldKey = pick().key;
      view("side"); assert.notEqual(pick().key, oldKey); measure(sources[1], 12, 17);
      view("top");
      const top = find(renderEnvelope(), node => node.type === "fieldset" && show(node.props.children).startsWith("Üst görünüş"));
      const inputs = top.props.children.flat(Infinity).filter(node => node?.type === "label")
        .map(label => find(label, node => node.type === "input" && node.props.inputMode === "decimal")).filter(Boolean);
      assert.equal(inputs.length, 3);
      for (const [i, value] of ["10", "20", "12"].entries()) inputs[i].props.onChange({ currentTarget: { value } });
      estimate();
      assert.equal(outcome()?.kind, "duplicate-still-pixels");
      assert.deepEqual(await deskExport(), before);

      button(renderDesk(), "Masa konumunu uygula").props.onClick();
      const moved = await deskExport();
      assert.equal(moved.id, before.id);
      assert.equal(before.meshCount, 9);
      assert.equal(moved.meshCount, before.meshCount);
      assert.ok(Math.abs(moved.x - before.x + 1.09) < 1e-6);
      assert.equal(outcome()?.kind, "duplicate-still-pixels");

      view("side"); measure(sources[2], 12, 17); estimate();
      assert.deepEqual(outcome()?.dimensions, { width: 40, height: 34, depth: 24 });
      assert.deepEqual(await deskExport(), moved);
      button(renderDesk(), "Masa konumunu geri al").props.onClick();
      assert.deepEqual(await deskExport(), before);
      assert.equal(outcome()?.kind, "envelope");
    });
  } finally {
    if (old) Object.defineProperty(globalThis, "FileReader", old);
    else delete globalThis.FileReader;
  }
});
