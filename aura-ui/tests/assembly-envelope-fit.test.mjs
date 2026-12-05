import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BoxGeometry, Group, Mesh } from "three";
import { inspectAssemblyEnvelope } from "../src/spatial/assemblyEnvelopeFit.ts";

test("the fit check respects translated children and rejects partial, empty and unbounded input", () => {
  const shape = new Group();
  const mesh = new Mesh(new BoxGeometry(.1, .2, .3));
  mesh.position.x = .015;
  shape.add(mesh);
  const a = inspectAssemblyEnvelope(shape, { width: 100, height: 200, depth: 299 });
  assert.equal(a.fits, false);
  assert.deepEqual(a.axes.map(axis => axis.fits), [true, true, false]);
  assert.equal(mesh.position.x, .015);
  assert.equal(inspectAssemblyEnvelope(shape, { width: 100, height: 200 }), null);
  assert.equal(inspectAssemblyEnvelope(shape, { width: 30001, height: 200, depth: 300 }), null);
  assert.equal(inspectAssemblyEnvelope(new Group(), { width: 100, height: 200, depth: 300 }), null);
  mesh.geometry.dispose(); mesh.material.dispose();
});

test("both real reviewed assemblies use the same Turkish opt-in fit control", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Fit } = await server.ssrLoadModule("/src/components/AssemblyEnvelopeFit.tsx");
    const html = renderToStaticMarkup(createElement(Fit, { build: () => assert.fail("Must explicitly compare") }));
    assert.match(html, /Montaj için ayrılan alan \(mm\)/);
    assert.match(html, /Ağ sınırlarıyla karşılaştır/);
    assert.doesNotMatch(html, /eksik pay|kalan pay/);
    for (const component of ["LocalDeskShelf", "EnvelopePedestalCheck"]) {
      const file = readFileSync(new URL("../src/components/" + component + ".tsx", import.meta.url), "utf8");
      assert.match(file, /<AssemblyEnvelopeFit/);
    }
  } finally { await server.close(); }
});
