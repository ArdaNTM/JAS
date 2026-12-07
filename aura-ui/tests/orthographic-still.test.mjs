import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { withOrthographicPngFixture } from "../benchmarks/ortho-png-fixture.mjs";
import { estimateOrthographicInputs, measureStillRegion, readOrthographicStill } from "../src/spatial/orthographicStill.ts";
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
  assert.deepEqual({ width: read.source.width, height: read.source.height }, dims);
  assert.match(read.source.fingerprint, /^[0-9a-f]{64}$/);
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
test("byte-identical PNG sources cannot pretend to be three views; names and equal dimensions are not identity", async () => {
  const begin = () => new AbortController().signal;
  const bytes = await header().arrayBuffer();
  const file = (data, name) => new File([data], name, { type: "image/png" });
  const decode = async () => ({ ...dims, close() {} });
  const view = await readOrthographicStill(file(bytes, "ön.png"), begin(), decode);
  const renamed = await readOrthographicStill(file(bytes, "yan.png"), begin(), decode);
  const otherBytes = new Uint8Array(bytes.slice(0));
  otherBytes[24] = 8; // This fixture checks identity of decoded input bytes, not browser decoding.
  const different = await readOrthographicStill(file(otherBytes, "ön.png"), begin(), decode);
  assert.deepEqual(view.source, renamed.source);
  assert.notEqual(view.source.fingerprint, different.source.fingerprint);
  assert.deepEqual(estimateOrthographicInputs(20, DEMO_VIEWS, {}, {
    front: view.source, side: renamed.source, top: renamed.source,
  }), { kind: "duplicate-still", first: "front", repeated: "side" });
  assert.equal(estimateOrthographicInputs(20, DEMO_VIEWS, {}, {
    front: view.source, side: { ...different.source, fingerprint: null },
  }).kind, "still-comparison-unavailable");
  assert.equal(estimateOrthographicInputs(20, DEMO_VIEWS, {}, {
    front: view.source, side: different.source,
  }).kind, "still-comparison-unavailable");
  assert.equal(estimateOrthographicInputs(20, DEMO_VIEWS, {}, {}).kind, "envelope");
});

test("different encodings of identical visible pixels do not become independent views", () => withOrthographicPngFixture(async fixture => {
  const { first, sameView, differentView, decode, reads, canvases, closed } = fixture;
  const signal = () => new AbortController().signal;
  const sources = [];
  for (const file of [first, sameView, differentView]) {
    const result = await readOrthographicStill(file, signal(), decode);
    assert.equal(result.kind, "ready");
    sources.push(result.source);
  }
  const [a, b, c] = sources;
  assert.notEqual(a.fingerprint, b.fingerprint);
  assert.match(a.pixelFingerprint, /^[0-9a-f]{64}$/);
  assert.equal(a.pixelFingerprint, b.pixelFingerprint);
  assert.notEqual(a.pixelFingerprint, c.pixelFingerprint);
  assert.deepEqual(estimateOrthographicInputs(20, DEMO_VIEWS, {}, { front: a, side: b, top: c }), {
    kind: "duplicate-still-pixels", first: "front", repeated: "side",
  });
  assert.equal(estimateOrthographicInputs(20, DEMO_VIEWS, {}, { front: a, side: c }).kind, "envelope");
  assert.deepEqual(reads, Array.from({ length: 3 }, () => [[0, 64], [64, 64], [128, 2]]).flat());
  assert.equal(closed(), 3);
  assert.ok(canvases.every(canvas => canvas.width === 0 && canvas.height === 0));
}));
test("cancelling comparison releases the bitmap and canvas without accepting a stale digest", async () => {
  const controller = new AbortController();
  await withOrthographicPngFixture(async ({ first, decode, reads, closed, canvases }) => {
    const outcome = await readOrthographicStill(first, controller.signal, decode);
    assert.equal(outcome.kind, "cancelled");
    assert.deepEqual(reads, [[0, 64]]);
    assert.equal(closed(), 1);
    assert.equal(canvases[0].width, 0);
  }, () => controller.abort());
});

test("actual Vite entry renders source labeling, bounded projection overlay and no implicit source", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, OrthographicEnvelopeResult } = await server.ssrLoadModule("/src/components/LocalOrthographicEnvelope.tsx");
    const duplicate = renderToStaticMarkup(React.createElement(OrthographicEnvelopeResult, {
      outcome: { kind: "duplicate-still", first: "front", repeated: "side" }, sample: false,
    }));
    assert.match(duplicate, /aynı PNG kullanılmış/);
    assert.match(duplicate, /Çevre kutusu oluşturulmadı/);
    assert.doesNotMatch(duplicate, /<svg/);
    const samePixels = renderToStaticMarkup(React.createElement(OrthographicEnvelopeResult, {
      outcome: { kind: "duplicate-still-pixels", first: "front", repeated: "side" }, sample: false,
    }));
    assert.match(samePixels, /farklı PNG dosyaları aynı görüntüyü içeriyor/);
    assert.doesNotMatch(samePixels, /<svg/);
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
