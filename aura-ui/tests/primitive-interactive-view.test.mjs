import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { applyPrimitivePlan, emptyPlanHistory, reviewPrimitivePart, reviewPrimitivePlan, undoPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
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
    const history = { current: parts, past: [] };
    const closed = renderToStaticMarkup(createElement(Panel, { parts, history }));
    assert.match(closed, /Uygulanan modeli 3B incele/);
    assert.doesNotMatch(closed, /<svg/);
    const html = renderToStaticMarkup(createElement(AppliedSceneViewer, { parts, history, onEdit() {} }));
    assert.match(html, /Vurgulanacak parça/);
    assert.match(html, /Yatay döndürme: 30°/);
    assert.match(html, /Dikey eğim: 20°/);
    assert.equal((html.match(/type="range"/g) ?? []).length, 2);
    assert.match(html, /vermez|değiştirmez/);
    assert.match(html, /<button[^>]+disabled=""[^>]*>Seçili parçayı düzenle/);
    const picked = renderToStaticMarkup(createElement(PrimitiveWireframeSvg, {
      meshes: appliedPrimitiveWireframes(parts), yaw: 30, pitch: 20, selected: "parca-2",
    }));
    assert.match(picked, /data-part-id="parca-1"[^>]+opacity="0.25"/);
    assert.match(picked, /data-part-id="parca-2"[^>]+stroke-width="1.25"/);
    const panel = readFileSync(new URL("../src/components/LocalPrimitivePlan.tsx", import.meta.url), "utf8");
    assert.equal((panel.match(/<PrimitiveInteractiveView parts=\{history.current\}/g) ?? []).length, 1);
  } finally { await server.close(); }
});

test("primary pointer picks actual projected wireframe segments, not empty space or stale projections", async () => {
  const { projectLocalVertices } = await import("../src/spatial/localGlbPreview.ts");
  const { completeViewportPick, pickPrimitiveWireframe } = await import("../src/spatial/primitiveViewportPick.ts");
  const meshes = appliedPrimitiveWireframes(parts);
  const projection = projectLocalVertices(meshes, 0, 0).map((points, i) => ({ id: meshes[i].id, points }));
  const screen = { a: 2, b: 0, c: 0, d: 2, e: 40, f: 80 };
  const [x, y] = projection[0].points[0];
  const point = [2 * x + 40, 2 * y + 80];
  const press = { projection, pointerId: 7, point };
  assert.deepEqual(completeViewportPick(press, projection, 7, screen, point), { kind: "part", id: "parca-1" });
  assert.equal(completeViewportPick(press, [...projection], 7, screen, point).kind, "miss");
  assert.equal(completeViewportPick(press, projection, 8, screen, point).kind, "miss");
  assert.equal(completeViewportPick(press, projection, 7, screen, [point[0] + 8, point[1]]).kind, "miss");
  assert.equal(pickPrimitiveWireframe(projection, screen, [0, 0]).kind, "miss");
  assert.equal(pickPrimitiveWireframe(projection, null, point).kind, "miss");
  assert.equal(pickPrimitiveWireframe(projection, { ...screen, a: 0 }, point).kind, "miss");
  assert.deepEqual(parts.map(({ center }) => center[0]), [-22, 22]);
});

test("a perpendicular view gives a deliberately ambiguous hit on two different real mesh edges", async () => {
  const { projectLocalVertices } = await import("../src/spatial/localGlbPreview.ts");
  const { pickPrimitiveWireframe } = await import("../src/spatial/primitiveViewportPick.ts");
  const twoBoxes = reviewPrimitivePlan(emptyPlanHistory(), [
    "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm",
    "sarı kutu 20 × 12 × 10 mm; merkez 22 × 0 × 0 mm",
  ].join("\n")).next;
  const meshes = appliedPrimitiveWireframes(twoBoxes);
  const projection = projectLocalVertices(meshes, 90, 0).map((points, i) => ({ id: meshes[i].id, points }));
  const screen = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  assert.equal(pickPrimitiveWireframe(projection, screen, projection[0].points[0]).kind, "ambiguous");
  assert.deepEqual(twoBoxes.map(({ center }) => center[0]), [-22, 22]);
});

test("only a unique edit target from the exact applied revision can be handed to the review command", async () => {
  const { scopeViewportEditTarget, viewportEditPart } = await import("../src/spatial/primitiveViewportPick.ts");
  const history = { current: parts, past: [] };
  const target = scopeViewportEditTarget(history, { kind: "part", id: "parca-2" });
  assert.equal(viewportEditPart(history, target), "parca-2");
  const review = reviewPrimitivePart(history, viewportEditPart(history, target), "çap 11 mm");
  assert.equal(history.current[1].dimensions[0], 10);
  assert.equal(review.next[1].dimensions[0], 11);
  const next = applyPrimitivePlan(history, review);
  const undone = undoPrimitivePlan(next);
  assert.equal(undone.current, history.current);
  for (const revision of [next, undone]) assert.equal(viewportEditPart(revision, target), "");
  for (const pick of [{ kind: "miss" }, { kind: "ambiguous" }, { kind: "part", id: "parca-9" }]) {
    assert.equal(scopeViewportEditTarget(history, pick), null);
  }
  assert.equal(scopeViewportEditTarget(emptyPlanHistory(), { kind: "part", id: "parca-2" }), null);
});
