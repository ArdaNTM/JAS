import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BoxGeometry, Group, Mesh, PlaneGeometry } from "three";
import { horizontalMeshProfile, previewLampPlanes } from "../src/components/lampSectionProfile.ts";

const title = "Masa lambası · mavi · ölçek %120 · abajur 1,40 model birimi";

test("the section uses real world transforms and refuses vertices, open outlines, and multiple loops", () => {
  const box = new Mesh(new BoxGeometry(2, 4, 6));
  box.position.set(1, 2, 1); box.scale.set(2, 1, .5);
  const measured = horizontalMeshProfile(box, 1);
  assert.deepEqual([measured.width, measured.depth, measured.area], [4, 3, 12]);
  assert.equal(horizontalMeshProfile(box, 0), null);
  const another = box.clone(); another.position.x = 8;
  const multi = new Group().add(box, another);
  assert.equal(horizontalMeshProfile(multi, 1), null);
  assert.equal(horizontalMeshProfile(new Mesh(new PlaneGeometry(4, 4)), 0), null);
  assert.equal(horizontalMeshProfile(box, NaN), null);
  box.geometry.dispose(); box.material.dispose();
});

test("production Turkish section is opt-in, uses equal-scale measured contours and preserves editing state", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Controls, LampSectionResult } = await vite.ssrLoadModule("/src/components/LampHorizontalSection.tsx");
    const before = renderToStaticMarkup(createElement(Controls, { target: title, blocked: false }));
    assert.match(before, /Üç yatay kesiti ölç/);
    assert.doesNotMatch(before, /<polygon/);
    assert.match(renderToStaticMarkup(createElement(Controls, { target: title + " · parçalar ayrı", blocked: false })),
      /disabled=""[^>]*>Üç yatay kesiti ölç</);
    const html = renderToStaticMarkup(createElement(LampSectionResult, { rows: previewLampPlanes(title) }));
    assert.equal((html.match(/<polygon/g) ?? []).length, 3);
    const viewBoxes = html.match(/viewBox="[^"]+"/g);
    assert.equal(new Set(viewBoxes).size, 1);
    assert.match(html, /Taban: Y = -1,008/);
    assert.match(html, /Gövde yatay kesit çizgisi/);
    assert.match(html, /Abajur yatay kesit çizgisi/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /<LampHorizontalSection [^>]+target=\{hologramTarget\} blocked=\{blocked\} lampSceneState=\{lampSceneState\}/);
  } finally { await vite.close(); }
});
