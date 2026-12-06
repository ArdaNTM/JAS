import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Group, Mesh, PlaneGeometry, SphereGeometry } from "three";
import { reviewExtrusionCaps } from "../src/components/extrusionCapReview.ts";
import { makeRelief } from "../src/components/decorativeRelief.ts";

test("actual relief layers differ and removing a cap or using off-plane geometry is not a measurement", () => {
  const shape = makeRelief({ outline: "daire", color: "mavi" });
  try {
    const [main, surface] = shape.children.map(reviewExtrusionCaps);
    assert.ok(main.areaFront > surface.areaFront);
    assert.ok(Math.abs(main.depth - .14) < 1e-6);
    assert.equal(main.frontTriangles, 62);
    assert.equal(main.backTriangles, 62);
    assert.deepEqual(reviewExtrusionCaps(shape.children[0]), main);
    for (const geometry of [new PlaneGeometry(), new SphereGeometry()]) {
      const fixture = new Group();
      fixture.add(new Mesh(geometry));
      assert.equal(reviewExtrusionCaps(fixture), null);
      geometry.dispose();
      fixture.children[0].material.dispose();
    }
  } finally {
    shape.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } });
  }
});

test("production relief inspector measures only its chosen current layer and formats Turkish model units", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { ExtrusionCapReview } = await server.ssrLoadModule("/src/components/ExtrusionCapReviewView.tsx");
    const html = renderToStaticMarkup(createElement(ExtrusionCapReview, {
      report: { areaFront: 3.125, areaBack: 3.125, depth: .14, frontTriangles: 62, backTriangles: 62 },
    }));
    assert.match(html, /Ön yüz alanı<\/dt><dd>3,125 model birimi²/);
    assert.match(html, /Katman kalınlığı<\/dt><dd>0,14 model birimi/);
    assert.match(html, /üretime uygunluk doğrulanmaz/);
    assert.match(renderToStaticMarkup(createElement(ExtrusionCapReview, { report: null })), /ölçülemedi/);
    const panel = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
    assert.match(panel, /\.children\.find\(child => child.name === designPart.id\)/);
    assert.match(panel, /onClick=\{runCapReview\}>Seçili katmanın kapaklarını ölç/);
    assert.match(panel, /capReview\?\.scene === sceneKey && capReview.part === designPart.id/);
  } finally { await server.close(); }
});
