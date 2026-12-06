import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { emptyPlanHistory, reviewPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { appliedPrimitiveWireframes } from "../src/spatial/primitiveInteractiveView.ts";
import { projectLocalPart, projectLocalParts } from "../src/spatial/localGlbPreview.ts";

const parts = reviewPrimitivePlan(emptyPlanHistory(), [
  "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm",
  "sarı silindir 10 × 12 mm; merkez 22 × 12 × 0 mm",
].join("\n")).next;

test("world-coordinate projection uses actual geometry and preserves common scene placement", () => {
  const meshes = appliedPrimitiveWireframes(parts);
  assert.deepEqual(meshes.map(({ id, totalTriangles, points }) => [id, totalTriangles, points.length]), [
    ["parca-1", 12, 36], ["parca-2", 128, 384],
  ]);
  assert.equal(projectLocalPart(meshes[0], 30, 20), projectLocalParts([meshes[0]], 30, 20)[0]);
  assert.notEqual(projectLocalParts(meshes, 30, 20)[0], projectLocalPart(meshes[0], 30, 20));
  assert.notDeepEqual(projectLocalParts(meshes, 30, 20), projectLocalParts(meshes, 90, 45));
  assert.deepEqual(parts.map(({ center }) => center[0]), [-22, 22]);
});

test("applied-only viewer is closed by default, with Turkish keyboard controls and selected wireframe", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, AppliedSceneViewer, PrimitiveWireframeSvg } = await server.ssrLoadModule("/src/components/PrimitiveInteractiveView.tsx");
    const closed = renderToStaticMarkup(createElement(Panel, { parts }));
    assert.match(closed, /Uygulanan modeli 3B incele/);
    assert.doesNotMatch(closed, /<svg/);
    const html = renderToStaticMarkup(createElement(AppliedSceneViewer, { parts }));
    assert.match(html, /Vurgulanacak parça/);
    assert.match(html, /Yatay döndürme: 30°/);
    assert.match(html, /Dikey eğim: 20°/);
    assert.equal((html.match(/type="range"/g) ?? []).length, 2);
    assert.match(html, /vermez|değiştirmez/);
    const picked = renderToStaticMarkup(createElement(PrimitiveWireframeSvg, {
      meshes: appliedPrimitiveWireframes(parts), yaw: 30, pitch: 20, selected: "parca-2",
    }));
    assert.match(picked, /data-part-id="parca-1"[^>]+opacity="0.25"/);
    assert.match(picked, /data-part-id="parca-2"[^>]+stroke-width="1.25"/);
    const panel = readFileSync(new URL("../src/components/LocalPrimitivePlan.tsx", import.meta.url), "utf8");
    assert.equal((panel.match(/<PrimitiveInteractiveView parts=\{history.current\}/g) ?? []).length, 1);
  } finally { await server.close(); }
});
