import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { measureStillRegion, readOrthographicStill } from "../src/spatial/orthographicStill.ts";
import { DEMO_VIEWS, estimateOrthographicEnvelope } from "../src/spatial/orthographicEnvelope.ts";

const dims = { width: 200, height: 150 };
const region = { x: 4, y: 8, width: 160, height: 100, refX: 10, refY: 120, refWidth: 40 };
// PNG header + instrumented decoder. Real bitmap acceptance is a browser gate.
function header(width = 200, height = 150) {
  const b = Buffer.alloc(33);
  b.set([137, 80, 78, 71, 13, 10, 26, 10]);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12);
  b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20);
  return new File([b], "not-decoded-in-node.png");
}
test("explicit valid original-pixel region calibrates a single selected view and rejects overflow", () => {
  const measurement = measureStillRegion(dims, region);
  assert.deepEqual(measurement, DEMO_VIEWS.front);
  const outcome = estimateOrthographicEnvelope(20, { ...DEMO_VIEWS, front: measurement });
  assert.equal(outcome.kind, "envelope");
  assert.deepEqual(outcome.dimensions, { width: 80, height: 50, depth: 30 });
  for (const bad of [{ x: -1 }, { y: .5 }, { width: 197 }, { refY: 150 }, { refWidth: 9 }, { refX: 180 }, { refWidth: 1e5 }]) {
    assert.equal(measureStillRegion(dims, { ...region, ...bad }), null);
  }
  assert.equal(measureStillRegion({ width: 4096, height: 4096 }, region), null);
});
test("local header limits and real import path release decoder on success, mismatch and cancellation", async () => {
  const signal = () => new AbortController().signal;
  let closed = 0;
  const decoded = async image => { assert.equal(image.type, "image/png"); return { ...dims, close: () => { closed++; } }; };
  const read = await readOrthographicStill(header(), signal(), decoded);
  assert.equal(read.kind, "ready");
  assert.deepEqual(read.dimensions, dims);
  assert.equal((await readOrthographicStill(header(21, 21), signal(), decoded)).kind, "invalid");
  assert.equal((await readOrthographicStill(header(4096, 4096), signal(), decoded)).kind, "invalid");
  assert.equal((await readOrthographicStill(new File(["malformed".repeat(4)], "x.png"), signal(), decoded)).kind, "invalid");
  const controller = new AbortController();
  const outcome = await readOrthographicStill(header(), controller.signal, async image => {
    controller.abort(); return decoded(image);
  });
  assert.equal(outcome.kind, "cancelled");
  assert.equal(closed, 3);
});
test("actual Vite entry renders source labeling, bounded projection overlay and no implicit source", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, OrthographicEnvelopeResult } = await server.ssrLoadModule("/src/components/LocalOrthographicEnvelope.tsx");
    const { StillRegionOverlay } = await server.ssrLoadModule("/src/components/OrthographicStillRegion.tsx");
    const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));
    assert.match(render(Panel), /Dosya bu cihazda kalır/);
    assert.doesNotMatch(render(Panel), /<svg|<image|<video/);
    const overlay = render(StillRegionOverlay, { url: "blob:local-test", image: dims, region });
    assert.match(overlay, /x="4" y="8" width="160" height="100"/);
    assert.match(overlay, /x1="10" x2="50" y1="120" y2="120"/);
    const outcome = estimateOrthographicEnvelope(20, DEMO_VIEWS);
    assert.match(render(OrthographicEnvelopeResult, { outcome, sample: false, sources: { front: dims } }),
      /Ön: yerel PNG’de işaretlenen bölge \(200 × 150 piksel kaynak\)/);
  } finally { await server.close(); }
});
