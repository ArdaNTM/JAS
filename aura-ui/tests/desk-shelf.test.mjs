import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { designDeskShelf, SAMPLE_SHELF } from "../src/spatial/deskShelf.ts";

test("the shelf edit keeps invariant outside width and bounded inner opening", () => {
  const prior = designDeskShelf(SAMPLE_SHELF);
  const larger = designDeskShelf({ ...SAMPLE_SHELF, thickness: 20, clearHeight: 115, depth: 230 });
  assert.equal(prior.opening, 330);
  assert.equal(larger.opening, 320);
  assert.deepEqual(larger.parts[0].size, [400, 20, 230]);
  assert.equal(larger.parts[1].center[0], -170);
  assert.equal(larger.parts[2].center[0], 170);
  assert.equal(designDeskShelf({ ...SAMPLE_SHELF, thickness: NaN }), null);
  assert.equal(designDeskShelf({ ...SAMPLE_SHELF, inset: 176 }), null);
  assert.equal(designDeskShelf({ ...SAMPLE_SHELF, inset: 175 }).opening, 20);
  assert.throws(() => { larger.parts[1].center[0] = 0; }, TypeError);
});

test("production shelf panel keeps its export gated behind the Turkish review", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, DeskShelfFront } = await server.ssrLoadModule("/src/components/LocalDeskShelf.tsx");
    const initial = renderToStaticMarkup(createElement(Panel));
    assert.match(initial, /Raf ölçülerini incele/);
    assert.doesNotMatch(initial, /GLB olarak indir|<svg/);
    const reviewed = renderToStaticMarkup(createElement(DeskShelfFront, { draft: designDeskShelf(SAMPLE_SHELF) }));
    assert.match(reviewed, /330 × 105 mm/);
    assert.equal([...reviewed.matchAll(/<rect/g)].length, 3);
  } finally { await server.close(); }
});
