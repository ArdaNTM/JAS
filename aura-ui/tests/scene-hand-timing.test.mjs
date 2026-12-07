import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { createSceneHandTiming } from "../src/spatial/sceneHandTiming.ts";

test("empty, valid, rejected and duplicate observations are distinct", () => {
  const timing = createSceneHandTiming();
  assert.equal(timing.snapshot().p95Ms, null);
  timing.observe(0, 8, 40, true);
  timing.observe(90, 95, 150, true);
  timing.observe(150, 300, 500, false);
  timing.duplicate();
  timing.observe(NaN, 510, 520, true);
  timing.observe(530, 530, 529, true);
  timing.observe(529, 528, 531, true);
  timing.observe(30, 30, 40, true);
  assert.deepEqual(timing.snapshot(), {
    source: { sampled: 0, unavailable: 0, videoResets: 0, captureGapP95Ms: null, videoGapP95Ms: null },
    accepted: 2, rejected: 1, duplicates: 1, p50Ms: 40, p95Ms: 60, gapP95Ms: 110, prepareP95Ms: 8, processP95Ms: 55,
  });
});
test("timing windows expire old outliers and keep session totals", () => {
  const timing = createSceneHandTiming();
  for (let i = 0; i < 10; i++) timing.observe(i * 500, i * 500 + 100, i * 500 + 200, true);
  for (let i = 10; i < 140; i++) timing.observe(i * 500, i * 500 + 5, i * 500 + 25, true);
  assert.deepEqual(timing.snapshot(), {
    source: { sampled: 0, unavailable: 0, videoResets: 0, captureGapP95Ms: null, videoGapP95Ms: null },
    accepted: 140, rejected: 0, duplicates: 0, p50Ms: 25, p95Ms: 25, gapP95Ms: 500, prepareP95Ms: 5, processP95Ms: 20,
  });
  assert.equal(createSceneHandTiming().snapshot().accepted, 0);
});

test("camera panel measures each side of the detector and never calls target cadence observed fps", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /const frame = sampler.sample\(video\);[\s\S]*?const preparedAt = performance.now\(\);\s+sampledFocus = atFocus;\s+consumedSample = false;\s+const detected = await detector.submit[\s\S]*?const accepted = detected && consumedSample;[\s\S]*?statistics.observe\(sampledAt, preparedAt, completedAt, accepted\)/);
  assert.match(panel, /statistics.sourceSample\(sampledAt, lastFrameTime\);[\s\S]*?detector.submit/);
  assert.match(panel, /targetIntervalMs: cadence.intervalMs\(\)/);
  assert.match(panel, /Hedef aralık ölçülmüş kare aralığı değildir/);
  assert.match(panel, /setTiming\(null\)/);
});

test("copy clocks are independent of detector acceptance and a backwards video timestamp starts a fresh window", () => {
  const timing = createSceneHandTiming();
  timing.sourceSample(10, .1);
  timing.sourceSample(93, .13);
  timing.observe(93, 98, 147, false);
  timing.sourceUnavailable();
  timing.duplicate();
  assert.deepEqual(timing.snapshot().source, {
    sampled: 2, unavailable: 1, videoResets: 0, captureGapP95Ms: 83, videoGapP95Ms: 30,
  });
  assert.equal(timing.snapshot().gapP95Ms, null);
  timing.sourceSample(173, .01);
  assert.deepEqual(timing.snapshot().source, {
    sampled: 3, unavailable: 1, videoResets: 1, captureGapP95Ms: 83, videoGapP95Ms: null,
  });
  timing.sourceSample(173, 999);
  timing.sourceSample(206, .04);
  timing.sourceSample(240, NaN);
  timing.sourceSample(274, .99);
  assert.deepEqual(timing.snapshot().source, {
    sampled: 6, unavailable: 1, videoResets: 1, captureGapP95Ms: 83, videoGapP95Ms: 30,
  });
});

test("source intervals age out without erasing session sample counts", () => {
  const timing = createSceneHandTiming();
  timing.sourceSample(0, 0);
  for (let i = 1; i <= 10; i++) timing.sourceSample(i * 500, i);
  for (let i = 1; i <= 135; i++) timing.sourceSample(5000 + i * 75, 10 + i * .033);
  assert.deepEqual(timing.snapshot().source, {
    sampled: 146, unavailable: 0, videoResets: 0, captureGapP95Ms: 75, videoGapP95Ms: 33,
  });
});

test("real timing rows render Turkish source distinctions and absent measurements honestly", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { SceneHandSourceTiming } = await server.ssrLoadModule("/src/components/SceneHandSourceTiming.tsx");
    const timing = createSceneHandTiming();
    timing.sourceSample(0, .03);
    timing.sourceSample(63, 0);
    timing.sourceUnavailable();
    const html = renderToStaticMarkup(React.createElement(SceneHandSourceTiming, { source: timing.snapshot().source }));
    assert.match(html, /Alınan kare \/ kamera kesintisi \(oturum\)<\/dt><dd>2 \/ 1/);
    assert.match(html, /Örnekler arası uygulama süresi \(p95\)<\/dt><dd>63 ms/);
    assert.match(html, /Seçilen karelerin video zamanı farkı \(p95\)<\/dt><dd>— ms/);
    assert.match(html, /Video zamanının geri sıçraması \(oturum\)<\/dt><dd>1/);
  } finally { await server.close(); }
});

test("paused inputs preserve totals and clock checks without bridging interval windows", () => {
  const timing = createSceneHandTiming();
  timing.sourceSample(100, 2);
  timing.sourceSample(190, 2.09);
  timing.observe(100, 110, 125, true);
  timing.observe(190, 200, 215, true);
  timing.breakInputIntervals();
  timing.sourceSample(120, .25);
  timing.observe(150, 155, 175, true);
  timing.sourceSample(6000, .3);
  timing.observe(6000, 6010, 6025, true);
  timing.sourceSample(6080, .38);
  timing.observe(6080, 6090, 6105, true);
  const measured = timing.snapshot();
  assert.deepEqual(measured.source, {
    sampled: 4, unavailable: 0, videoResets: 1, captureGapP95Ms: 90, videoGapP95Ms: 80,
  });
  assert.equal(measured.accepted, 4);
  assert.equal(measured.gapP95Ms, 90);
});
