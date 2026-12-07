import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { exportToyArmGlb } from "../src/components/toyArmGlb.ts";

test("the dedicated arm exporter rejects any other authored/unknown part", async () => {
  await assert.rejects(exportToyArmGlb("", undefined, "toy.head"), /oyuncak kolu bulunamadı/);
});

test("production Turkish export offers both sides separately and only on an active toy scene", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Scene } = await server.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const render = (modelId, active) => renderToStaticMarkup(createElement(Scene, { target: "Yerel taslak", modelId, active }));
    const exportSummary = /<summary>Tek oyuncak kolunu dışa aktar<\/summary>/g;
    const motionSummary = /<summary>Oyuncak kolu için hareket klibi<\/summary>/g;
    const left = /Sol kol · GLB olarak indir/g;
    const right = /Sağ kol · GLB olarak indir/g;
    const count = (html, pattern) => [...html.matchAll(pattern)].length;
    const toy = render("toy-robot-v1", true);
    for (const mark of [exportSummary, motionSummary, left, right]) assert.equal(count(toy, mark), 1);
    assert.match(toy, /Fiziksel ölçek ve üretim doğrulanmadı/);
    for (const other of [render("toy-robot-v1", false), render("lamp-v1", true)]) {
      for (const mark of [exportSummary, motionSummary, left, right]) assert.equal(count(other, mark), 0);
    }
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    await server.close();
  }
});

test("the toy export and motion mounts share one keyed revision wrapper rather than duplicate sibling keys", () => {
  const component = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  const source = ts.createSourceFile("DynamicHologram3D.tsx", component, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const mounts = [];
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) && ["ToyArmGlbExport", "ToyArmMotionPanel"].includes(node.tagName.getText(source))) mounts.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.deepEqual(mounts.map(node => node.tagName.getText(source)), ["ToyArmGlbExport", "ToyArmMotionPanel"]);
  const [exportPanel, motionPanel] = mounts;
  assert.ok(exportPanel.parent === motionPanel.parent, "both children must be under the same revision wrapper");
  const wrapper = exportPanel.parent;
  assert.ok(ts.isJsxElement(wrapper) && wrapper.openingElement.tagName.getText(source) === "Fragment");
  const keyOf = element => element.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.getText(source) === "key");
  assert.match(keyOf(wrapper.openingElement)?.getText(source) ?? "", /toy-tools.*sceneKey/);
  assert.equal(keyOf(exportPanel), undefined);
  assert.equal(keyOf(motionPanel), undefined);
});
