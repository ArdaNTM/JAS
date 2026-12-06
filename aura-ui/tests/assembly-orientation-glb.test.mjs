import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { inspectAssemblyOrientations, orientReviewedFitCopy } from "../src/spatial/assemblyEnvelopeFit.ts";
import { makeDeskShelf, designDeskShelf, SAMPLE_SHELF } from "../src/spatial/deskShelf.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";

function measure(root) {
  return new Box3().setFromObject(root, true).getSize(new Vector3()).toArray().map(n => Math.round(n * 1000));
}
const shelf = () => makeDeskShelf(designDeskShelf(SAMPLE_SHELF));
function meshPositions(root) {
  root.updateMatrixWorld(true);
  const items = [];
  root.traverse(node => { if (node.isMesh) items.push(node.getWorldPosition(new Vector3())); });
  return items;
}

test("all six axis orders are rigid proper rotations and invalid/unfit exports do not attach the source", () => {
  const opening = { width: 1000, height: 1000, depth: 1000 };
  const expected = inspectAssemblyOrientations(shelf(), opening, true);
  for (const [index, fit] of expected.entries()) {
    const fresh = shelf();
    const before = meshPositions(fresh);
    const copy = orientReviewedFitCopy(fresh, opening, index);
    assert.ok(copy);
    assert.deepEqual(measure(copy), fit.axes.map(axis => Math.round(axis.required)));
    assert.ok(Math.abs(copy.matrix.determinant() - 1) < 1e-10);
    const after = meshPositions(copy);
    for (let i = 1; i < before.length; i++) {
      assert.ok(Math.abs(before[i].distanceTo(before[0]) - after[i].distanceTo(after[0])) < 1e-10);
    }
  }
  const fresh = shelf();
  const outside = { width: 215, height: 125, depth: 410 };
  for (const idx of [0, -1, 6, 1.5, NaN]) assert.equal(orientReviewedFitCopy(fresh, outside, idx), null);
  assert.equal(orientReviewedFitCopy(fresh, { ...outside, width: NaN }, 5), null);
  assert.equal(fresh.parent, null);
  assert.deepEqual(measure(fresh), [400, 120, 210]);
});

test("production exporter GLB reopens with selected rotated shelf dimensions, all parts and original unchanged", async () => {
  const old = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend(); }); }
  };
  try {
    const original = shelf();
    const copy = orientReviewedFitCopy(shelf(), { width: 215, height: 125, depth: 410 }, 5);
    const bytes = await exportCreativeGlb(copy);
    const { scene } = await new GLTFLoader().parseAsync(bytes, "");
    assert.deepEqual(measure(scene), [210, 120, 400]);
    assert.deepEqual(measure(original), [400, 120, 210]);
    assert.equal(meshPositions(scene).length, 3);
    const expected = meshPositions(copy);
    meshPositions(scene).forEach((actual, i) => assert.ok(actual.distanceTo(expected[i]) < 1e-6));
  } finally { if (old === undefined) delete globalThis.FileReader; else globalThis.FileReader = old; }
});

test("actual Turkish comparison renders selection only for a fitting result and download has an explicit gate", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Fit, AssemblyOrientationResults } = await server.ssrLoadModule("/src/components/AssemblyEnvelopeFit.tsx");
    const initial = renderToStaticMarkup(createElement(Fit, { build: () => assert.fail("render built a mesh") }));
    assert.doesNotMatch(initial, /Kopya için seç|Seçilen yönelimi GLB olarak indir/);
    const results = inspectAssemblyOrientations(shelf(), { width: 215, height: 125, depth: 410 }, true);
    const selected = renderToStaticMarkup(createElement(AssemblyOrientationResults, { results, selected: 5,
      onSelect: () => assert.fail("render selected orientation") }));
    assert.equal((selected.match(/Kopya için seç/g) ?? []).length, 1);
    assert.match(selected, /Kopya için Z, Y, X yönelimini seç" aria-pressed="true"/);
    const source = readFileSync(new URL("../src/components/AssemblyEnvelopeFit.tsx", import.meta.url), "utf8");
    assert.match(source, /selected === null \|\| !results\[selected\]\?\.fits/);
    assert.match(source, /await exportCreativeGlb\(oriented\);\s*if \(!valid\(\)\) return;/);
  } finally { await server.close(); }
});
